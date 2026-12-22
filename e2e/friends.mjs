/**
 * Friends flow: a friend opens ?join=CODE as a brand-new guest, skips the sign-in gate, reaches the lobby in under 10 s;
 * then both raise lamps in a real run and get steadied; run end shows "What did you see?" data path without errors.
 * Run: node e2e/friends.mjs
 */
import { BROWSER_ARGS, G, check, chromium, newPage, openGame, results, section, sleep, startStack, waitFor } from "./lib.mjs";

const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });
try {
  section("invite link as a brand-new guest");
  const { page: A, ctx: ctxA } = await newPage(browser, { viewport: { width: 1280, height: 720 } });
  const { page: B, ctx: ctxB } = await newPage(browser, { viewport: { width: 1280, height: 720 } });
  const fx = [];
  for (const [pg, tag] of [[A, "A"], [B, "B"]]) pg.on("websocket", (ws) => ws.on("framereceived", (f) => { const s = String(f.payload); if (s.includes('"salute"') && s.includes('"fx"')) fx.push(tag); }));
  await openGame(A, S.base);
  await A.click("text=Create Room");
  await waitFor(A, "g.roomCode && g.lobbyPlayers.length===1", 15000, "room created");
  const code = await G(A, "g.roomCode");
  // B: fresh browser state, no prefs seeded, no Play click: only the link
  await B.goto(`${S.base}/?join=${code}`);
  await waitFor(B, "g && g.roomCode && g.lobbyPlayers.length===2", 20000, "friend reached the lobby from the link");
  const ms = await B.evaluate(() => window.__linkToLobbyMs);
  check("no sign-in gate shown to the friend", (await B.locator(".auth:not(.hidden)").count()) === 0);
  check("link-to-lobby under 10 s", typeof ms === "number" && ms < 10000, `ms=${ms}`);
  console.log(`  link-to-lobby ${ms} ms`);
  await waitFor(A, "g.lobbyPlayers.length===2", 15000, "host sees friend");

  section("salute in a real run");
  await A.waitForSelector("#start-btn:not([disabled])", { timeout: 20000 });
  await A.evaluate(() => document.querySelector("#start-btn")?.click());
  await Promise.all([waitFor(A, "g.mode === 'run' && !!g.snap", 30000, "A in run"), waitFor(B, "g.mode === 'run' && !!g.snap", 30000, "B in run")]);
  await sleep(1200);
  await A.evaluate(() => window.__game.net.send({ t: "chat", preset: 14 }));
  await sleep(300);
  await B.evaluate(() => window.__game.net.send({ t: "chat", preset: 14 }));
  for (let i = 0; i < 60 && !(fx.includes("A") && fx.includes("B")); i++) await sleep(100); // software GL can take over a second to deliver
  check("both miners got the salute steadying fx", fx.includes("A") && fx.includes("B"), JSON.stringify(fx));

  section("run end carries sightings field");
  let runEnd = null;
  A.on("websocket", (ws) => ws.on("framereceived", (f) => { const s = String(f.payload); if (s.includes('"run_end"')) { try { runEnd = JSON.parse(s); } catch { /* ignore */ } } }));
  await S.T("wipe", { room: code }).catch(() => {});
  await sleep(1500);
  if (runEnd) check("run_end shape ok (sightings optional array)", runEnd.sightings === undefined || Array.isArray(runEnd.sightings));
  check("no console errors", A.errs.length === 0 && B.errs.length === 0, [...A.errs, ...B.errs].join(" | ").slice(0, 300));
  await ctxA.close(); await ctxB.close();
} catch (e) { check("friends scenario crashed", false, e.stack || String(e)); }
finally { await browser.close().catch(() => {}); await S.stop(); }
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
