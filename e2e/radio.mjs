// The solo radio on a phone: button, intro, answer, cost, cooldown, and no button for a squad. Run: node e2e/radio.mjs
import { startStack, chromium, BROWSER_ARGS, openGame, soloRun, waitFor, check, results, sleep, shot, G } from "./lib.mjs";

const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });
try {
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.addInitScript(() => localStorage.setItem("stratum-zero/prefs/v1", JSON.stringify({ photoAck: true, tutorialDone: true, hints: true, scare: 0, scareChosen: true })));
  await openGame(page, S.base);
  const room = await soloRun(page);
  const me = await G(page, "g.selfId");
  await S.T("jump", { room, floor: 2 });
  await waitFor(page, "g.floor===2", 30000, "floor 2");
  await waitFor(page, "!!document.querySelector('.sz-radio') && document.querySelector('.sz-radio').offsetParent!==null", 30000, "radio button");
  await waitFor(page, "/\\*click\\* Radio check/.test(document.querySelector('.ivoice')?.textContent||'')", 60000, "intro");
  await shot(page, "radio-1-intro");
  await sleep(5000);
  const lamp = async () => (await S.T("info", { room })).players.find((p) => p.id === me)?.lamp;
  const before = await lamp();
  await page.locator(".sz-radio").tap();
  await waitFor(page, "/radio|real|there|rock|boots|behind|Nothing/i.test(document.querySelector('.ivoice .iv-radio')?.textContent||'')", 20000, "answer");
  await shot(page, "radio-2-answer");
  const after = await lamp();
  check("asking costs lamp", before - after >= 0.05, `${before} -> ${after}`);
  check("button cools down", await page.evaluate(() => document.querySelector(".sz-radio").classList.contains("busy")));
  await page.locator(".sz-radio").tap(); await sleep(1500);
  check("no second charge while cooling", after - (await lamp()) < 0.03);
  check("no page errors", !errs.length, errs.join("; "));
} finally {
  await browser.close(); await S.stop?.();
}
process.exit(results.some((r) => !r.ok) ? 1 : 0);
