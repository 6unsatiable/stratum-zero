#!/usr/bin/env node
// Pointer re-lock e2e (desktop, 1280x720): closing a panel must re-acquire the mouse inside the closing gesture.
// requestPointerLock is wrapped to count calls / optionally deny (headless Chromium may refuse the real lock).
//   node e2e/pointerlock.mjs
import { chromium, BROWSER_ARGS, startStack, check, results, section, newPage, G, waitFor, openGame, soloRun, sleep } from "./lib.mjs";
const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });
let failed = 0;
try {
  section("pointer relock after closing panels");
  const { page } = await newPage(browser);
  await openGame(page, S.base);
  await soloRun(page);
  await page.evaluate(() => {
    const c = document.querySelector("canvas"); const orig = c.requestPointerLock.bind(c);
    window.__lk = { calls: 0, deny: false, inClose: -1 };
    c.requestPointerLock = (...a) => { window.__lk.calls++; if (window.__lk.deny) return Promise.reject(new DOMException("denied", "SecurityError")); try { return orig(...a); } catch (e) { return Promise.reject(e); } };
  });
  const calls = () => page.evaluate(() => window.__lk.calls);
  const hintVisible = () => page.evaluate(() => { const h = document.querySelector(".lockhint"); return !!h && !h.classList.contains("hidden"); });
  const openNote = () => page.evaluate(() => { const g = window.__game; g.trade.showNote("note_gas", false); document.exitPointerLock(); /* the real note_read path frees the mouse */ });
  const G2 = (e) => G(page, e);

  // 1. note card: Close button
  await sleep(500);
  await page.mouse.move(640, 360);
  let n0 = await calls(); await openNote(); await sleep(400);
  check("note open: game does not want the lock (no hint)", !(await hintVisible()));
  await page.click("#note-close");
  await sleep(300);
  check("closing the note via the Close button requests pointer lock", (await calls()) > n0, `${n0}->${await calls()}`);
  const lockedA = await page.evaluate(() => document.pointerLockElement === document.querySelector("canvas"));
  console.log(`    (real lock granted in this browser: ${lockedA})`);

  // 2. note card: Esc
  n0 = await calls(); await openNote(); await sleep(400);
  await page.keyboard.press("Escape");
  await sleep(300);
  check("closing the note with Esc requests pointer lock", (await calls()) > n0, `${n0}->${await calls()}`);

  // 3. trade panel closing with E (the server's close reply is simulated: the stubbed net.trade flips the panel off like trade_state{open:false})
  await page.evaluate(() => {
    const g = window.__game; g.tradeOpen = true;
    g.net.trade = () => { g.tradeOpen = false; g.trade.update({ t: "trade_state", open: false, cash: 0 }); };
    g.trade.update({ t: "trade_state", open: true, kind: "bench", stock: [], cash: 0 });
    document.exitPointerLock(); /* trade_state open frees the mouse */
  });
  await sleep(300); n0 = await calls();
  check("trade panel is open before E", await G2("g.trade.isOpen"));
  await page.keyboard.press("KeyE"); await sleep(300);
  check("closing trade (E) requests pointer lock", !(await G2("g.trade.isOpen")) && (await calls()) > n0, `${n0}->${await calls()}`);

  // 4. denied lock: hint shows, next click retries and hides it once locked/denied state clears
  await page.evaluate(() => { window.__lk.deny = true; document.exitPointerLock(); });
  await sleep(300);
  await page.evaluate(() => { const g = window.__game; if (g.pause.visible) g.resume(); });
  await waitFor(page, "!g.roomPause && !g.pause.visible", 12000, "room-pause resume countdown (3-2-1) to finish"); // the Esc-menu pause now freezes the room: resume ends with a countdown
  await sleep(300);
  check("lock denied while wanted: 'Click to look around' hint is shown", await hintVisible());
  n0 = await calls();
  await page.evaluate(() => { window.__lk.deny = false; });
  await page.mouse.click(640, 360); await sleep(400);
  check("next click retries the lock", (await calls()) > n0, `${n0}->${await calls()}`);
  const locked = await page.evaluate(() => document.pointerLockElement === document.querySelector("canvas"));
  if (locked) check("hint hidden once locked", !(await hintVisible()));
  else console.log("    (headless refused the real lock; hint-hide-on-lock not asserted)");

  // 5. pause menu intentionally open: do not re-lock, no hint
  await page.evaluate(() => { const g = window.__game; g.showPause(); });
  await sleep(300); n0 = await calls();
  const pb = await page.locator(".pausebox").boundingBox(); await page.mouse.click(pb.x + pb.width - 4, pb.y + pb.height - 4); await sleep(200); // padding inside the pause box (a click on the bare backdrop resumes)
  check("pause open: no re-lock attempts and no hint", (await calls()) === n0 && !(await hintVisible()));
} catch (e) { console.log("FATAL", e.message); failed = 1; }
finally { await browser.close(); await S.stop?.(); }
const bad = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
process.exit(bad || failed ? 1 : 0);
