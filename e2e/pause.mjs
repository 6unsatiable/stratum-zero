#!/usr/bin/env node
// Room-pause e2e: two real Chromium clients (1280x720) in one co-op run. A pauses with Esc-menu logic (P key), B sees "PAUSED by Alice"
// and the Resume button, the world is frozen, B resumes, the 3-2-1 countdown runs and both continue.   node e2e/pause.mjs
import { chromium, BROWSER_ARGS, startStack, check, section, newPage, G, shot, waitFor, openGame, sleep, results } from "./lib.mjs";

const S = await startStack();
const browser = await chromium.launch({ args: [...BROWSER_ARGS, "--disable-dev-shm-usage"] });
const fail = () => results.some((r) => !r.ok);
try {
  section("co-op: pausing freezes the room for both clients; any player can resume");
  const A = await newPage(browser), B = await newPage(browser);
  await openGame(A.page, S.base); await A.page.click("text=Create Room");
  await waitFor(A.page, "g.roomCode && g.lobbyPlayers.length===1", 15000, "room");
  const room = await G(A.page, "g.roomCode");
  await openGame(B.page, S.base); await B.page.fill("#code-in", room); await B.page.click("text=Join Room");
  await waitFor(A.page, "g.lobbyPlayers.length===2", 15000, "B joined");
  await B.page.click("#ready-btn"); await waitFor(A.page, "document.querySelector('#start-btn')?.textContent==='Start Descent'", 10000, "B ready");
  await A.page.click("#start-btn", { noWaitAfter: true });
  for (let i = 0; i < 40 && (await S.T("info", { room })).phase !== "run"; i++) await sleep(150);
  await S.T("enemies", { room, clear: 1 });
  for (const P of [A, B]) { await waitFor(P.page, "g.mode==='run' && g.snap && g.fm", 240000, "run"); await waitFor(P.page, "!g.shell.screens.isActive", 120000, "loading"); }
  await sleep(500);

  await A.page.keyboard.press("KeyP"); // same path as Esc / losing the pointer lock: opens the menu and asks the server to pause the room
  await waitFor(A.page, "!!g.roomPause", 8000, "A sees the room pause");
  await waitFor(B.page, "!!g.roomPause", 8000, "B sees the room pause");
  const titleB = await B.page.textContent(".pause .rtitle");
  check("B's overlay reads PAUSED by <pauser name>", /PAUSED by /.test(titleB ?? "") && !/you/.test(titleB ?? ""), titleB ?? "");
  const btn = await B.page.locator("#resume-btn").boundingBox();
  check("Resume button is visible and at least 44px tall", !!btn && btn.height >= 44 && btn.width >= 44, JSON.stringify(btn));
  check("auto-resume countdown is shown to B", /Auto-resume in/.test((await B.page.textContent(".pause-timer")) ?? ""));
  const t0 = (await S.T("info", { room })).tick; await sleep(900);
  check("server tick frozen while paused", (await S.T("info", { room })).tick === t0);
  const pos = await G(B.page, "JSON.stringify(g.snap.self.pos)"); await sleep(400);
  check("B's world did not move (frozen on the last snapshot)", (await G(B.page, "JSON.stringify(g.snap.self.pos)")) === pos);
  await shot(B.page, "pause-b");

  await B.page.click("#resume-btn"); // B did not pause, B resumes: countdown first
  await waitFor(A.page, "g.roomPause && g.roomPause.countdownAt>0", 6000, "countdown shown");
  check("resume runs a 3-2-1 countdown with the world still frozen", (await S.T("info", { room })).paused === true);
  await waitFor(A.page, "!g.roomPause", 10000, "A released"); await waitFor(B.page, "!g.roomPause", 10000, "B released");
  await sleep(600);
  check("simulation runs again after the resume", (await S.T("info", { room })).tick > t0);
  check("overlay gone on both clients", !(await A.page.locator(".pause:not(.hidden)").count()) && !(await B.page.locator(".pause:not(.hidden)").count()));
  const errs = [...A.page.errs, ...B.page.errs].filter((e) => !/favicon|404|pointer|Pointer|lock/i.test(e));
  check("no console errors", errs.length === 0, errs.slice(0, 3).join(" | "));
} catch (e) {
  console.error(e); results.push({ name: "exception", ok: false });
} finally {
  await browser.close(); await S.stop();
}
console.log(fail() ? "\nPAUSE E2E FAILED" : "\npause e2e ok");
process.exit(fail() ? 1 : 0);
