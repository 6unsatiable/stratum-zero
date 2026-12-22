#!/usr/bin/env node
// Day-2 design fixes e2e (screenshots to e2e/out/day2/): squad leave warning (PUSH/EXTRACT/lift need a confirming press),
// phone toast queue vs the break hint, Scares setting + journal screens, mutator picker with a rank-unlocked account.
//   node e2e/day2.mjs [leave|toasts|scares|journal|mutators]   (no arg = all)
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, BROWSER_ARGS, startStack, check, results, section, G, waitFor, openGame, openExtras, registerAccount, sleep, OUT, newPage } from "./lib.mjs";

const SHOTS = join(OUT, "day2"); mkdirSync(SHOTS, { recursive: true });
const only = process.argv[2];
const want = (n) => !only || only === n;
const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const snap = (page, n) => page.screenshot({ path: join(SHOTS, n + ".png") });
const mobileCtx = (w, h, extra = {}) => browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, userAgent: UA, ...extra });
const players = async (room) => (await S.T("info", { room })).players;
async function squad() {
  const A = await newPage(browser), B = await newPage(browser);
  await openGame(A.page, S.base); await A.page.click("text=Create Room");
  await waitFor(A.page, "g.roomCode && g.lobbyPlayers.length===1", 15000, "room");
  const room = await G(A.page, "g.roomCode");
  await openGame(B.page, S.base); await B.page.fill("#code-in", room); await B.page.click("text=Join Room");
  await waitFor(A.page, "g.lobbyPlayers.length===2", 15000, "B joined");
  await B.page.click("#ready-btn"); await waitFor(A.page, "document.querySelector('#start-btn')?.textContent==='Start Descent'", 10000, "B ready");
  await A.page.click("#start-btn", { noWaitAfter: true });
  const room0 = await G(A.page, "g.roomCode"); for (let i = 0; i < 40 && (await S.T("info", { room: room0 })).phase !== "run"; i++) await sleep(150);
  await S.T("enemies", { room: room0, clear: 1 }); // before the slow swiftshader load: nothing may hunt the idle squad
  await waitFor(A.page, "g.mode==='run' && g.snap && g.fm", 40000, "A run"); await waitFor(B.page, "g.mode==='run' && g.snap && g.fm", 40000, "B run");
  await waitFor(A.page, "!g.shell.screens.isActive", 20000, "A loading"); await waitFor(B.page, "!g.shell.screens.isActive", 20000, "B loading");
  return { A, B, room, idA: await G(A.page, "g.selfId"), idB: await G(B.page, "g.selfId") };
}

try {
  if (want("leave")) {
    section("squad: the lift / PUSH / EXTRACT need a confirming press and warn the squad");
    const { A, B, room, idA, idB } = await squad();
    await S.T("enemies", { room, clear: 1 }); await S.T("power", { room });
    const ex = (await S.T("info", { room })).exit;
    await S.T("teleport", { room, player: idA, x: ex[0], z: ex[1] });
    await sleep(500);
    await A.page.evaluate(() => window.__game.net.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] }));
    console.log("    notice:", await G(A.page, "g.net.lastNotice"), JSON.stringify(await S.T("info", { room })));
    await waitFor(B.page, "document.querySelector('.leavewarn:not(.hidden)')", 5000, "warning shows for B");
    await waitFor(A.page, "document.querySelector('.leavewarn:not(.hidden)')", 5000, "warning shows for A");
    await sleep(500);
    const tB = await B.page.locator(".leavewarn").innerText(), tA = await A.page.locator(".leavewarn").innerText();
    check("the squad-mate far from the lift sees who wants to descend", /ALICE|Alice|WANTS TO DESCEND/i.test(tB) && /WANTS TO DESCEND/i.test(tB), tB);
    check("the warning names the miner who is not aboard (self-view too)", /Not aboard/.test(tA) && /Not aboard/.test(tB), tA + " | " + tB);
    check("nothing happened yet: still floor 1, no card draft", (await G(A.page, "g.floor")) === 1 && (await G(A.page, "!document.querySelector('.cards:not(.hidden)')")));
    await snap(A.page, "leave-A-desktop"); await snap(B.page, "leave-B-desktop");
    for (let i = 0; i < 4 && !(await G(A.page, "!!document.querySelector('.cards:not(.hidden)')")); i++) { // the 6 s window may have lapsed behind slow screenshots: re-arm and confirm
      await sleep(700); await A.page.evaluate(() => window.__game.net.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] })); await sleep(1500);
    }
    check("the second press confirms: the card draft opens and the warning is gone", (await G(A.page, "!!document.querySelector('.cards:not(.hidden)')")) && (await A.page.locator(".leavewarn:not(.hidden)").count()) === 0);
    check("no console errors", A.page.errs.length === 0 && B.page.errs.length === 0, A.page.errs.concat(B.page.errs).join(" | "));
    await A.ctx.close(); await B.ctx.close();
  }

  if (want("toasts")) {
    for (const [w, h] of [[390, 844], [844, 390]]) {
      section(`phone toasts vs the break hint ${w}x${h}`);
      const ctx = await mobileCtx(w, h); const page = await ctx.newPage(); page.errs = []; page.on("pageerror", (e) => page.errs.push(e.message));
      await openGame(page, S.base); await sleep(300);
      await page.tap("text=Solo Descent");
      await waitFor(page, "g.mode==='run' && g.snap && g.fm", 60000, "run"); await waitFor(page, "!g.shell.screens.isActive", 30000, "loading");
      const room = await G(page, "g.roomCode"); const id = (await players(room))[0].id;
      await S.T("enemies", { room, clear: 1 }); await S.T("jump", { room, floor: 4 });
      await waitFor(page, "g.floor===4 && g.snap", 20000, "floor 4"); await sleep(5200); // let the floor card clear
      const near = await S.T("nearbarricade", { room, player: id });
      check("a barricade is near", !near.error, JSON.stringify(near));
      await S.T("enemies", { room, clear: 1 });
      await sleep(800);
      await page.evaluate(() => { const g = window.__game; for (const [n, d] of [["Scribbled", "Mark one"], ["Hoarder", "Mark two"], ["Deep Diver", "Mark three"], ["Witness", "Mark four"], ["Lamplighter", "Mark five"]]) g.shell.toasts.show({ kind: "achievement", id: n, name: n, desc: d }); });
      await waitFor(page, "document.querySelectorAll('.unlocks .unlock').length>=1", 12000, "first toast"); await snap(page, `toasts-${w}x${h}`); await sleep(200);
      const rect = (sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return r.width ? { t: r.top, b: r.bottom, l: r.left, r: r.right, v: getComputedStyle(e).visibility } : null; }, sel);
      const prompt = await rect(".hud .prompt:not(.hidden)");
      const unlocks = await page.evaluate(() => [...document.querySelectorAll(".unlocks .unlock")].map((e) => { const r = e.getBoundingClientRect(); return { t: r.top, b: r.bottom, l: r.left, r: r.right }; }));
      check("break hint is on screen", !!prompt, JSON.stringify(prompt));
      check("at most one mark toast on screen at a time on a phone", unlocks.length <= 1, `${unlocks.length}`);
      check("no toast overlaps the break hint", !prompt || unlocks.every((u) => !(u.l < prompt.r && prompt.l < u.r && u.t < prompt.b && prompt.t < u.b)), JSON.stringify([prompt, unlocks]));
      check("the toast is really showing (not a vacuous pass)", unlocks.length === 1, `${unlocks.length}`);
      let maxSeen = 0; const seen = new Set();
      for (let i = 0; i < 22; i++) { const r = await page.evaluate(() => [...document.querySelectorAll(".unlocks .unlock b")].map((e) => e.textContent)); maxSeen = Math.max(maxSeen, r.length); r.forEach((x) => seen.add(x)); await sleep(500); }
      check(`queued marks arrive one at a time and a burst is folded (${[...seen].join(" / ")})`, maxSeen <= 1 && seen.size >= 2 && [...seen].some((x) => /more/.test(x)), `max ${maxSeen}`);
      check("no page errors", page.errs.length === 0, page.errs.join(" | "));
      await ctx.close();
    }
  }

  if (want("scares")) {
    for (const [w, h, label] of [[1280, 720, "desktop"], [390, 844, "phone"]]) {
      section(`Scares setting + server sync ${label}`);
      const ctx = label === "phone" ? await mobileCtx(w, h) : await browser.newContext({ viewport: { width: w, height: h } });
      const page = await ctx.newPage(); page.errs = []; page.on("pageerror", (e) => page.errs.push(e.message));
      await openGame(page, S.base); await sleep(300);
      const act = async (sel) => (label === "phone" ? page.tap(sel) : page.click(sel));
      await act("text=Solo Descent");
      await waitFor(page, "g.mode==='run' && g.snap && g.fm", 60000, "run"); await waitFor(page, "!g.shell.screens.isActive", 30000, "loading");
      const room = await G(page, "g.roomCode");
      // open settings from the pause menu
      await page.evaluate(() => window.__game.showPause?.());
      await sleep(400);
      await act(".pause .btn:has-text('Settings')"); await sleep(400);
      await act("#set-tab-access"); await sleep(300);
      await waitFor(page, "document.querySelector('#s-scare')", 5000, "scares row");
      for (const [i, name, help] of [[0, "Full", /as designed/], [1, "Soft", /gentler/], [2, "Off", /./]]) {
        await act(`#s-scare .segbtn[data-v="${i}"]`); await sleep(500);
        const st = null;
        const on = await page.evaluate(() => [...document.querySelectorAll("#s-scare .segbtn")].map((b) => b.classList.contains("on")));
        const desc = await page.locator("#s-scare .sl small").innerText();
        const server = (await S.T("state", { room })).players[0].scarePref;
        check(`${label}: ${name} is selected and described ("${desc.slice(0, 40)}") and the server has scarePref=${i}`, on[i] === true && on.filter(Boolean).length === 1 && help.test(desc) && server === i, JSON.stringify({ on, desc, server, st }));
        await snap(page, `scares-${label}-${name}`);
      }
      check(`${label}: no page errors`, page.errs.length === 0, page.errs.join(" | "));
      await ctx.close();
    }
  }

  if (want("journal")) {
    for (const [w, h, label] of [[1280, 720, "desktop"], [390, 844, "phone"], [844, 390, "landscape"]]) {
      section(`journal screens ${label}`);
      const ctx = label === "desktop" ? await browser.newContext({ viewport: { width: w, height: h } }) : await mobileCtx(w, h);
      const page = await ctx.newPage(); page.errs = []; page.on("pageerror", (e) => page.errs.push(e.message)); page.on("console", (m) => { if (m.type() === "error" && !/GPU|GL Driver|ReadPixels/.test(m.text())) page.errs.push(m.text()); });
      await page.goto(S.base); await waitFor(page, "g && g.mode==='hub'", 30000, "boot"); await sleep(600);
      if (await page.locator("#warn-ok").isVisible().catch(() => false)) await page.click("#warn-ok");
      for (const id of ["journal", "bestiary", "achievements"]) {
        await openExtras(page); await page.click("#menu-" + id); await sleep(600);
        const m = await page.evaluate(() => { const b = document.querySelector(".modal:not(.hidden) .modal-box"); if (!b) return null; const r = b.getBoundingClientRect(); const body = document.querySelector(".modal:not(.hidden) .modal-body"); return { w: r.width, h: r.height, l: r.left, t: r.top, ow: innerWidth, oh: innerHeight, sw: body ? body.scrollWidth : 0, cw: body ? body.clientWidth : 0, text: (body?.textContent ?? "").trim().length }; });
        check(`${label} ${id}: opens inside the viewport, has content, no horizontal overflow`, !!m && m.l >= -1 && m.t >= -1 && m.l + m.w <= m.ow + 1 && m.t + m.h <= m.oh + 1 && m.text > 20 && m.sw <= m.cw + 2, JSON.stringify(m));
        await snap(page, `journal-${label}-${id}`);
        await page.click(".modal:not(.hidden) .modal-head button"); await sleep(300);
      }
      check(`${label}: no errors`, page.errs.length === 0, page.errs.join(" | "));
      await ctx.close();
    }
  }

  if (want("mutators")) {
    for (const [w, h, label] of [[1280, 720, "desktop"], [390, 844, "phone"]]) {
      section(`mutator picker with a rank-unlocked account ${label}`);
      console.log("    registering"); const acct = await registerAccount(S, "Ranker" + label.slice(0, 3) + Math.floor(Math.random() * 9999)); console.log("    registered", acct.username);
      const ctx = label === "desktop" ? await browser.newContext({ viewport: { width: w, height: h } }) : await mobileCtx(w, h);
      const page = await ctx.newPage(); page.errs = []; page.on("pageerror", (e) => page.errs.push(e.message));
      await page.addInitScript((a) => { try { localStorage.setItem("stratum-zero/account/v1", JSON.stringify({ token: a.sessionToken, username: a.username })); localStorage.setItem("stratum-zero/prefs/v1", JSON.stringify({ photoAck: true, tutorialDone: true, hints: false })); } catch { /* ignore */ } }, acct);
      await page.goto(S.base); await waitFor(page, "g && g.mode==='hub'", 30000, "boot"); await sleep(500);
      await (label === "phone" ? page.tap("#menu-play") : page.click("#menu-play")); await sleep(600); console.log("    play clicked");
      await (label === "phone" ? page.tap("text=Create Room") : page.click("text=Create Room"));
      await waitFor(page, "g.roomCode && g.lobbyPlayers.length===1", 15000, "room");
      console.log("    room up"); const room = await G(page, "g.roomCode"), id = (await S.T("state", { room })).players[0].id;
      await S.T("xp", { room, player: id, value: 21000 }); // rank 30: everything below is unlocked
      await waitFor(page, "g.lobbyPlayers.length===1", 5000); await sleep(800);
      await page.click(".runsetup > summary"); await sleep(200); // host setup is collapsed by default
      await page.evaluate(() => document.querySelector(".mp-head")?.scrollIntoView());
      const open = async () => { if ((await page.locator(".mp-grid").count()) === 0) await (label === "phone" ? page.tap(".mp-head") : page.click(".mp-head")); await sleep(300); };
      await open();
      const chips = await page.locator(".mp-chip").count(), locked = await page.locator(".mp-chip.locked").count();
      check(`${label}: picker lists the mutators, none locked at rank 30 (${chips} chips, ${locked} locked)`, chips >= 10 && locked === 0);
      const tap = async (i) => { const c = page.locator(".mp-chip").nth(i); await c.scrollIntoViewIfNeeded(); await (label === "phone" ? c.tap() : c.click()); await sleep(250); };
      await tap(0); await tap(1);
      let on = await page.locator(".mp-chip.on").count();
      check(`${label}: two taps select two chips and the picker stays open`, on === 2 && (await page.locator(".mp-grid").count()) === 1, `on=${on}`);
      await tap(2); await tap(3);
      on = await page.locator(".mp-chip.on").count();
      check(`${label}: a fourth pick is refused (max 3)`, on <= 3, `on=${on}`);
      await snap(page, `mutators-${label}`);
      await tap(0);
      const picked = await page.evaluate(() => [...document.querySelectorAll(".mp-chip.on .mc-n")].map((e) => e.textContent));
      const sum = await page.locator(".mp-sum").innerText(), mult = await page.locator(".mp-mult").innerText();
      check(`${label}: deselecting works and the summary/multiplier follow (${picked.join("+")}; ${mult})`, picked.length === on - 1 && mult !== "x1.0" && sum !== "none");
      await sleep(2500); // the lobby refreshes on a timer / profile messages: the selection must survive
      check(`${label}: the selection survives a lobby refresh`, (await page.locator(".mp-chip.on").count()) === on - 1);
      await page.click("#start-btn").catch(() => page.tap("#start-btn"));
      await waitFor(page, "g.mode==='run' && g.snap", 40000, "run");
      const muts = await G(page, "JSON.stringify(g.lobbyMutators ?? null)");
      check(`${label}: the run starts with the picked mutators (${muts})`, !!muts && JSON.parse(muts)?.length === on - 1, muts);
      check(`${label}: no page errors`, page.errs.length === 0, page.errs.join(" | "));
      await ctx.close();
    }
  }
} finally { await browser.close().catch(() => {}); await S.stop(); }
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
