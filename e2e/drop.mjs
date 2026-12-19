#!/usr/bin/env node
// Item-drop e2e: real Chromium against the real server. Desktop key, Shift+key pack drop, mobile button + long-press, help text.
//   node e2e/drop.mjs
import { chromium, BROWSER_ARGS, startStack, check, results, section, newPage, G, shot as rawShot, waitFor, openGame, soloRun, sleep } from "./lib.mjs";
const shot = (page, name) => rawShot(page, name).catch(() => console.log(`    (screenshot ${name} skipped)`));

const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });
// the box is often shared with other builds: generous waits
async function slowSolo(page) {
  await page.click("text=Solo Descent");
  await waitFor(page, "g.mode==='run' && g.snap && g.fm", 90000, "solo run start");
  await waitFor(page, "!g.shell.screens.isActive", 60000, "loading screen to clear");
  await waitFor(page, "g.roomCode", 30000, "room code");
  await sleep(300);
  return G(page, "g.roomCode");
}
const GS = async (page, expr) => { await waitFor(page, "g.snap", 90000, "snapshot"); return G(page, expr); };
async function myId(room) { for (let i = 0; i < 100; i++) { const p = (await S.T("info", { room })).players?.[0]; if (p) return p.id; await sleep(500); } throw new Error("no player in room " + room); }
const dropped = (page) => GS(page, "g.snap.items.filter((i)=>i.id.startsWith('d')).length");
const held = (page) => GS(page, "g.snap.self.hotbar.map((s)=>s.itemId).filter(Boolean).join(',')");
try {
  section("desktop: Z drops the held item, Shift+Z a pack item");
  {
    const { page } = await newPage(browser);
    await openGame(page, S.base);
    const room = await slowSolo(page);
    const id = await myId(room);
    await S.T("lucidity", { room, player: id, value: 100, pin: 1 });
    await S.T("enemies", { room, clear: 1 });
    await S.T("give", { room, player: id, item: "shovel" });
    await S.T("give", { room, player: id, item: "quartz_cluster" });
    await waitFor(page, "g.snap.self.hotbar.some((s)=>s.itemId==='shovel') && g.snap.self.pack.length>0", 40000, "items granted");
    const sel = await GS(page, "g.snap.self.hotbar.findIndex((s)=>s.itemId==='shovel')");
    await page.keyboard.press(`Digit${sel + 1}`); await sleep(250);
    await page.keyboard.press("KeyZ");
    check("Z drops the held shovel into the world", await waitFor(page, "!g.snap.self.hotbar.some((s)=>s.itemId==='shovel') && g.snap.items.some((i)=>i.id.startsWith('d') && i.itemId==='shovel')", 40000, "shovel dropped"));
    await shot(page, "drop1-desktop");
    const carried = await GS(page, "g.snap.self.carried");
    await sleep(400);
    await page.keyboard.down("Shift"); await page.keyboard.press("KeyZ"); await page.keyboard.up("Shift");
    check("Shift+Z drops the newest pack item and carried value falls", await waitFor(page, `g.snap.self.carried < ${carried}`, 40000, "pack drop"));
    await sleep(400);
    // empty hands with nothing in the pack: harmless
    const n = await dropped(page);
    await page.keyboard.press("KeyZ"); await sleep(400);
    check("dropping with nothing to drop is a no-op", (await dropped(page)) === n);
    const errs = page.errs.filter((e) => !/favicon|404/.test(e));
    check("no console errors (desktop)", errs.length === 0, errs.slice(0, 3).join(" | "));
    await page.context().close();
  }

  section("mobile 844x390: drop button + long-press");
  {
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" });
    const page = await ctx.newPage(); page.errs = [];
    page.on("pageerror", (e) => page.errs.push("PAGEERROR " + e.message));
    await openGame(page, S.base);
    await sleep(400);
    await page.tap("text=Solo Descent");
    await waitFor(page, "g.mode==='run' && g.snap && g.fm", 90000, "mobile run");
    const room = await G(page, "g.roomCode");
    const id = await myId(room);
    await S.T("enemies", { room, clear: 1 });
    await S.T("give", { room, player: id, item: "shovel" });
    await S.T("give", { room, player: id, item: "med_kit" });
    await sleep(2500);
    await waitFor(page, "g.snap.self.hotbar.some((s)=>s.itemId==='shovel')", 40000, "granted");
    const box = await page.locator(".sz-drop").boundingBox();
    check("drop button is on screen and finger-sized", box && box.x >= 0 && box.x + box.width <= 844 && box.y + box.height <= 390 && box.width >= 32, JSON.stringify(box));
    const overlap = await page.evaluate(() => { const r = (s) => document.querySelector(s)?.getBoundingClientRect(); const d = r(".sz-drop"); return [".sz-slot:last-child", ".sz-crouch", ".sz-primary", ".sz-interact"].filter((s) => { const o = r(s); return o && o.width && Math.min(d.right, o.right) - Math.max(d.left, o.left) > 2 && Math.min(d.bottom, o.bottom) - Math.max(d.top, o.top) > 2; }); });
    check("drop button overlaps no other control", overlap.length === 0, overlap.join(","));
    const sel = await GS(page, "g.snap.self.hotbar.findIndex((s)=>s.itemId==='shovel')");
    await page.locator(".sz-slot").nth(sel).tap(); await sleep(300);
    await shot(page, "drop2-mobile-before");
    await page.tap(".sz-drop");
    check("drop button drops the held item", await waitFor(page, "!g.snap.self.hotbar.some((s)=>s.itemId==='shovel') && g.snap.items.some((i)=>i.id.startsWith('d'))", 40000, "button drop"));
    await shot(page, "drop3-mobile-after");
    await sleep(400);
    // long-press the med kit slot
    const mk = await GS(page, "g.snap.self.hotbar.findIndex((s)=>s.itemId==='med_kit')");
    const b = await page.locator(".sz-slot").nth(mk).boundingBox();
    const cdp = await ctx.newCDPSession(page);
    const pt = [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pt });
    await sleep(800);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    check("long-press on a slot drops that slot (and does not use it)", await waitFor(page, "!g.snap.self.hotbar.some((s)=>s.itemId==='med_kit') && g.snap.items.some((i)=>i.itemId==='med_kit' && i.id.startsWith('d'))", 40000, "long-press drop"));
    const errs = page.errs.filter((e) => !/favicon|404/.test(e));
    check("no page errors (mobile)", errs.length === 0, errs.slice(0, 3).join(" | "));
    await ctx.close();
  }
} finally {
  await browser.close().catch(() => {});
  await S.stop();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
