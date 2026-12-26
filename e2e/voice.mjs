#!/usr/bin/env node
// Proximity voice chat (Settings toggle): two real browser clients with fake microphones in one run. Checks the WebRTC mesh connects through the
// game-socket relay, spatial panners get positioned, the mic level reaches the server as noise, and per-player mute silences one speaker.
import { chromium, BROWSER_ARGS, startStack, check, results, section, newPage, G, openGame, sleep, waitFor } from "./lib.mjs";

const S = await startStack();
const browser = await chromium.launch({ args: [...BROWSER_ARGS, "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--disable-features=WebRtcHideLocalIpsWithMdns", "--autoplay-policy=no-user-gesture-required"] });
try {
  section("voice");
  const mk = async () => { const r = await newPage(browser, { permissions: ["microphone"] }); return r; };
  const { page: A, ctx: ctxA } = await mk();
  const { page: B, ctx: ctxB } = await mk();
  const sent = { A: [], B: [] };
  A.on("websocket", (ws) => ws.on("framesent", (f) => { if (String(f.payload).includes('"voice_level"')) sent.A.push(1); }));
  // Settings is opened from the title, so do not use openGame here (it presses Play and leaves the title)
  await A.addInitScript(() => { if (!localStorage.getItem("stratum-zero/prefs/v1")) localStorage.setItem("stratum-zero/prefs/v1", JSON.stringify({ photoAck: true, tutorialDone: true, hints: false })); });
  await A.goto(S.base); await waitFor(A, "g && g.shell && g.mode==='hub'", 30000, "title");
  await A.click("#menu-settings"); await sleep(300);
  await A.click(".set-tabs .tab:has-text('Audio')"); await sleep(200);
  check("voice chat is off by default", (await A.locator("#s-voice").count()) === 1 && !(await A.evaluate(() => JSON.parse(localStorage.getItem("stratum-zero/prefs/v1")).voiceChat)));
  await A.click("#s-voice");
  check("Settings toggle turns voice chat on", await A.evaluate(() => JSON.parse(localStorage.getItem("stratum-zero/prefs/v1")).voiceChat === true));
  await A.reload(); await openGame(A, S.base);
  await A.click("text=Create Room");
  await waitFor(A, "g.roomCode && g.lobbyPlayers.length===1", 15000, "room created");
  const code = await G(A, "g.roomCode");
  await B.addInitScript(() => localStorage.setItem("stratum-zero/prefs/v1", JSON.stringify({ photoAck: true, tutorialDone: true, hints: false, voiceChat: true })));
  await openGame(B, S.base);
  await B.fill("#code-in", code);
  await B.click("text=Join Room");
  await waitFor(B, "g.roomCode && g.lobbyPlayers.length===2", 15000, "B joined");
  await waitFor(A, "g.lobbyPlayers.length===2", 15000, "A sees B");
  // Voice must connect in the lobby too: nothing there runs the per-frame update, and only one side of a pair ever offers.
  for (const pg of [A, B]) await waitFor(pg, "g.voice.connectedPeers().length===1", 25000, "voice in the lobby").catch(() => {});
  check("voice connects in the lobby, before the run", (await G(A, "g.voice.connectedPeers().length")) === 1 && (await G(B, "g.voice.connectedPeers().length")) === 1);
  await A.waitForSelector("#start-btn:not([disabled])", { timeout: 20000 });
  await A.evaluate(() => document.querySelector("#start-btn")?.click());
  await Promise.all([waitFor(A, "g.mode==='run' && !!g.snap", 30000, "A run"), waitFor(B, "g.mode==='run' && !!g.snap", 30000, "B run")]);
  await sleep(600);
  await waitFor(A, "g.voice.active", 15000, "A voice on"); await waitFor(B, "g.voice.active", 15000, "B voice on");
  check("voice starts by itself in a room when the setting is on", (await G(A, "g.voice.active")) && (await G(B, "g.voice.active")));
  await waitFor(A, "g.voice.connectedPeers().length===1", 25000, "A hears B");
  await waitFor(B, "g.voice.connectedPeers().length===1", 25000, "B hears A");
  check("WebRTC mesh connected both ways through the relay", (await G(A, "g.voice.connectedPeers().length")) === 1 && (await G(B, "g.voice.connectedPeers().length")) === 1);
  let peak = 0; for (let i = 0; i < 30; i++) { peak = Math.max(peak, await G(A, "g.voice.level")); await sleep(100); }
  check("local mic level is read (fake tone)", peak > 0.05, String(peak));
  check("voice_level reports reached the socket", sent.A.length > 0, String(sent.A.length));
  // Sound actually arriving at B, and how it falls off with distance: tap B's pre- and post-panner nodes and move A with the test hook.
  await S.T("enemies", { room: code, clear: 1 });
  const aId = await G(A, "g.selfId"), bId = await G(B, "g.selfId");
  await S.T("lucidity", { room: code, player: bId, value: 100, pin: 1 });
  await B.evaluate(() => {
    const g = window.__game, v = g.voice, p = [...v.peers.values()][0];
    const an = g.audio.ctx.createAnalyser(); an.fftSize = 2048; p.gain.connect(an);
    const pre = g.audio.ctx.createAnalyser(); pre.fftSize = 2048; p.filter.connect(pre);
    window.__tap = an; window.__pre = pre;
  });
  const sample = async () => {
    let peak = 0;
    const ratios = [];
    const t0 = Date.now();
    while (Date.now() - t0 < 3000) {
      const [pre, post] = await B.evaluate(() => {
        const rms = (an) => { const buf = new Float32Array(an.fftSize); an.getFloatTimeDomainData(buf); return Math.sqrt(buf.reduce((s, x) => s + x * x, 0) / buf.length); };
        return [rms(window.__pre), rms(window.__tap)];
      });
      peak = Math.max(peak, post);
      if (pre > 0.01) ratios.push(post / pre);
      await sleep(50);
    }
    ratios.sort((a, b) => a - b);
    return { peak, gain: ratios.length ? ratios[Math.floor(ratios.length / 2)] : peak };
  };
  const bob = (await S.T("state", { room: code })).players.find((p) => p.id === bId);
  const at = async (d) => {
    const tx = bob.x + d;
    await S.T("teleport", { room: code, player: aId, x: tx, z: bob.z, yaw: 0 });
    await waitFor(B, `(() => { const p = [...g.voice.peers.values()][0]; return p?.panner && Math.abs(p.panner.positionX.value - ${tx}) < 0.5; })()`, 5000, `panner at ${d}m`);
    await sleep(300);
    return sample();
  };
  const near = await at(1), mid = await at(10), far = await at(22);
  console.log(`    loudness at B: 1 m ${near.peak.toFixed(4)} (x${near.gain.toFixed(3)}), 10 m ${mid.peak.toFixed(4)} (x${mid.gain.toFixed(3)}), 22 m ${far.peak.toFixed(4)} (x${far.gain.toFixed(3)})`);
  check("A's sound arrives at B", near.peak > 0.01, near.peak.toFixed(4));
  check("voice gets quieter with distance", mid.gain < near.gain * 0.6 && far.gain < mid.gain, `x${near.gain.toFixed(3)} > x${mid.gain.toFixed(3)} > x${far.gain.toFixed(3)}`);
  await at(1);
  await B.evaluate(() => document.querySelector("#voice-panel button").click());
  await sleep(300);
  const hushed = (await sample()).peak;
  check("muting the speaker leaves silence at B", hushed < near.peak * 0.02, hushed.toFixed(5));
  await B.evaluate(() => document.querySelector("#voice-panel button").click());
  check("per-player mute buttons exist", (await A.locator("#voice-panel button").count()) === 1);
  const gainOf = () => A.evaluate(() => { const g = window.__game; const id = g.lobbyPlayers.find((p) => p.id !== g.selfId).id; return [...g.voice.peers.values()].find((p) => p.id === id).gain.gain.value; });
  // press() goes through hit-testing first (the button must be the top element), then clicks: Playwright's actionability wait is flaky over the live WebGL canvas
  const pressMute = () => A.evaluate(() => { const b = document.querySelector("#voice-panel button"), r = b.getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); if (top !== b) throw new Error("mute button is covered by " + top?.tagName); b.click(); });
  check("speaker audible by default", (await gainOf()) === 1);
  await pressMute();
  check("muting one player silences only them", (await gainOf()) === 0 && (await A.locator("#voice-panel button").innerText()).toLowerCase().includes("muted"));
  await pressMute();
  check("unmute restores", (await gainOf()) === 1);
  // Off and on again mid-run (what the Settings toggle does): the mic is released, then the link is rebuilt.
  const setVoice = (on) => B.evaluate((v) => window.__game.setVoiceChat(v), on);
  await setVoice(false); await sleep(800);
  check("turning it off stops voice and hides the panel", !(await G(B, "g.voice.active")) && (await B.locator("#voice-panel").count()) === 0 && (await G(A, "g.voice.connectedPeers().length")) === 0);
  await setVoice(true);
  await waitFor(A, "g.voice.connectedPeers().length===1", 25000, "A reconnects");
  await waitFor(B, "g.voice.connectedPeers().length===1", 25000, "B reconnects");
  check("turning it back on reconnects both ways", (await G(A, "g.voice.connectedPeers().length")) === 1 && (await G(B, "g.voice.connectedPeers().length")) === 1);
  check("no console errors", A.errs.length === 0 && B.errs.length === 0, [...A.errs, ...B.errs].join(" | ").slice(0, 300));
  await ctxA.close(); await ctxB.close();
} catch (e) { check("voice scenario crashed", false, e.stack || String(e)); }
finally { await browser.close().catch(() => {}); await S.stop(); }
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
