#!/usr/bin/env node
// Guest "Save progress": hub button after a run -> create account adopting the guest's progress.  node e2e/guestSave.mjs
import { chromium, BROWSER_ARGS, startStack, check, results, waitFor, openGame, sleep, soloRun, G, newPage } from "./lib.mjs";
const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });
try {
  const { page } = await newPage(browser);
  await openGame(page, S.base);
  await soloRun(page);
  await G(page, "g.leaveRoom()");
  await waitFor(page, "g.mode==='hub'", 15000, "back in hub");
  await waitFor(page, "!!document.querySelector('#hub-save-progress')", 8000, "hub Save progress button");
  check("guest hub shows Save progress after a run", true);
  await page.click("#hub-save-progress");
  await page.waitForSelector("#auth-user", { timeout: 8000 }); if (await page.locator(".tab:has-text(\"Create\")").count()) await page.click(".tab:has-text(\"Create\")");
  const name = "gs" + Math.floor(Math.random() * 1e6);
  await page.fill("#auth-user", name); await page.fill("#auth-pass", "e2e-password-1");
  await page.click(".auth .btn.primary.big");
  await page.waitForSelector("#auth-saved", { timeout: 8000 });
  await page.check("#auth-saved"); await page.click("button:has-text('I saved it - continue')");
  await page.waitForLoadState("load"); await sleep(1500);
  const user = await page.evaluate(() => { try { return JSON.parse(localStorage.getItem("stratum-zero/account/v1") || "{}").username; } catch { return null; } });
  check("reloaded as the new account", user === name, String(user));
} finally { await browser.close().catch(() => {}); await S.stop(); }
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
