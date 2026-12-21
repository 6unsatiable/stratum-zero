/**
 * NEXT_WORK A.2 verification-debt e2e (2-client + mobile + objective chip clipping).
 * Uses real helpers from e2e/lib.mjs (startStack, newPage, openGame, skipTitle, waitFor, check, S.T).
 * Run on a machine with Playwright installed: node e2e/squad-a2.mjs
 */
import { BROWSER_ARGS, G, check, chromium, newPage, openGame, results, section, sleep, startStack, waitFor } from "./lib.mjs";

const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });

const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const VPS = [
  { width: 360, height: 740, name: "360x740" },
  { width: 390, height: 844, name: "390x844" },
  { width: 844, height: 390, name: "844x390" },
];

/** Host (A, desktop or a real phone context) + teammate B on desktop; start the run; return both pages and B's id. */
async function startSquad(optsA) {
  const { page: pageA, ctx: ctxA } = await newPage(browser, optsA);
  const { page: pageB, ctx: ctxB } = await newPage(browser, { viewport: { width: 1280, height: 720 } });
  await openGame(pageA, S.base);
  await pageA.click("text=Create Room");
  await waitFor(pageA, "g.roomCode && g.lobbyPlayers.length===1", 15000, "room created");
  const code = await G(pageA, "g.roomCode");
  await openGame(pageB, S.base);
  await pageB.fill("#code-in", code);
  await pageB.click("text=Join Room");
  await waitFor(pageB, "g.roomCode && g.lobbyPlayers.length===2", 15000, "B joined");
  await waitFor(pageA, "g.lobbyPlayers.length===2", 15000, "A sees B");
  const bobId = await G(pageB, "g.selfId");
  await pageA.waitForSelector("#start-btn:not([disabled])", { timeout: 20000 });
  await pageA.evaluate(() => document.querySelector("#start-btn")?.click());
  await Promise.all([
    waitFor(pageA, "g.mode === 'run' && !!g.snap", 30000, "A in run"),
    waitFor(pageB, "g.mode === 'run' && !!g.snap", 30000, "B in run"),
  ]);
  await sleep(800);
  return { pageA, pageB, code, bobId, close: async () => { await ctxA.close().catch(() => {}); await ctxB.close().catch(() => {}); } };
}

try {
  section("A.2: 2-client real downed squad card (desktop)");
  {
    const { pageA, code, bobId, close } = await startSquad({ viewport: { width: 1280, height: 720 } });
    await pageA.waitForSelector("#ui .roster .rm", { timeout: 8000 });
    check("squad card visible for teammate", true);
    await S.T("hp", { room: code, player: bobId, value: 0 });
    await pageA.waitForSelector("#ui .roster .rm.down", { timeout: 8000 });
    const downText = await pageA.locator("#ui .roster .rm.down").first().innerText();
    check("downed squad card renders teammate state", downText.length > 0, downText);
    await close();
  }

  for (const vp of VPS) {
    section(`A.2: real phone ${vp.name}: roster vs PACK/BAG chip overlap + .ob-t clipping (teammate present)`);
    const { pageA, close } = await startSquad({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, userAgent: UA });
    await pageA.waitForSelector("#ui .roster .rm", { timeout: 8000 }).catch(async (e) => {
      console.log("roster debug", vp.name, JSON.stringify(await pageA.evaluate(() => { const r = document.querySelector("#ui .roster"); const cs = r && getComputedStyle(r); return { html: r?.outerHTML.slice(0, 300), disp: cs?.display, vis: cs?.visibility, op: cs?.opacity, rect: r?.getBoundingClientRect().toJSON(), players: window.__game?.snap?.players?.length, mode: window.__game?.mode, bodyCls: document.body.className }; })));
      throw e;
    });
    const info = await pageA.evaluate(() => {
      const rect = (sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return r.width > 0 ? r.toJSON() : null; };
      const ob = document.querySelector("#ui .hud .objective .ob-t");
      return { r: rect("#ui .hud .roster"), p: rect("#ui .hud .packh"), obText: ob?.textContent ?? "", obClipped: ob ? ob.scrollWidth > ob.clientWidth + 2 : false, obW: ob?.getBoundingClientRect().width ?? 0 };
    });
    check(`${vp.name}: roster and PACK chip both rendered`, !!info.r && !!info.p, JSON.stringify({ r: !!info.r, p: !!info.p }));
    if (info.r && info.p) {
      const ox = info.r.left < info.p.right && info.r.right > info.p.left;
      const oy = info.r.top < info.p.bottom && info.r.bottom > info.p.top;
      check(`${vp.name}: .roster clear of .packh`, !(ox && oy), JSON.stringify({ r: info.r, p: info.p }));
    }
    if (info.obText) check(`${vp.name}: .ob-t not clipped`, !info.obClipped, `"${info.obText}" w=${Math.round(info.obW)}px`);
    await close();
  }

  const bad = results.filter((x) => !x.ok).length;
  console.log(`\nsquad-a2: ${results.length - bad}/${results.length} passed`);
  if (bad > 0) process.exitCode = 1;
} finally {
  await browser.close();
  await S.stop();
}
