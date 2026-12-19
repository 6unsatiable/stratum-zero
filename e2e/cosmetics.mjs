#!/usr/bin/env node
// 0.8.1 cosmetics + monster-readability probe.   node e2e/cosmetics.mjs   (E2E_DIST=<prebuilt dist> to reuse a build)
//  - "Mark earned" toast must not draw over / queue behind-through the inventory panel (desktop + phones)
//  - phone: the pack chip tap halo (::before) must not sit above the BAG button (elementFromPoint at 390x844 and 844x390)
//  - monsters at 3 / 12 / 16 / 20 m, in and out of the headlamp beam: A (monster) + B (cleared) shots for a pixel-diff readability metric, draw calls < 400
import { chromium, BROWSER_ARGS, startStack, check, results, section, G, shot as rawShot, waitFor, openGame, sleep, OUT } from "./lib.mjs";
const shot = (page, name) => rawShot(page, name).catch(() => console.log(`    (screenshot ${name} skipped)`));
const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const CONFIGS = [
  ["phone-390x844", { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, userAgent: UA }, [[3, 0], [16, 0], [20, 0]]],
  ["phone-844x390", { viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, userAgent: UA }, [[12, 0], [12, 44]]],
  ["desktop", { viewport: { width: 1280, height: 720 } }, [[3, 0], [16, 0], [20, 0], [12, 0], [12, 44]]],
];
const MARK = "window.__game.shell.toasts.show({ kind: 'achievement', id: 'cos', name: 'Test Mark', desc: 'cosmetics probe' })";
let keepRoom = "";
try {
  for (const [tag, opts, cases] of CONFIGS) {
    const phone = !!opts.isMobile;
    section(`${tag}: mark toast vs inventory, BAG hit-test, monster readability`);
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
    await openGame(page, S.base); await sleep(400);
    await (phone ? page.tap("text=Solo Descent") : page.click("text=Solo Descent"));
    await waitFor(page, "g.mode==='run' && g.snap && g.fm", 90000, "run"); await waitFor(page, "!g.shell.screens.isActive", 90000, "loading"); await waitFor(page, "g.roomCode", 30000, "room"); await sleep(500);
    const room = await G(page, "g.roomCode"); keepRoom = room; const pid = await G(page, "g.selfId");
    await S.T("lucidity", { room, player: pid, value: 100, pin: 1 }); await S.T("enemies", { room, clear: 1 });
    // ---- BAG hit test (phones)
    if (phone) {
      const hit = await page.evaluate(() => {
        const bag = document.querySelector("#hud-inv"), chip = document.querySelector(".pack .packh"); const b = bag.getBoundingClientRect(), c = chip.getBoundingClientRect();
        const at = (x, y) => { const e = document.elementFromPoint(x, y); return !!e && (e === bag || bag.contains(e)); };
        const pts = [[b.x + b.width / 2, b.y + b.height / 2], [b.x + 4, b.y + 4], [b.right - 4, b.y + 4], [b.x + 4, b.bottom - 4], [b.right - 4, b.bottom - 4]];
        const halo = document.elementFromPoint(c.x - 4, c.y + c.height / 2); // the 8px tap halo outside the chip still belongs to the pack
        return { bagHits: pts.map((p) => at(p[0], p[1])), halo: halo ? (halo.closest(".pack") ? "pack" : halo.className) : "none" };
      });
      check(`${tag}: elementFromPoint centre + 4 corners of BAG hit BAG`, hit.bagHits.every(Boolean), JSON.stringify(hit.bagHits));
      check(`${tag}: pack chip tap halo still belongs to the pack`, hit.halo === "pack", hit.halo);
    }
    // ---- Mark toast vs inventory
    const open = () => (phone ? page.tap("#hud-inv") : page.keyboard.press("KeyI"));
    await open(); await waitFor(page, "!document.getElementById('inv-panel').classList.contains('hidden')", 5000, "inventory open"); await sleep(250);
    await page.evaluate(MARK); await sleep(1500);
    const during = await page.evaluate(() => ({ n: document.querySelectorAll(".unlocks .unlock").length, vis: getComputedStyle(document.querySelector(".unlocks")).visibility }));
    check(`${tag}: no Mark toast over the open inventory`, during.n === 0 || during.vis === "hidden", JSON.stringify(during));
    await (phone ? page.tap("#inv-close") : page.keyboard.press("KeyI")); await sleep(300);
    const shown = await waitFor(page, "document.querySelectorAll('.unlocks .unlock').length>0", 4000, "held toast after close");
    check(`${tag}: the held Mark toast appears after the inventory closes`, shown);
    await sleep(phone ? 3600 : 5000);
    // ---- monsters: move to the cell with the longest straight open run (>= 6 cells = 24 m) and face along it, so 20 m is genuinely in line of sight
    const spot = await page.evaluate(() => {
      const L = window.__game.level; let best = null;
      for (let cy = 1; cy < L.h - 1; cy++) for (let cx = 1; cx < L.w - 1; cx++) {
        if (L.cells[cy * L.w + cx] === 0) continue;
        for (const [dx, dz] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
          let run = 0; while (run < 12 && cx + dx * (run + 1) >= 0 && cy + dz * (run + 1) >= 0 && cx + dx * (run + 1) < L.w && cy + dz * (run + 1) < L.h && L.cells[(cy + dz * (run + 1)) * L.w + cx + dx * (run + 1)] !== 0) run++;
          if (!best || run > best.run) best = { run, x: (cx + 0.5) * 4, z: (cy + 0.5) * 4, yaw: Math.atan2(-dx, -dz) };
        }
      }
      return best;
    });
    await S.T("teleport", { room, player: pid, x: spot.x, z: spot.z, yaw: spot.yaw });
    await page.evaluate((y) => { window.__game.yaw = y; window.__game.pitch = 0; }, spot.yaw); await sleep(1500);
    check(`${tag}: found a straight open run >= 6 cells (${spot.run} cells)`, spot.run >= 6, JSON.stringify(spot));
    for (const [d, a] of cases) {
      const name = `${tag}-d${d}-a${a}`;
      await S.T("enemies", { room, clear: 1 }); await S.T("hp", { room, player: pid, value: 100 }); await S.T("lucidity", { room, player: pid, value: 100, pin: 1 });
      const cam = await page.evaluate(() => { const g = window.__game, p = g.camera.position, f = g.forward(); return { x: p.x, z: p.z, fx: f[0], fz: f[2] }; });
      const r = a * Math.PI / 180, dx = cam.fx * Math.cos(r) - cam.fz * Math.sin(r), dz = cam.fx * Math.sin(r) + cam.fz * Math.cos(r);
      const sp = await S.T("spawnshared", { room, arch: "static_husk", x: cam.x + dx * d, z: cam.z + dz * d, yaw: Math.atan2(-dx, -dz) });
      await sleep(450);
      const dist = await page.evaluate((id) => { const g = window.__game, e = (g.snap?.entities ?? []).find((x) => x.id === id); if (!e) return -1; const p = g.camera.position; return Math.hypot(e.pos[0] - p.x, e.pos[2] - p.z); }, sp.id);
      await rawShot(page, `cos-${name}-A`);
      const calls = await G(page, "g.renderer.info().calls").catch(() => -1);
      check(`${name}: monster on wire (dist ${dist.toFixed(1)} m), draw calls ${calls} < 400`, !!sp.id && dist > 0 && calls < 400, `${sp.id} ${dist} ${calls}`);
      await S.T("enemies", { room, clear: 1 }); await sleep(350);
      await rawShot(page, `cos-${name}-B`);
    }
    check(`${tag}: no page errors`, errs.length === 0, errs.slice(0, 2).join(" | "));
    await ctx.close();
  }
} finally { await browser.close(); await S.stop(); }
const bad = results.filter((r) => !r.ok); console.log(`\n${results.length - bad.length}/${results.length} passed`); process.exit(bad.length ? 1 : 0);
