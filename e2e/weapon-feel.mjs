#!/usr/bin/env node
// Clicking as fast as possible: every swing or shot you see must be one the server accepted, at desktop and phone size.
//   node e2e/weapon-feel.mjs
import { chromium, BROWSER_ARGS, startStack, check, results, section, newPage, G, shot, waitFor, openGame, sleep } from "./lib.mjs";

const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });
try {
  for (const [label, viewport] of [["desk", { width: 1280, height: 720 }], ["phone", { width: 844, height: 390 }]]) {
    section(label);
    const { page } = await newPage(browser, { viewport });
    let swings = 0, sentAt = 0, swungAt = 0;
    page.on("websocket", (ws) => ws.on("framereceived", (f) => { const s = String(f.payload); if (s.includes('"kind":"swing"')) { swings++; swungAt = Date.now(); } }));
    page.on("websocket", (ws) => ws.on("framesent", (f) => { if (String(f.payload).includes('"kind":"secondary"')) sentAt = Date.now(); }));
    await openGame(page, S.base);
    await page.click("text=Solo Descent");
    await waitFor(page, "g.mode==='run' && g.snap && g.fm && !g.shell.screens.isActive", 90000, "solo run start");
    await sleep(800);
    const room = await G(page, "g.roomCode");
    const player = (await S.T("info", { room })).players[0].id;
    await S.T("lucidity", { room, player, value: 100, pin: 1 });
    await S.T("enemies", { room, clear: 1 });
    // count what the player is shown
    await page.evaluate(() => { const g = window.__game, v = g.view3d, t = v.trigger.bind(v); window.__shown = 0; v.trigger = (k) => { if (k === "swing" || k === "fire") window.__shown++; t(k); }; });
    const items = label === "desk" ? [["sledgehammer", 1], ["pipe_wrench", 1], ["shovel", 1], ["blast_charge", 6], ["rivet_gun_plus", 8], ["nail_gun", 10], ["rebar_crossbow", 4], ["dynamite", 2], ["rusty_revolver", 6]] : [["blast_charge", 6], ["sledgehammer", 1]];
    for (const [item, count] of items) {
      await S.T("clearinv", { room, player });
      await S.T("give", { room, player, item, count });
      await waitFor(page, `g.snap.self.hotbar.some((s)=>s.itemId==='${item}')`, 20000, "item in hotbar");
      const slot = await G(page, `g.snap.self.hotbar.findIndex((s)=>s.itemId==='${item}')`);
      await page.keyboard.press(`Digit${slot + 1}`);
      await sleep(2200);
      const ammo = () => G(page, `g.snap.self.hotbar.find((s)=>s.itemId==='${item}')?.count ?? 0`);
      const before = await ammo();
      swings = 0;
      await page.evaluate(() => { window.__shown = 0; });
      await page.mouse.move(viewport.width / 2, viewport.height / 2);
      for (const end = Date.now() + 3300; Date.now() < end; ) { await page.mouse.down(); await sleep(60); await page.mouse.up(); await sleep(60); } // click as fast as a player can
      await sleep(250);
      await shot(page, `feel-${label}-${item}`);
      await sleep(2000);
      const shown = await page.evaluate(() => window.__shown);
      const melee = ["sledgehammer", "pipe_wrench", "shovel"].includes(item);
      const accepted = melee ? swings : before - (await ammo());
      check(`${label} ${item}: shown uses match accepted uses`, shown > 0 && shown === accepted, `shown ${shown}, accepted ${accepted}`);
    }
    // the sledge's charged swing: Q on a keyboard, tapping the held slot again on a phone
    await S.T("clearinv", { room, player });
    await S.T("give", { room, player, item: "sledgehammer", count: 1 });
    await waitFor(page, "g.snap.self.hotbar.some((s)=>s.itemId==='sledgehammer')", 20000, "sledge");
    const at = await G(page, "g.snap.self.hotbar.findIndex((s)=>s.itemId==='sledgehammer')");
    await page.keyboard.press(`Digit${at + 1}`);
    await sleep(2500);
    swings = 0;
    // the bar only lives for the wind-up, so note that it appeared: a slow machine can miss it by looking later
    await page.evaluate(() => { window.__bar = false; new MutationObserver(() => { if (document.querySelector(".chargebar")?.getClientRects().length) window.__bar = true; }).observe(document.body, { childList: true, subtree: true }); });
    if (label === "desk") await page.keyboard.press("KeyQ");
    else await page.evaluate(() => { window.__game.input.secondaryEdge = true; });
    await sleep(350);
    check(`${label}: charge bar shows during the wind-up`, await G(page, "window.__bar"));
    await shot(page, `feel-${label}-charge`);
    await sleep(1400);
    check(`${label}: the charged blow lands once`, swings === 1, `swings ${swings}`);
    check(`${label}: and only after the wind-up`, swungAt - sentAt >= 650, `${swungAt - sentAt} ms`);
    check(`${label}: charge bar gone`, (await page.locator(".chargebar").count()) === 0);
    // a room pause holds the wind-up: nothing swings while the mine is frozen, and it finishes after the countdown
    await sleep(2500);
    swings = 0;
    await page.evaluate(() => { const g = window.__game; g.input.secondaryEdge = true; setTimeout(() => g.showPause(), 200); });
    await sleep(2000);
    check(`${label}: a pause holds the wind-up`, swings === 0 && await G(page, "g.chargeTimer===-1 && !!document.querySelector('.chargebar.held')"), `swings ${swings}`);
    await page.evaluate(() => window.__game.resume());
    await sleep(6000);
    check(`${label}: and it lands after resuming`, swings === 1 && await G(page, "g.chargeTimer===0 && !document.querySelector('.chargebar')"), `swings ${swings}`);
    const errs = page.errs.filter((e) => e.startsWith("PAGEERROR") || e.startsWith("error"));
    check(`${label}: no page errors`, errs.length === 0, errs.slice(0, 3).join(" | "));
    await page.context().close();
  }
} finally {
  await browser.close();
  await S.stop();
}
process.exit(results.some((r) => !r.ok) ? 1 : 0);
