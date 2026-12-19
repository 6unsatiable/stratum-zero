#!/usr/bin/env node
// Workstream C juice check: injects fx into a real solo run, screenshots desktop + both phone viewports, asserts HUD overlap-free basics.
import { chromium, BROWSER_ARGS, startStack, check, results, section, newPage, G, shot, waitFor, openGame, soloRun, sleep } from "./lib.mjs";

const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });
try {
  for (const [tag, opts] of [["desk", {}], ["m-portrait", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }], ["m-land", { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true }]]) {
    section(`juice @ ${tag}`);
    const { page } = await newPage(browser, opts);
    await openGame(page, S.base);
    await soloRun(page);
    const room = await G(page, "g.roomCode");
    await S.T("enemies", { room, clear: 1 });
    await sleep(600);
    // enemy 4m ahead of the camera for projection
    const inject = (msgs) => page.evaluate((ms) => { const g = window.__game; const p = g.camera.position; const f = g.forward(); for (const m of ms) { const pos = m.at ? [p.x + f[0] * 4, 1.2, p.z + f[2] * 4] : undefined; g.onFx({ t: "fx", ...m, pos }); } }, msgs);
    await page.evaluate(() => { const g = window.__game; g.floorT = 100; });
    await sleep(300);
    check(`${tag}: objective tracker visible`, (await page.locator(".objective:not(.hidden)").count()) === 1);
    await shot(page, `juice-${tag}-objective`);
    await inject([{ kind: "hit", value: 14, at: 1 }, { kind: "hit", value: 30, text: "crit", at: 1 }]);
    await sleep(120);
    const nums = await page.locator(".dmgn").count(); // count first: a screenshot under software GL outlasts the 0.8 s popup life
    await shot(page, `juice-${tag}-hit`);
    check(`${tag}: damage numbers appear`, nums >= 1, String(nums));
    await page.evaluate(() => { window.__game.lastActionAt = performance.now(); });
    await inject([{ kind: "hit", value: 20, at: 1 }, { kind: "shatter", at: 1 }]);
    check(`${tag}: kill X appears`, (await page.locator(".dmgn.kill").count()) >= 1);
    await sleep(60);
    await shot(page, `juice-${tag}-kill`);
    await inject([{ kind: "hurt", value: 30 }]);
    await sleep(80);
    await shot(page, `juice-${tag}-hurt`);
    const fovBase = await G(page, "g.camera.fov");
    check(`${tag}: camera fov sane`, fovBase > 50 && fovBase < 110, String(fovBase));
    check(`${tag}: no console errors`, page.errs.length === 0, page.errs.join(" | ").slice(0, 300));
    await page.context().close();
  }
} catch (e) { check("juice scenario crashed", false, e.stack || String(e)); }
finally { await browser.close().catch(() => {}); await S.stop(); }
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
