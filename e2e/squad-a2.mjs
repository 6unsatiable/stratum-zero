/**
 * NEXT_WORK A.2 verification-debt e2e (2-client + mobile + objective chip clipping).
 * Uses real helpers from e2e/lib.mjs (startStack, newPage, openGame, skipTitle, waitFor, check, S.T).
 * Run on a machine with Playwright installed: node e2e/squad-a2.mjs
 */
import { BROWSER_ARGS, G, check, chromium, newPage, openGame, results, section, skipTitle, sleep, startStack, waitFor } from "./lib.mjs";

const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });

try {
  section("A.2: 2-client real downed squad card");
  const { page: pageA } = await newPage(browser, { viewport: { width: 1280, height: 720 } });
  const { page: pageB } = await newPage(browser, { viewport: { width: 1280, height: 720 } });

  await openGame(pageA, S.base, "", { fresh: true });
  await skipTitle(pageA);
  await pageA.click('button:has-text("Host")').catch(() => pageA.click("#host-btn"));
  await waitFor(pageA, "!!g.roomCode", 12000, "room code created");
  const code = await G(pageA, "g.roomCode");

  await openGame(pageB, S.base, `?room=${encodeURIComponent(code)}`, { fresh: true });
  await skipTitle(pageB);
  await pageB.click('button:has-text("Join")').catch(() => {});
  await waitFor(pageA, "g.lobbyPlayers && g.lobbyPlayers.length >= 2", 12000, "2 players in lobby");
  const bobId = await G(pageB, "g.selfId");

  await pageA.click('button:has-text("Start")').catch(() => pageA.click("#start-btn"));
  await Promise.all([
    waitFor(pageA, "g.mode === 'run' && !!g.snap", 20000, "Alice in run"),
    waitFor(pageB, "g.mode === 'run' && !!g.snap", 20000, "Bob in run"),
  ]);

  await pageA.waitForSelector("#ui .roster .rm", { timeout: 8000 });
  check("squad card visible for teammate", true);

  // Really down Bob via the server test hook (S.T)
  await S.T("hp", { room: code, player: bobId, value: 0 });
  await pageA.waitForSelector("#ui .roster .rm.down", { timeout: 8000 });
  const downText = await pageA.locator("#ui .roster .rm.down").first().innerText();
  check("downed squad card renders teammate state", downText.length > 0, downText);

  section("A.2: mobile portrait (360/390) & landscape (844) overlap + .ob-t clipping");
  for (const vp of [
    { width: 360, height: 740, name: "360x740" },
    { width: 390, height: 844, name: "390x844" },
    { width: 844, height: 390, name: "844x390" },
  ]) {
    await pageA.setViewportSize({ width: vp.width, height: vp.height });
    await pageA.evaluate(() => document.body.classList.add("mobile"));
    await sleep(150);
    const info = await pageA.evaluate(() => {
      const r = document.querySelector("#ui .hud .roster")?.getBoundingClientRect();
      const p = document.querySelector("#ui .hud .packh")?.getBoundingClientRect();
      const ob = document.querySelector("#ui .hud .objective .ob-t");
      const obR = ob?.getBoundingClientRect();
      const clipped = ob ? ob.scrollWidth > ob.clientWidth + 2 : false;
      return {
        r: r ? r.toJSON() : null,
        p: p ? p.toJSON() : null,
        obText: ob?.textContent ?? "",
        obClipped: clipped,
        obW: obR?.width ?? 0,
      };
    });
    if (info.r && info.p && info.r.width > 0 && info.p.width > 0) {
      const ox = info.r.left < info.p.right && info.r.right > info.p.left;
      const oy = info.r.top < info.p.bottom && info.r.bottom > info.p.top;
      check(`${vp.name}: .roster clear of .packh`, !(ox && oy), `${JSON.stringify({ r: info.r, p: info.p })}`);
    }
    if (info.obText) {
      check(`${vp.name}: .ob-t not clipped`, !info.obClipped, `"${info.obText}" w=${Math.round(info.obW)}px`);
    }
  }

  const bad = results.filter((x) => !x.ok).length;
  console.log(`\nsquad-a2: ${results.length - bad}/${results.length} passed`);
  if (bad > 0) process.exitCode = 1;
} finally {
  await browser.close();
  await S.stop();
}
