// Death beat + death card at phone size. Run: node e2e/death-beat.mjs
import { startStack, chromium, BROWSER_ARGS, openGame, soloRun, waitFor, check, results, sleep, shot, G } from "./lib.mjs";

const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });
const phone = { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, userAgent: "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36" };
try {
  for (const [label, scare] of [["full", 0], ["off", 2]]) {
    const ctx = await browser.newContext(phone);
    const page = await ctx.newPage();
    const errs = []; page.on("pageerror", (e) => errs.push(e.message)); page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
    await page.addInitScript((sc) => localStorage.setItem("stratum-zero/prefs/v1", JSON.stringify({ photoAck: true, tutorialDone: true, hints: false, scare: sc, scareChosen: true })), scare);
    await openGame(page, S.base);
    const room = await soloRun(page);
    await sleep(5000); // the floor card clears
    await S.T("spawnshared", { room, arch: "static_husk" });
    await sleep(900);
    await page.evaluate(() => { window.__beats = []; new MutationObserver(() => { const e = document.getElementById("deathbeat"); if (e && !e.classList.contains("hidden")) window.__beats.push({ mode: e.dataset.mode, black: Number(e.style.opacity), t: performance.now() }); }).observe(document.getElementById("deathbeat"), { attributes: true }); });
    await S.T("hp", { room, player: await G(page, "g.selfId"), value: 0 });
    await waitFor(page, "g.beat.active", 8000, "beat start");
    if (scare === 0) {
      // freeze the beat clock to photograph the lunge (software WebGL is far slower than a phone)
      await page.evaluate(() => { const b = window.__game.beat, u = b.update.bind(b); window.__resume = () => (b.update = u); b.update = (dt) => { if (b.t < 1.0) u(Math.min(dt, 1.0 - b.t)); }; });
      await waitFor(page, "g.beat.t >= 0.99", 8000, "lunge"); await sleep(400);
      await shot(page, "death-1-lunge");
      check("run end waits behind the beat", (await G(page, "g.mode")) === "run");
      await page.evaluate(() => window.__resume());
    }
    await waitFor(page, "g.mode==='ended' && !g.beat.active", 20000, "death card");
    await sleep(900);
    const modes = await page.evaluate(() => [...new Set(window.__beats.map((b) => b.mode))]);
    check(`scares ${label}: beat is ${scare === 0 ? "the lunge" : "a plain fade"}`, modes.join() === (scare === 0 ? "full" : "plain"), modes.join());
    await shot(page, `death-2-card-${label}`);
    const box = await page.locator("#back-lobby").boundingBox();
    check("Descend Again is on screen without scrolling", !!box && box.y >= 0 && box.y + box.height <= 390 && box.x >= 0 && box.x + box.width <= 844, JSON.stringify(box));
    const txt = await page.locator(".runbox").innerText();
    check("card leads with killer, next goal; stats folded", /WHAT KILLED YOU/.test(txt) && /deepest|best/i.test(txt) && !/LOWEST LUCIDITY/.test(txt), txt.replace(/\n+/g, " | "));
    await page.tap("#back-lobby");
    await waitFor(page, "g.mode==='run' && g.snap && g.snap.self.state==='alive' && g.floor===1", 30000, "one tap to a new run");
    check("one tap starts a new run", (await G(page, "g.mode")) === "run" && (await G(page, "g.floor")) === 1);
    check("no console errors", errs.length === 0, errs.join(" | ").slice(0, 300));
    await ctx.close();
  }
  // skipping: a key press during the beat jumps to the card
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  await openGame(page, S.base);
  const room = await soloRun(page);
  await S.T("hp", { room, player: await G(page, "g.selfId"), value: 0 });
  await waitFor(page, "g.beat.active && g.beat.t > 0.4", 8000, "beat");
  await page.keyboard.press("Space");
  check("a key press skips the beat", (await G(page, "g.beat.active")) === false && (await G(page, "g.mode")) === "ended");
  await ctx.close();
  // co-op: the first to die watches on (beat, then the spectate card); the last death is the wipe
  const host = await browser.newContext(phone), mate = await browser.newContext(phone);
  const a = await host.newPage(), b = await mate.newPage();
  await openGame(a, S.base);
  await a.click("text=Create Room");
  await waitFor(a, "!!g.roomCode", 15000, "room");
  const code = await G(a, "g.roomCode");
  await b.addInitScript(() => localStorage.setItem("stratum-zero/prefs/v1", JSON.stringify({ photoAck: true, tutorialDone: true, hints: false })));
  await b.goto(`${S.base}?join=${code}`);
  await waitFor(b, "g && g.roomCode", 20000, "join");
  await a.click("#start-btn");
  for (const p of [a, b]) await waitFor(p, "g.mode==='run' && g.snap && !g.shell.screens.isActive", 40000, "co-op run");
  await S.T("hp", { room: code, player: await G(b, "g.selfId"), value: 0 });
  await sleep(500);
  await S.T("hp", { room: code, player: await G(b, "g.selfId"), value: 0 }); // downed first, then finished off
  await waitFor(b, "g.beat.active || document.querySelector('#recap-spectate')", 60000, "mate death");
  await waitFor(b, "!g.beat.active && !!document.querySelector('.recap:not(.hidden) #recap-spectate')", 20000, "spectate card");
  check("co-op: a dead miner gets the beat, then the spectate card", (await G(b, "g.mode")) === "run");
  await shot(b, "death-3-coop-died");
  await S.T("wipe", { room: code });
  for (const p of [a, b]) await waitFor(p, "g.mode==='ended' && !g.beat.active", 20000, "wipe card");
  check("co-op: both get the wipe card", (await a.locator("#recap-goal").count()) === 1 && (await b.locator("#recap-goal").count()) === 1);
  await a.tap("#back-lobby"); await sleep(1500);
  check("co-op: Descend Again returns to the lobby, not straight into a run", (await G(a, "g.mode")) === "hub" && (await a.locator("#start-btn").count()) === 1);
} finally { await browser.close(); await S.stop(); }
const bad = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
process.exit(bad ? 1 : 0);
