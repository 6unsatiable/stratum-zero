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
  const calm = async () => { await S.T("clear", { room, all: 1 }); await S.T("hp", { room, player: await G(page, "g.selfId"), value: 100 }); await S.T("lucidity", { room, player: await G(page, "g.selfId"), value: 100 }); };
  await S.T("jump", { room, floor: 2 });
  await waitFor(page, "g.floor===2", 30000, "floor 2");
  check("getting past floor 1 gives its tag", (await page.evaluate(() => localStorage.getItem("sz_lamp_tags"))) === "[1]");
  await page.evaluate(() => localStorage.setItem("sz_lamp_tags", JSON.stringify([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])));
  await S.T("jump", { room, floor: 12 });
  await waitFor(page, "g.floor===12 && !!g.muster", 60000, "the muster room");
  await sleep(2000);
  // stand a few steps off the board and face it
  const b = await page.evaluate(() => { const m = window.__game.muster.getObjectByName("muster-board"); return { x: m.position.x, z: m.position.z, yaw: m.rotation.y }; });
  await S.T("teleport", { room, player: await G(page, "g.selfId"), x: b.x + Math.sin(b.yaw) * 4, z: b.z + Math.cos(b.yaw) * 4 });
  await sleep(1500);
  await page.evaluate((yaw) => { const g = window.__game; g.yaw = yaw; g.pitch = 0; }, b.yaw);
  await S.T("power", { room });
  await calm();
  await sleep(5000);
  await calm();
  await sleep(400);
  await shot(page, "story-1-board");
  // walking in: from one corner of the hall, looking across it at the lift
  const c = await page.evaluate(() => { const l = window.__game.level, h = l.hall; return { x: (h.x + 0.6) * 4, z: (h.y + h.h - 0.6) * 4, tx: (l.exit.x + 0.5) * 4, tz: (l.exit.y + 0.5) * 4 }; });
  await S.T("teleport", { room, player: await G(page, "g.selfId"), x: c.x, z: c.z });
  await sleep(1500);
  await calm();
  await page.evaluate((c) => { const g = window.__game; g.yaw = Math.atan2(-(c.tx - c.x), -(c.tz - c.z)); g.pitch = 0.08; }, c);
  await sleep(1500);
  await shot(page, "story-1-hall");
  await S.T("wipe", { room, reason: "extract" });
  await waitFor(page, "!!document.getElementById('ending')", 30000, "ending");
  await sleep(5000);
  await shot(page, "story-2-ride");
  await waitFor(page, "!document.querySelector('#ending.riding')", 20000, "arrive");
  await shot(page, "story-3-ending");
  const box = await page.locator("#ending-close").boundingBox();
  check("Continue is reachable on a phone", !!box && box.y + box.height <= 390, JSON.stringify(box));
  await page.tap("#ending-close");
  check("Continue closes the ending", (await page.locator("#ending").count()) === 0);
  check("no page errors", errs.length === 0, errs.join(" | ").slice(0, 300));
} finally { await browser.close(); await S.stop(); }
const bad = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
process.exit(bad ? 1 : 0);
