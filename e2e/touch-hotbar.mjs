#!/usr/bin/env node
// Touch hotbar e2e: real touch events (CDP) at phone sizes. Tap/slow tap/jitter selects and never drops;
// only a still >=600ms long-press (or the drop button) drops, exactly once.
//   node e2e/touch-hotbar.mjs
import { chromium, BROWSER_ARGS, startStack, check, results, section, G, waitFor, openGame, sleep } from "./lib.mjs";

const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const GS = async (page, expr) => { await waitFor(page, "g.snap", 90000, "snapshot"); return G(page, expr); };
async function myId(room) { for (let i = 0; i < 100; i++) { const p = (await S.T("info", { room })).players?.[0]; if (p) return p.id; await sleep(500); } throw new Error("no player"); }
const nDropped = (page) => GS(page, "g.snap.items.filter((i)=>i.id.startsWith('d')).length");
const sel = (page) => GS(page, "g.snap.self.hotbar.length ? (g.input ? g.input.hotbarSel : -1) : -1");
try {
  for (const [w, h] of [[390, 844], [844, 390]]) {
    section(`touch hotbar ${w}x${h}`);
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, userAgent: UA });
    const page = await ctx.newPage(); page.errs = [];
    page.on("pageerror", (e) => page.errs.push(e.message));
    await openGame(page, S.base); await sleep(400);
    await page.tap("text=Solo Descent");
    await waitFor(page, "g.mode==='run' && g.snap && g.fm", 90000, "run");
    await waitFor(page, "!g.shell.screens.isActive", 60000, "loading");
    const room = await G(page, "g.roomCode"); const id = await myId(room);
    await S.T("enemies", { room, clear: 1 });
    await S.T("lucidity", { room, player: id, value: 100, pin: 1 });
    for (const it of ["shovel", "med_kit", "pocket_watch"]) await S.T("give", { room, player: id, item: it });
    await waitFor(page, "g.snap.self.hotbar.filter((s)=>s.itemId).length>=3", 40000, "items");
    const cdp = await ctx.newCDPSession(page);
    const centre = async (i) => { const b = await page.locator(".sz-slot").nth(i).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
    const touch = async (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map((p, k) => ({ ...p, id: k })) });
    const items = () => GS(page, "g.snap.self.hotbar.map((s)=>s.itemId||'').join(',')");
    const start = await items(); const d0 = await nDropped(page);
    const selected = () => page.evaluate(() => [...document.querySelectorAll(".sz-slot")].findIndex((e) => e.classList.contains("sel")));
    const gestures = [
      ["quick tap", async (c) => { await touch("touchStart", [c]); await sleep(60); await touch("touchEnd", []); }],
      ["slow tap 450ms", async (c) => { await touch("touchStart", [c]); await sleep(450); await touch("touchEnd", []); }],
      // sends are not awaited one by one: on a slow machine each CDP ack waits for a frame, which stretched this "tap" past the 600 ms hold
      ["jittery tap", async (c) => { const sent = [touch("touchStart", [c])]; for (const dx of [3, -4, 5, -2]) { await sleep(60); sent.push(touch("touchMove", [{ x: c.x + dx, y: c.y + 2 }])); } sent.push(touch("touchEnd", [])); await Promise.all(sent); }],
      // the page stalls (slow frame / GC / swiftshader) for 800 ms mid-press: the 600 ms long-press timer comes due while the finger's release is still queued.
      // A tap that was released in time must stay a tap (this was the flaky "jittery tap dropped my item" on loaded machines)
      ["tap released during an 800ms main-thread stall", async (c) => { await touch("touchStart", [c]); await sleep(150);
        const stall = page.evaluate(() => { const t = performance.now(); while (performance.now() - t < 800); }); await sleep(120); await touch("touchEnd", []); await stall; }],
      ["tap while joystick held", async (c) => { await touch("touchStart", [{ x: 60, y: h - 140 }]); await touch("touchMove", [{ x: 90, y: h - 160 }]); await sleep(50);
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 90, y: h - 160, id: 0 }, { ...c, id: 1 }] }); await sleep(80);
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [{ x: 90, y: h - 160, id: 0 }] }); await touch("touchEnd", []); }],
    ];
    for (let i = 0; i < 4; i++) {
      for (const [name, fn] of gestures) {
        const other = (i + 1) % 4; // make sure selection actually has to change
        await page.locator(".sz-slot").nth(other).tap(); await sleep(250);
        await fn(await centre(i)); await sleep(500);
        const s = await selected();
        check(`${name} slot ${i + 1}: selected, nothing dropped`, s === i && (await items()) === start && (await nDropped(page)) === d0, `sel=${s} items=${await items()}`);
      }
    }
    // long-press moving finger: cancelled
    const c2 = await centre(1);
    await touch("touchStart", [c2]); await sleep(200); await touch("touchMove", [{ x: c2.x + 30, y: c2.y }]); await sleep(700); await touch("touchEnd", []); await sleep(500);
    check("long-press with finger movement does not drop", (await items()) === start && (await nDropped(page)) === d0);
    // deliberate long-press: exactly one drop
    await touch("touchStart", [c2]); await sleep(300);
    const fill = await page.evaluate(() => { const e = document.querySelector(".sz-slot.lp"); return !!e; });
    check("long-press shows a fill indicator", fill);
    await sleep(900); await touch("touchEnd", []);
    await waitFor(page, `g.snap.items.filter((i)=>i.id.startsWith('d')).length===${d0 + 1}`, 40000, "one drop");
    await sleep(1200);
    check("long-press drops exactly one item", (await nDropped(page)) === d0 + 1);
    const box = await page.locator(".sz-drop").boundingBox(), sb = await page.locator(".sz-slot").last().boundingBox();
    check("drop button >=1 slot-gap away from hotbar", box.x - (sb.x + sb.width) >= 12 || box.y - (sb.y + sb.height) >= 4, JSON.stringify([box, sb]));
    const errs = page.errs.filter((e) => !/favicon|404/.test(e));
    check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
    await ctx.close();
  }
} finally { await browser.close().catch(() => {}); await S.stop(); }
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
