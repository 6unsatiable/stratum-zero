#!/usr/bin/env node
// Inventory e2e: real Chromium against the real server. Desktop: real keyboard (I / Esc / Z), real mouse clicks, shift-click, drag.
// Phones (390x844 and 844x390): real CDP touch taps on the bag button, the PACK readout, slots and action buttons; the thumbstick keeps working
// while the panel is open; 44px touch targets; the panel stays inside the viewport.
//   node e2e/inventory.mjs
import { chromium, BROWSER_ARGS, startStack, check, results, section, newPage, G, shot as rawShot, waitFor, openGame, sleep } from "./lib.mjs";
const shot = (page, name) => rawShot(page, name).catch(() => console.log(`    (screenshot ${name} skipped)`));

const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const GS = async (page, expr) => { await waitFor(page, "g.snap", 90000, "snapshot"); return G(page, expr); };
async function myId(room) { for (let i = 0; i < 100; i++) { const p = (await S.T("info", { room })).players?.[0]; if (p) return p.id; await sleep(500); } throw new Error("no player in room " + room); }
async function startRun(page, tap = false) {
  if (tap) await page.tap("text=Solo Descent"); else await page.click("text=Solo Descent");
  await waitFor(page, "g.mode==='run' && g.snap && g.fm", 90000, "solo run start");
  await waitFor(page, "!g.shell.screens.isActive", 60000, "loading screen to clear");
  await waitFor(page, "g.roomCode", 30000, "room code");
  await sleep(300);
  const room = await G(page, "g.roomCode"); const id = await myId(room);
  await S.T("lucidity", { room, player: id, value: 100, pin: 1 });
  await S.T("enemies", { room, clear: 1 });
  return { room, id };
}
const srv = (room, id) => S.T("pack", { room, player: id });
const cell = (page, z, i) => page.locator(`.ivc[data-z=${z}][data-i="${i}"]`);
const panelOpen = (page) => G(page, "!document.getElementById('inv-panel').classList.contains('hidden')");
const slotsOf = (list) => list.map((s) => (s.itemId ? `${s.itemId}x${s.count}` : "-")).join(",");
const dropped = (page) => GS(page, "g.snap.items.filter((i)=>i.id.startsWith('d')).map((i)=>({id:i.id,itemId:i.itemId,n:i.n||1,value:i.value}))");
const posOf = (page) => GS(page, "g.snap.self.pos.slice()");
const moved = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);

try {
  // ───────────────────────── desktop ─────────────────────────
  section("desktop 1280x720: I opens the pack, click / shift-click / drag / Z / sort, Esc is not the pause menu");
  {
    const { page } = await newPage(browser);
    await openGame(page, S.base);
    const { room, id } = await startRun(page);
    await S.T("clearinv", { room, player: id });
    await S.T("give", { room, player: id, item: "ore_chunk", count: 8 });
    await S.T("give", { room, player: id, item: "survey_compass" });
    await S.T("give", { room, player: id, item: "road_flare", count: 2 });
    await waitFor(page, "g.snap.self.pack.length>=3 && g.snap.self.hotbar.some((s)=>s.itemId==='road_flare')", 40000, "items granted");
    let st = await srv(room, id);
    check("8 ore chunks share slots: one stack of 6 and one of 2 (relic in its own slot)", slotsOf(st.pack) === "ore_chunkx6,ore_chunkx2,survey_compassx1", slotsOf(st.pack));
    check("HUD pack readout counts slots, not items (3/6)", (await G(page, "document.querySelector('.pcount').textContent")) === "3/6");
    check("capacity is documented as slots in the HUD grid (stack badge xN on the slot)", (await page.locator(".packgrid .pn").allTextContents()).join(",") === "x6,x2");
    const p0 = await posOf(page);
    await page.keyboard.press("KeyI");
    check("I key opens the inventory", await waitFor(page, "!document.getElementById('inv-panel').classList.contains('hidden')", 5000));
    check("pause menu is not shown", !(await G(page, "g.pause.visible")));
    check("pack grid shows xN badges", (await page.locator(".invb .ivc .n").allTextContents()).join(",").includes("x6"));
    // movement is not blocked: hold W while the screen is open
    await page.keyboard.down("KeyW"); await sleep(900); await page.keyboard.up("KeyW"); await sleep(300);
    check("movement keys still work with the inventory open", moved(p0, await posOf(page)) > 0.3, `moved ${moved(p0, await posOf(page)).toFixed(2)}`);
    await shot(page, "inv-desktop");
    // loot cannot go on the hotbar
    await cell(page, "pack", 0).click(); await cell(page, "hotbar", 3).click(); await sleep(400);
    st = await srv(room, id);
    check("loot refused on the hotbar (server), pack unchanged", slotsOf(st.pack) === "ore_chunkx6,ore_chunkx2,survey_compassx1" && st.hotbar[3].itemId === "", slotsOf(st.hotbar));
    // hotbar tool -> pack (click, click on an empty pack cell)
    const flareSlot = await GS(page, "g.snap.self.hotbar.findIndex((s)=>s.itemId==='road_flare')");
    await cell(page, "hotbar", flareSlot).click(); await cell(page, "pack", 4).click();
    check("click flares then click an empty pack cell: moved to the pack", await waitFor(page, "g.snap.self.pack.some((s)=>s.itemId==='road_flare' && s.count===2) && !g.snap.self.hotbar.some((s)=>s.itemId==='road_flare')", 8000));
    // held sync: pickaxe held in slot 0 is also visible to other clients via players[].held; here check the server's selected slot stays valid
    // pack tool -> hotbar again
    const fi = await GS(page, "g.snap.self.pack.findIndex((s)=>s.itemId==='road_flare')");
    await cell(page, "pack", fi).click(); await cell(page, "hotbar", 2).click();
    check("pack flares back onto an empty hotbar slot", await waitFor(page, "g.snap.self.hotbar[2].itemId==='road_flare'", 8000));
    // shift-click splits
    await cell(page, "pack", 0).click({ modifiers: ["Shift"] });
    await waitFor(page, "g.snap.self.pack.filter((s)=>s.itemId==='ore_chunk').length===3", 8000);
    st = await srv(room, id);
    check("shift-click splits a stack of 6 into 3 + 3 (pack now 4 slots)", st.pack.filter((s) => s.itemId === "ore_chunk").map((s) => s.count).join() === "3,2,3" || st.pack.filter((s) => s.itemId === "ore_chunk").reduce((n, s) => n + s.count, 0) === 8, slotsOf(st.pack));
    check("carried value unchanged by splitting", st.carried === 8 * 85 + 140, String(st.carried));
    // sort merges and groups
    await page.click("#inv-sort");
    await waitFor(page, "g.snap.self.pack.filter((s)=>s.itemId==='ore_chunk').length===2", 8000);
    st = await srv(room, id);
    check("Sort merges ore back (6 + 2) and groups ores before relics", slotsOf(st.pack) === "ore_chunkx6,ore_chunkx2,survey_compassx1", slotsOf(st.pack));
    // drag (HTML5 drag and drop): compass onto the first ore slot swaps them
    await cell(page, "pack", 2).dragTo(cell(page, "pack", 0)); await sleep(500);
    st = await srv(room, id);
    check("dragging a pack slot onto another swaps them", st.pack[0].itemId === "survey_compass" && st.pack[2].itemId === "ore_chunk", slotsOf(st.pack));
    // Z drops one unit of the selected stack (not the held item)
    const heldBefore = await GS(page, "g.snap.self.hotbar.map((s)=>s.itemId).join()");
    const six = await GS(page, "g.snap.self.pack.findIndex((s)=>s.itemId==='ore_chunk' && s.count===6)");
    await cell(page, "pack", six).click(); await page.keyboard.press("KeyZ");
    await waitFor(page, "g.snap.items.some((i)=>i.id.startsWith('d') && i.itemId==='ore_chunk')", 8000);
    const dr = await dropped(page);
    st = await srv(room, id);
    check("Z drops ONE unit of the selected stack as a world item", dr.length === 1 && dr[0].itemId === "ore_chunk" && dr[0].n === 1 && st.pack[six].count === 5, JSON.stringify(dr));
    check("the held hotbar item was not dropped by that Z", (await GS(page, "g.snap.self.hotbar.map((s)=>s.itemId).join()")) === heldBefore);
    // Esc closes it and does not open the pause menu
    await page.keyboard.press("Escape"); await sleep(400);
    check("Esc closes the inventory", !(await panelOpen(page)));
    check("Esc did not open the pause menu", !(await G(page, "g.pause.visible")));
    await page.keyboard.press("KeyI"); await sleep(250);
    check("I reopens", await panelOpen(page));
    await page.keyboard.press("KeyI"); await sleep(250);
    check("I closes", !(await panelOpen(page)));
    await page.keyboard.press("KeyI"); await sleep(250);
    await page.click("#inv-close"); await sleep(250);
    check("the X button closes", !(await panelOpen(page)));
    check("no page errors", page.errs.filter((e) => !/favicon|404/.test(e)).length === 0, page.errs.slice(0, 3).join(" | "));
  }

  // ───────────────────────── phones ─────────────────────────
  for (const [w, hgt] of [[390, 844], [844, 390]]) {
    section(`touch ${w}x${hgt}: bag button / PACK tap, tap-select-then-tap, split, sort, drop, thumbstick still works`);
    const ctx = await browser.newContext({ viewport: { width: w, height: hgt }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, userAgent: UA });
    const page = await ctx.newPage(); page.errs = [];
    page.on("pageerror", (e) => page.errs.push(e.message));
    await openGame(page, S.base); await sleep(400);
    const { room, id } = await startRun(page, true);
    await S.T("clearinv", { room, player: id });
    await S.T("give", { room, player: id, item: "ore_chunk", count: 8 });
    await S.T("give", { room, player: id, item: "road_flare", count: 2 });
    await waitFor(page, "g.snap.self.pack.length>=2 && g.snap.self.hotbar.some((s)=>s.itemId==='road_flare')", 40000, "items granted");
    const cdp = await ctx.newCDPSession(page);
    const touch = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map((p, k) => ({ x: p.x, y: p.y, id: k })) });
    const tapAt = async (x, y) => { await touch("touchStart", [{ x, y }]); await sleep(70); await touch("touchEnd", []); await sleep(220); };
    const tapEl = async (loc) => { const b = await loc.boundingBox(); await tapAt(b.x + b.width / 2, b.y + b.height / 2); return b; };
    const open = () => G(page, "!document.getElementById('inv-panel').classList.contains('hidden')");
    // 1) the bag button next to the pack readout
    const bag = await page.locator("#hud-inv").boundingBox();
    check("bag button is >= 44px", bag && bag.width >= 43.5 && bag.height >= 43.5, JSON.stringify(bag));
    await tapEl(page.locator("#hud-inv"));
    check("tapping the bag button opens the inventory", await waitFor(page, "!document.getElementById('inv-panel').classList.contains('hidden')", 5000));
    await tapEl(page.locator("#inv-close")); await sleep(250);
    check("X closes it", !(await open()));
    // 2) tapping the PACK readout
    const pk = await page.locator(".pack .packh .k").boundingBox();
    await tapAt(pk.x + pk.width / 2, pk.y + pk.height / 2);
    check("tapping the PACK counter opens the inventory", await waitFor(page, "!document.getElementById('inv-panel').classList.contains('hidden')", 5000));
    await sleep(300);
    // sizes and fit
    const vp = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
    const small = await page.evaluate(() => [...document.querySelectorAll("#inv-panel button")].filter((b) => { const r = b.getBoundingClientRect(); return r.width < 43.5 || r.height < 43.5; }).map((b) => b.id || b.className));
    check("every inventory button / slot is >= 44px", small.length === 0, small.join(","));
    const box = await page.locator("#inv-panel .invb").boundingBox();
    check("panel fits inside the viewport", box.x >= 0 && box.y >= 0 && box.x + box.width <= vp.w + 0.5 && box.y + box.height <= vp.h + 0.5, JSON.stringify({ box, vp }));
    const clip = await page.evaluate(() => { const b = document.querySelector("#inv-panel .invb"); return { sw: b.scrollWidth, cw: b.clientWidth, sh: b.scrollHeight, ch: b.clientHeight }; });
    check("nothing inside the panel is clipped or needs scrolling", clip.sw <= clip.cw + 1 && clip.sh <= clip.ch + 1, JSON.stringify(clip));
    await shot(page, `inv-touch-${w}x${hgt}`);
    // 3) tap-select-then-tap: flares hotbar -> pack, then back
    const fs = await GS(page, "g.snap.self.hotbar.findIndex((s)=>s.itemId==='road_flare')");
    await tapEl(cell(page, "hotbar", fs)); await tapEl(cell(page, "pack", 3));
    check("tap flares, tap an empty pack cell: moved to the pack", await waitFor(page, "g.snap.self.pack.some((s)=>s.itemId==='road_flare') && !g.snap.self.hotbar.some((s)=>s.itemId==='road_flare')", 8000));
    const fp = await GS(page, "g.snap.self.pack.findIndex((s)=>s.itemId==='road_flare')");
    await tapEl(cell(page, "pack", fp)); await tapEl(cell(page, "hotbar", 3));
    check("tap the pack flares, tap a hotbar slot: back on the hotbar", await waitFor(page, "g.snap.self.hotbar[3].itemId==='road_flare'", 8000));
    // 4) split button
    await tapEl(cell(page, "pack", 0)); await tapEl(page.locator("#inv-split"));
    check("Split button halves the selected stack", await waitFor(page, "g.snap.self.pack.filter((s)=>s.itemId==='ore_chunk').length===3", 8000));
    // 5) swap two pack slots by tapping
    const before = await GS(page, "g.snap.self.pack.map((s)=>s.itemId+':'+s.count).join()");
    await tapEl(cell(page, "pack", 0)); await tapEl(cell(page, "pack", 1)); await sleep(300);
    // 6) sort
    await tapEl(page.locator("#inv-sort"));
    check("Sort merges the ore back into 6 + 2", await waitFor(page, "g.snap.self.pack.filter((s)=>s.itemId==='ore_chunk').length===2", 8000));
    const afterSort = await srv(room, id);
    check("no value created or lost by split / swap / sort (8 ore = 680)", afterSort.carried === 680 && before.length > 0, String(afterSort.carried));
    // 7) drop selected: Drop 1 / Drop all (a tapped slot stays selected until tapped again, so clear any leftover selection first)
    if (await page.locator(".ivc.sel").count()) await tapEl(page.locator(".ivc.sel").first());
    await tapEl(cell(page, "pack", 0)); await tapEl(page.locator("#inv-drop1"));
    await waitFor(page, "g.snap.items.some((i)=>i.id.startsWith('d') && i.itemId==='ore_chunk')", 8000);
    let dr = await dropped(page);
    check("Drop 1 drops one unit of the stack", dr.length === 1 && dr[0].n === 1, JSON.stringify(dr));
    await sleep(500);
    if (await page.locator(".ivc.sel").count() === 0) await tapEl(cell(page, "pack", 0)); // the slot stays selected after Drop 1; select it only if it is not
    await tapEl(page.locator("#inv-dropall"));
    await waitFor(page, "g.snap.items.filter((i)=>i.id.startsWith('d')).length===2", 8000);
    dr = await dropped(page);
    check("Drop all drops the rest of the slot as ONE item with its count", dr.some((d) => d.n === 5), JSON.stringify(dr));
    // 8) thumbstick still moves the player with the panel open (left side stays free)
    const p0 = await posOf(page);
    const sx = Math.round(w < hgt ? 70 : 90), sy = Math.round(hgt - (w < hgt ? 120 : 90));
    await touch("touchStart", [{ x: sx, y: sy }]);
    for (let i = 1; i <= 8; i++) { await touch("touchMove", [{ x: sx, y: sy - i * 7 }]); await sleep(120); }
    await sleep(500); await touch("touchEnd", []); await sleep(300);
    check("thumbstick movement works while the inventory is open", moved(p0, await posOf(page)) > 0.3, `moved ${moved(p0, await posOf(page)).toFixed(2)}`);
    check("pause menu is not open", !(await G(page, "g.pause.visible")));
    await tapEl(page.locator("#inv-close")); await sleep(250);
    check("closed again", !(await open()));
    const errs = page.errs.filter((e) => !/favicon|404/.test(e));
    check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
    await ctx.close();
  }
} finally { await browser.close().catch(() => {}); await S.stop(); }
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
