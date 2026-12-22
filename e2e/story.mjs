// The last shift: opening line, a tag per floor, the bottom floor's board and calls, the ending. Run: node e2e/story.mjs
import { startStack, chromium, BROWSER_ARGS, openGame, soloRun, waitFor, check, results, sleep, shot, G } from "./lib.mjs";

const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });
try {
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.addInitScript(() => localStorage.setItem("stratum-zero/prefs/v1", JSON.stringify({ photoAck: true, tutorialDone: true, hints: false, scare: 0, scareChosen: true })));
  await openGame(page, S.base);
  const room = await soloRun(page);
  await S.T("jump", { room, floor: 2 });
  await waitFor(page, "g.floor===2", 30000, "floor 2");
  check("getting past floor 1 gives its tag", (await page.evaluate(() => localStorage.getItem("sz_lamp_tags"))) === "[1]");
  await S.T("jump", { room, floor: 12 });
  await waitFor(page, "g.floor===12 && !!g.muster", 60000, "the muster board");
  await sleep(2000);
  // stand a few steps off the board and face it
  const b = await page.evaluate(() => { const m = window.__game.muster; return { x: m.position.x, z: m.position.z, yaw: m.rotation.y }; });
  await S.T("teleport", { room, player: await G(page, "g.selfId"), x: b.x + Math.sin(b.yaw) * 2.2, z: b.z + Math.cos(b.yaw) * 2.2 });
  await sleep(1500);
  await page.evaluate((yaw) => { const g = window.__game; g.yaw = yaw; g.pitch = 0; }, b.yaw);
  await sleep(6000);
  await shot(page, "story-1-board");
  await S.T("wipe", { room, reason: "extract" });
  await waitFor(page, "!!document.getElementById('ending')", 30000, "ending");
  await shot(page, "story-2-ending");
  const box = await page.locator("#ending-close").boundingBox();
  check("Continue is reachable on a phone", !!box && box.y + box.height <= 390, JSON.stringify(box));
  await page.tap("#ending-close");
  check("Continue closes the ending", (await page.locator("#ending").count()) === 0);
  check("no page errors", errs.length === 0, errs.join(" | ").slice(0, 300));
} finally { await browser.close(); await S.stop(); }
const bad = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
process.exit(bad ? 1 : 0);
