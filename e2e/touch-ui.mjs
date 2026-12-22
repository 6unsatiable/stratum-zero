#!/usr/bin/env node
// Touch UI e2e: REAL CDP touch input at phone sizes (390x844, 844x390, 360x640). Guards the UI sweep fixes:
// 44px tap targets, no fullscreen-button/logo overlap, creator tool column never over the panel, sticky Start button,
// toasts never over the pause menu, net-quality bar clear of the corner buttons, panels open/close, reconnect screen.
//   node e2e/touch-ui.mjs        (UI_SHOTS=dir to also save screenshots)
import { chromium, BROWSER_ARGS, startStack, check, results, section, G, waitFor, openGame, openExtras, sleep } from "./lib.mjs";
const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const SHOTS = process.env.UI_SHOTS;
const MIN = 43.5;
/** visible, interactive, topmost-at-centre controls smaller than 44 px (checkboxes are covered by their 44 px label) */
const SMALL = `(() => { const out = []; const vw = innerWidth, vh = innerHeight;
  for (const e of document.querySelectorAll("button, input:not([type=checkbox]), select, textarea, [role=button]")) {
    const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
    let n = e, hid = false; while (n && n !== document.body) { const s = getComputedStyle(n); if (s.display === "none" || s.visibility === "hidden" || n.classList.contains("hidden")) { hid = true; break; } n = n.parentElement; } if (hid) continue;
    if (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;
    const t = document.elementFromPoint(Math.min(vw - 1, Math.max(0, r.left + r.width / 2)), Math.min(vh - 1, Math.max(0, r.top + r.height / 2))); if (!t || !(t === e || e.contains(t) || t.contains(e))) continue;
    if (r.width < ${MIN} || r.height < ${MIN}) out.push((e.id || e.className || e.tagName) + " " + Math.round(r.width) + "x" + Math.round(r.height) + " [" + (e.textContent || "").trim().slice(0, 14) + "]"); }
  return out; })()`;
const rect = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); const st = getComputedStyle(e); return r.width && st.display !== "none" ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null; }, sel);
const hit = (a, b) => a && b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
try {
  {
    section("brand new player");
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, userAgent: UA });
    const page = await ctx.newPage();
    await page.goto(S.base);
    await waitFor(page, "g && g.mode==='hub'", 30000, "boot");
    await page.tap("#warn-ok"); await page.tap("#menu-play");
    check("first Play goes straight into a solo run, no forms", await waitFor(page, "g.mode==='run'", 30000));
    await ctx.close();
  }
  for (const [w, h] of [[390, 844], [844, 390], [360, 640]]) {
    const tag = `${w}x${h}`;
    section(`touch ui ${tag}`);
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, userAgent: UA });
    const page = await ctx.newPage(); page.errs = [];
    page.on("pageerror", (e) => page.errs.push(e.message));
    const cdp = await ctx.newCDPSession(page);
    // a returning visitor (a brand new one goes from Play straight into the mine, checked below)
    await ctx.addInitScript(() => { if (!localStorage.getItem("stratum-zero/prefs/v1")) localStorage.setItem("stratum-zero/prefs/v1", JSON.stringify({ tutorialDone: true })); });
    const tap = async (locOrSel) => { const loc = typeof locOrSel === "string" ? page.locator(locOrSel).first() : locOrSel; await loc.scrollIntoViewIfNeeded(); const b = await loc.boundingBox(); if (!b) throw new Error("no box for " + locOrSel); const x = b.x + b.width / 2, y = b.y + b.height / 2;
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 0 }] }); await sleep(60); await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await sleep(250); };
    const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${tag}-${n}.png` }); };
    const small = async (what) => { const s = await page.evaluate(SMALL); check(`${tag} ${what}: every tap target >= 44px`, s.length === 0, s.slice(0, 5).join(" | ")); };
    await page.goto(S.base);
    await waitFor(page, "g && g.mode==='hub'", 30000, "boot");
    await sleep(500);
    // photosensitivity notice
    check(`${tag} warning shows`, await page.locator("#warn-ok").isVisible());
    await small("warning"); await shot("warn");
    await tap("#warn-ok");
    // title + panels
    await small("title"); await shot("title");
    for (const id of ["settings", "bestiary", "journal", "achievements", "credits", "changelog"]) {
      if (id !== "settings") await openExtras(page, { tap: true });
      await tap("#menu-" + id); await sleep(300);
      const open = await page.locator(".modal:not(.hidden)").count();
      check(`${tag} ${id} opens`, open === 1);
      await small(id); if (id === "settings") await shot("settings");
      if (id === "settings") for (const t of ["audio", "controls", "access"]) { await tap("#set-tab-" + t); await sleep(200); await small("settings/" + t); if (t === "controls") await shot("settings-controls"); }
      await tap(".modal:not(.hidden) .modal-head button"); await sleep(250);
      check(`${tag} ${id} closes and title is back`, (await page.locator(".modal:not(.hidden)").count()) === 0 && await page.locator("#menu-play").isVisible());
    }
    await tap("#menu-play"); await sleep(400);
    await small("account gate"); await shot("auth");
    await tap(".authguest button:has-text('Continue as guest')"); await sleep(200);
    // hub
    await small("hub"); await shot("hub");
    const logo = await rect(page, ".hub-top .logo"), fs = await rect(page, "#fs-btn");
    check(`${tag} fullscreen button does not sit on the hub logo`, !fs || !hit(logo, fs), JSON.stringify([logo, fs]));
    await tap(".tabs .tab:nth-child(2)"); await sleep(500);
    await small("creator"); await shot("creator");
    const panel = await rect(page, ".hub-panel"), col = await rect(page, ".cr-sb-row:first-child");
    check(`${tag} creator tool column stays off the panel`, !panel || !col || !hit(panel, { ...col, b: col.b - 2 }), JSON.stringify([panel, col]));
    const poses = await rect(page, ".cr-sb-row.poses");
    check(`${tag} creator pose row clear of tool column`, !poses || !col || !hit(poses, col), JSON.stringify([poses, col]));
    await tap(".tabs .tab:nth-child(3)"); await sleep(400); await small("shop"); await shot("shop");
    await page.evaluate(() => { document.querySelector(".hub-content").scrollTop = 99999; });
    await tap(".tabs .tab:nth-child(1)"); await sleep(300);
    check(`${tag} switching tab resets the panel scroll`, (await page.evaluate(() => document.querySelector(".hub-content").scrollTop)) === 0);
    await tap("button:visible:has-text('Create Room')"); await sleep(1200);
    await small("room"); await shot("room");
    const sb = await rect(page, "#start-btn");
    check(`${tag} Start button is on screen without scrolling`, sb && sb.t >= 0 && sb.b <= h + 1, JSON.stringify(sb));
    // CHAT and SQD only exist with company, so a teammate joins before the run
    const code = await G(page, "g.roomCode");
    const mateCtx = await browser.newContext({ viewport: { width: 640, height: 360 } });
    const mate = await mateCtx.newPage();
    await openGame(mate, S.base, "?room=" + code);
    await mate.click("button:visible:has-text('Join Room')");
    check(`${tag} teammate joins`, await waitFor(page, "g.lobbyPlayers.length===2", 30000, "teammate"));
    await tap("#start-btn");
    await waitFor(page, "g.mode==='run' && g.snap && g.fm", 90000, "run");
    await waitFor(page, "!g.shell.screens.isActive", 60000, "loading");
    await sleep(1500);
    // run
    await small("run HUD"); await shot("run");
    check(`${tag} fullscreen button hidden during a run`, !(await rect(page, "#fs-btn")));
    const netq = await rect(page, ".netq");
    for (const sel of [".sbbtn", ".chatbtn:not(.sbbtn)", ".pausebtn", ".sz-lamp"]) { const r = await rect(page, sel); check(`${tag} net bar clear of ${sel}`, !netq || !r || !hit(netq, r), JSON.stringify([netq, r])); }
    // queue a toast, then pause: the toast must not float over the pause menu
    await page.evaluate(() => { const g = window.__game; g.shell.toasts.show({ kind: "achievement", id: "x", name: "Test Mark", desc: "Toast over pause" }); });
    await sleep(900);
    await tap(".pausebtn"); await sleep(500);
    check(`${tag} pause menu opens`, await page.locator(".pause:not(.hidden)").count() === 1);
    const tv = await page.evaluate(() => { const t = document.querySelector(".unlocks"); return t ? getComputedStyle(t).visibility : "hidden"; });
    check(`${tag} toasts hidden while paused`, tv === "hidden", tv);
    await small("pause"); await shot("pause");
    await tap("#resume-btn");
    await page.waitForFunction(() => !document.querySelector(".pause:not(.hidden)"), null, { timeout: 15000 }).catch(() => {}); // room pause: the 3-2-1 countdown runs first, then the overlay goes
    check(`${tag} resume works`, await page.locator(".pause:not(.hidden)").count() === 0);
    // orientation change mid-run keeps the corner buttons on screen
    const cdp2 = await ctx.newCDPSession(page);
    await cdp2.send("Emulation.setDeviceMetricsOverride", { width: h, height: w, deviceScaleFactor: 2, mobile: true }); await sleep(800);
    for (const sel of [".chatbtn", ".pausebtn"]) { const r = await rect(page, sel); check(`${tag} rotated: ${sel} on screen`, r && r.l >= 0 && r.r <= h + 1 && r.t >= 0 && r.b <= w + 1, JSON.stringify(r)); }
    await shot("rotated");
    await cdp2.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile: true }); await sleep(600);
    // chat wheel buttons
    await tap(".chatbtn:not(.sbbtn)"); await sleep(500); await small("chat wheel"); await shot("chat");
    await page.keyboard.press("Escape"); await sleep(300);
    // disconnect: kill the socket, expect the reconnect screen with usable buttons
    await ctx.setOffline(true);
    await page.evaluate(() => { const kill = () => { const ws = window.__game.net.ws; ws && ws.close(4000); }; kill(); window.__killT = setInterval(kill, 700); });
    const sawRc = await waitFor(page, "document.querySelector('#reconnect-screen:not(.hidden)')", 25000, "reconnect screen");
    check(`${tag} reconnect screen shows when the link drops`, sawRc, sawRc ? "" : await page.evaluate(() => { const g = window.__game; return `status=${g.net.status} paused=${g.paused()} wheel=${g.shell.wheel.open} reconnectAt=${g.reconnectAt} mode=${g.mode} online=${navigator.onLine}`; }));
    await sleep(500); await shot("reconnect"); await small("reconnect screen");
    check(`${tag} no duplicate HUD banner over the reconnect card`, await page.evaluate(() => { const c = document.querySelector(".hud .conn"); return !c || getComputedStyle(c).display === "none"; }));
    if (sawRc) { await tap("#reconnect-leave"); await sleep(600); check(`${tag} 'Give up and leave' works`, !(await page.locator("#reconnect-screen:not(.hidden)").count())); }
    await page.evaluate(() => clearInterval(window.__killT));
    await ctx.setOffline(false);
    const errs = page.errs.filter((e) => !/favicon|404/.test(e));
    check(`${tag} no page errors`, errs.length === 0, errs.slice(0, 3).join(" | "));
    await ctx.close(); await mateCtx.close();
  }
} finally { await browser.close().catch(() => {}); await S.stop(); }
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
