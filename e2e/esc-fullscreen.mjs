#!/usr/bin/env node
// Esc vs fullscreen e2e (1280x720): keyboard.lock(['Escape']) after fullscreen starts, unlock on exit,
// E and Esc both close the trade panel without calling exitFullscreen.   node e2e/esc-fullscreen.mjs
import { chromium, BROWSER_ARGS, startStack, check, results, section, newPage, G, waitFor, openGame, sleep } from "./lib.mjs";
const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });
try {
  section("keyboard lock + panel close keys");
  const { ctx, page } = await newPage(browser);
  await page.addInitScript(() => {
    const w = window; w.__fs = { lock: [], unlock: 0, exit: 0, el: null };
    Object.defineProperty(document, "fullscreenElement", { get: () => w.__fs.el, configurable: true });
    Element.prototype.requestFullscreen = async function () { w.__fs.el = document.documentElement; document.dispatchEvent(new Event("fullscreenchange")); };
    document.exitFullscreen = async () => { w.__fs.exit++; w.__fs.el = null; document.dispatchEvent(new Event("fullscreenchange")); };
    const kb = { lock: async (k) => { w.__fs.lock.push(k); }, unlock: () => { w.__fs.unlock++; } };
    Object.defineProperty(navigator, "keyboard", { value: kb, configurable: true });
  });
  await openGame(page, S.base);
  await page.click("text=Solo Descent"); // generous waits: the box is often shared with other builds
  await waitFor(page, "g.mode==='run' && g.snap && g.fm", 120000, "solo run start");
  await waitFor(page, "!g.shell.screens.isActive", 90000, "loading screen to clear");
  await waitFor(page, "window.__fs.lock.length>0", 10000, "keyboard.lock called");
  check("lock(['Escape']) called after fullscreen starts", JSON.stringify(await page.evaluate("window.__fs.lock[0]")) === '["Escape"]');
  const open = () => page.evaluate(`(()=>{const g=window.__game; g.tradeOpen=true; g.net.trade=(op)=>{window.__tradeOps=(window.__tradeOps||[]).concat(op); g.tradeOpen=false; g.trade.update({t:"trade_state",open:false,cash:0});}; g.trade.update({t:"trade_state",open:true,kind:"bench",stock:[],cash:0});})()`);
  const isOpen = () => G(page, "g.trade.isOpen");
  await open(); check("panel opens", await isOpen());
  await page.keyboard.press("KeyE"); await sleep(200);
  check("E closes the panel", !(await isOpen()) && (await page.evaluate("window.__tradeOps")).includes("close"));
  await page.evaluate("window.__tradeOps=[]"); await open();
  await page.keyboard.press("Escape"); await sleep(200);
  check("Esc closes the panel", !(await isOpen()) && (await page.evaluate("window.__tradeOps")).includes("close"));
  check("exitFullscreen never called", (await page.evaluate("window.__fs.exit")) === 0);
  await page.evaluate("document.exitFullscreen()"); await sleep(200);
  check("keyboard.unlock on fullscreen exit", (await page.evaluate("window.__fs.unlock")) >= 1);
  check("no page errors", page.errs.filter((e) => !/favicon|404/.test(e)).length === 0, page.errs.slice(0, 2).join("|"));
  await ctx.close();
} finally {
  await browser.close().catch(() => {});
  await S.stop();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
