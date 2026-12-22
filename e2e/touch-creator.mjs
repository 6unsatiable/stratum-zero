#!/usr/bin/env node
// Touch character-creator e2e: real Chromium with touch emulation (hasTouch/isMobile) against the real server.
//   node e2e/touch-creator.mjs          (or: npm run test:e2e:touch-creator)
import { chromium, BROWSER_ARGS, startStack, check, results, section, newPage, G, waitFor, openGame, registerAccount, sleep } from "./lib.mjs";

const VIEWS = [["390x844", 390, 844], ["844x390", 844, 390], ["360x640", 360, 640]];
const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });
// the locker is fetched on first open
const cfg = async (page) => { await page.waitForFunction(() => !!window.__game.lobby.creator, null, { timeout: 15000 }); return G(page, "JSON.parse(JSON.stringify(g.lobby.creator.config))"); };
const stored = (page) => page.evaluate(() => { const o = JSON.parse(localStorage.getItem("stratum-zero/meta/v1") ?? localStorage.getItem(Object.keys(localStorage).find((k) => /meta/.test(k)) ?? "") ?? "{}"); return o.character ?? null; });
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const tap = async (page, sel, nth = 0) => {
  const loc = page.locator(sel).nth(nth);
  await loc.waitFor({ timeout: 5000 });
  await loc.evaluate((el) => el.scrollIntoView({ block: "center", inline: "center" }));
  await sleep(60);
  const b = await loc.boundingBox();
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  // hit-test: the element under the finger must be the target (catches overlays / z-index / pointer-events)
  const ok = await loc.evaluate((el, [x, y]) => { const t = document.elementFromPoint(x, y); return !!t && (t === el || el.contains(t)); }, [x, y]);
  if (!ok) throw new Error(`tap target ${sel}[${nth}] is covered by another element`);
  await page.touchscreen.tap(x, y);
  await sleep(120);
};
const touchDrag = async (page, cdp, x0, y0, x1, y1) => {
  const pt = (x, y) => [{ x, y, id: 1 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pt(x0, y0) });
  for (let i = 1; i <= 6; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pt(x0 + ((x1 - x0) * i) / 6, y0 + ((y1 - y0) * i) / 6) });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await sleep(150);
};
let failed = false;
try {
  for (const mode of ["guest", "account"]) for (const [name, w, h] of VIEWS) {
    section(`${mode} ${name} touch`);
    const account = mode === "account" ? await registerAccount(S, `tc${Date.now().toString(36)}${w}`) : null;
    const { ctx, page } = await newPage(browser, { viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const cdp = await ctx.newCDPSession(page);
    await openGame(page, S.base, "", { account });
    await waitFor(page, "g.lobby", 5000, "lobby");
    await tap(page, ".hub-main .tabs .tab:has-text('Character')");
    await waitFor(page, "document.querySelector('.is-creator .cr')", 5000, "creator open");
    const c0 = await cfg(page);
    // tabs: tap every tab and one non-selected tile each
    const tabIds = await page.$$eval(".cr-tab", (els) => els.map((e) => e.id));
    let changedTabs = 0;
    for (const id of tabIds) {
      await tap(page, `#${id}`);
      const on = await page.$eval(`#${id}`, (e) => e.getAttribute("aria-selected"));
      if (on !== "true") { check(`${name} tab ${id} selects`, false); continue; }
      if (id === "colors" || id === "trait") continue;
      const before = await cfg(page);
      const n = await page.locator(".cr-tile:not(.on):not(.lk)").count();
      if (n) { await tap(page, ".cr-tile:not(.on):not(.lk)", Math.min(1, n - 1)); const after = await cfg(page); if (!eq(before, after)) changedTabs++; else check(`${name} tile on ${id} changes config`, false); }
    }
    check(`${mode} ${name}: tiles on every tab change config`, changedTabs >= tabIds.length - 2, `${changedTabs}/${tabIds.length - 2}`);
    // swatches
    await tap(page, "#crtab-top");
    let b = await cfg(page); await tap(page, ".cr-sw .swatch:not(.on):not(.auto)", 2); let a = await cfg(page);
    check(`${mode} ${name}: swatch changes colour`, !eq(a, b));
    // custom HSV drag + hue slider
    await tap(page, ".cr-link"); await sleep(100);
    const plane = await page.locator(".cp-plane").first(); await plane.scrollIntoViewIfNeeded();
    const pb = await plane.boundingBox(); b = await cfg(page);
    await touchDrag(page, cdp, pb.x + pb.width * 0.2, pb.y + pb.height * 0.8, pb.x + pb.width * 0.8, pb.y + pb.height * 0.2);
    a = await cfg(page);
    check(`${mode} ${name}: HSV plane drag changes colour (page not scrolled away)`, !eq(a, b), `${b.tc}->${a.tc}`);
    const hue = await page.locator(".cp-hue").first(); await hue.scrollIntoViewIfNeeded(); const hb = await hue.boundingBox(); b = await cfg(page);
    await touchDrag(page, cdp, hb.x + hb.width * 0.1, hb.y + hb.height / 2, hb.x + hb.width * 0.7, hb.y + hb.height / 2);
    a = await cfg(page);
    check(`${mode} ${name}: hue slider drag changes colour`, !eq(a, b));
    // proportions sliders
    await tap(page, "#crtab-head");
    const sl = page.locator(".cr-sl input[type=range]").first(); await sl.scrollIntoViewIfNeeded(); const sb = await sl.boundingBox(); b = await cfg(page);
    await touchDrag(page, cdp, sb.x + sb.width * 0.5, sb.y + sb.height / 2, sb.x + sb.width * 0.95, sb.y + sb.height / 2);
    a = await cfg(page);
    check(`${mode} ${name}: height slider drag changes ht`, a.ht !== b.ht, `${b.ht}->${a.ht}`);
    // trait + colors tab target
    await tap(page, "#crtab-trait"); b = await cfg(page);
    const tn = await page.locator(".trait:not(.on):not(.lockedtrait)").count();
    if (tn) { await tap(page, ".trait:not(.on):not(.lockedtrait)", 0); a = await cfg(page); check(`${mode} ${name}: trait changes`, a.trait !== b.trait); }
    // randomize
    await sleep(800); b = await cfg(page); await tap(page, ".cr-acts .btn:has-text('Random')"); a = await cfg(page);
    check(`${mode} ${name}: randomize changes config`, !eq(a, b));
    // preview update: hub stage is told about the new config
    check(`${mode} ${name}: 3D preview avatar uses the edited config`, await G(page, "JSON.stringify(g.hubScene.entries[0].cfg) === JSON.stringify(g.lobby.creator.config) && g.hubScene.inCreator"));
    // outfit slot: save then wear
    await tap(page, ".cr-acts .btn:has-text('Save')"); await tap(page, ".cr-slot", 0);
    check(`${mode} ${name}: outfit slot saves`, await G(page, "!!g.lobby.creator.el.querySelector('.cr-slot.full')"));
    await tap(page, "#crtab-hair"); await tap(page, ".cr-tile:not(.on):not(.lk)", 1);
    const mid = await cfg(page); await tap(page, ".cr-slot.full", 0); a = await cfg(page);
    check(`${mode} ${name}: outfit slot wear restores look`, !eq(a, mid));
    // persistence
    await sleep(600);
    const final = await cfg(page);
    if (mode === "guest") check(`${name} guest: saved to localStorage`, eq(await stored(page), final));
    await sleep(800);
    await page.reload();
    await waitFor(page, "g && g.mode==='hub' && g.shell", 20000, "reload boot");
    await sleep(500);
    const { skipTitle } = await import("./lib.mjs"); await skipTitle(page);
    await waitFor(page, "g.lobby", 5000, "lobby after reload");
    await sleep(900);
    await tap(page, ".hub-main .tabs .tab:has-text('Character')");
    const re = await cfg(page);
    check(`${mode} ${name}: config persists after reload`, eq(re, final), eq(re, final) ? "" : JSON.stringify(re) + " vs " + JSON.stringify(final));
    if (mode === "guest" && w === 390) {
      // regression: after a solo run the player is back in a room; the locker used to stay locked and silently ignore every tap
      section("editable inside a room (after a solo run)");
      const { soloRun } = await import("./lib.mjs");
      await tap(page, ".hub-main .tabs .tab >> nth=0");
      await soloRun(page);
      await page.evaluate(() => window.__game.runEnd.onLobby());
      await waitFor(page, "g.mode==='hub' && g.lobby.room", 10000, "back in the room lobby");
      await tap(page, ".hub-main .tabs .tab:has-text('Character')");
      await waitFor(page, "document.querySelector('.is-creator .cr')", 5000, "creator open in room");
      const rb = await cfg(page); await tap(page, ".cr-tile:not(.on):not(.lk)", 1); const ra = await cfg(page);
      check("in a room: tile tap changes config", !eq(rb, ra));
      await tap(page, ".cr-sw .swatch:not(.on):not(.auto)", 1);
      const rc = await cfg(page);
      check("in a room: swatch tap changes colour", !eq(ra, rc));
    }
    check(`${mode} ${name}: no page errors`, page.errs.filter((e) => /PAGEERROR/.test(e)).length === 0, page.errs.slice(0, 2).join(" | "));
    await ctx.close();
  }
  // desktop mouse sanity
  section("desktop mouse");
  const { ctx, page } = await newPage(browser, { viewport: { width: 1280, height: 720 } });
  await openGame(page, S.base);
  await page.click(".tabs .tab:has-text('Character')");
  await waitFor(page, "document.querySelector('.is-creator .cr')", 5000, "creator open");
  let b = await cfg(page); await page.locator(".cr-tile:not(.on):not(.lk)").nth(1).click(); let a = await cfg(page);
  check("desktop: tile click changes config", !eq(a, b));
  b = a; await page.locator(".cr-sw .swatch:not(.on):not(.auto)").nth(2).click(); a = await cfg(page);
  check("desktop: swatch click changes colour", !eq(a, b));
  await page.locator(".cr-link").first().click(); const pb = await page.locator(".cp-plane").first().boundingBox(); b = await cfg(page);
  await page.mouse.move(pb.x + 5, pb.y + pb.height - 5); await page.mouse.down(); await page.mouse.move(pb.x + pb.width - 5, pb.y + 5, { steps: 8 }); await page.mouse.up(); a = await cfg(page);
  check("desktop: HSV drag changes colour", !eq(a, b));
  await ctx.close();
} catch (e) { console.log("ERROR", e.message); failed = true; }
finally { await browser.close(); await S.stop(); }
const bad = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
process.exit(bad || failed ? 1 : 0);
