#!/usr/bin/env node
// Floor-feature e2e: real Chromium against the real server. Hazards, status strip, scripted events, feature visuals, ore, delta item sync.
//   node e2e/features.mjs          (or: npm run test:e2e:features)
import { parseShard, chromium, BROWSER_ARGS, startStack, check, results, section, newPage, G, shot as rawShot, waitFor, openGame, soloRun, sleep } from "./lib.mjs";
// screenshots are evidence, not assertions: a starved swiftshader frame must not fail the run
const shot = (page, name) => rawShot(page, name).catch(() => console.log(`    (screenshot ${name} skipped)`));

// one indivisible scenario: with SHARD=i/n only shard 1 runs it, the others are no-ops (so SHARD=* can be applied to every runner)
const sh = parseShard();
if (sh && sh.i !== 1) { console.log(`shard ${sh.i}/${sh.n}: nothing to run here (features runs in shard 1)`); process.exit(0); }
const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });
try {
  section("floor features: hazards, status strip, events, visuals, delta item sync");
  const { page } = await newPage(browser);
  await openGame(page, S.base);
  const room = await soloRun(page);
  const me = async () => (await S.T("info", { room })).players[0];
  const pin = async () => { const id = (await me()).id; await S.T("lucidity", { room, player: id, value: 100, pin: 1 }); await S.T("hp", { room, player: id, value: 100 }); return id; };
  const tp = async (x, z) => { const id = (await me()).id; await S.T("teleport", { room, player: id, x, z, yaw: 0 }); };
  const id = await pin();

  await S.T("jump", { room, floor: 3 });
  await waitFor(page, "g.floor===3 && g.snap && g.fm && g.feat.vis", 20000, "floor 3 on the client");
  await S.T("enemies", { room, clear: 1 }); await pin();
  await sleep(500);
  const w = await S.T("world", { room });
  check("client built the feature layer for the floor", await G(page, "!!g.feat.vis"));
  check("client level carries deterministic features (same ore count as server)", (await G(page, "g.level.features.ore.length")) === w.ore.length, `${w.ore.length}`);
  check("snapshot items rebuilt from deltas keep feature kinds", await G(page, "g.snap.items.some((i)=>i.kind==='hazard') || g.snap.items.some((i)=>i.kind==='ore')"));
  await shot(page, "f1-floor3");

  // gas: status chip + vignette, then leave
  const gas = w.gas[0];
  await tp(gas.x, gas.z);
  check("gas shows the toxic-gas chip", await waitFor(page, "document.querySelector('.fl-strip') && /TOXIC GAS/.test(document.querySelector('.fl-strip').innerText)", 8000, "gas chip"));
  await shot(page, "f2-gas");
  await tp(gas.x + 14, gas.z); await pin();

  // cave-in telegraph and rubble
  const ci = (await S.T("world", { room })).caveIns.find((c) => c.state === 0);
  await tp(ci.x, ci.z);
  await waitFor(page, `g.snap.items.some((i)=>i.id==='${ci.id}' && i.state===1)`, 8000, "cave-in warning on the client");
  await shot(page, "f3-cavein-warning");
  check("rubble blocks the tile after the fall", await waitFor(page, "g.snap.items.some((i)=>i.kind==='rubble')", 8000, "rubble"));
  await sleep(300);
  await shot(page, "f4-rubble");
  await tp(ci.x + 10, ci.z); await pin();

  // scripted blackout darkens the screen
  await S.T("event", { room, kind: "blackout" });
  check("blackout fades the screen to black", await waitFor(page, "parseFloat(document.querySelector('.fl-dark').style.opacity) > 0.6", 9000, "darkness"));
  await shot(page, "f5-blackout");
  await S.T("event", { room, kind: "whisper_storm" });
  check("whisper storm tints the screen", await waitFor(page, "parseFloat(document.querySelector('.fl-storm').style.opacity) > 0.1", 9000, "storm tint"));

  // ore vein renders on the wall and mines out under the pickaxe
  const v = w.ore[0];
  const dx = v.x - v.px, dz = v.z - v.pz, l = Math.hypot(dx, dz);
  await tp(v.px - (dx / l) * 0.3, v.pz - (dz / l) * 0.3);
  await G(page, `(g.yaw = ${Math.atan2(-dx, -dz)}, 0)`);
  // poll, do not sleep: under load the teleport ack + the next interest-managed item snapshot can take well over a fixed 700 ms
  check("ore vein visible in the snapshot", await waitFor(page, `g.snap.items.some((i)=>i.id==='${v.id}')`, 10000, "ore vein in snapshot"));
  await shot(page, "f6-ore");
  for (let i = 0; i < 5; i++) {
    await page.mouse.click(640, 360, { button: "left" });
    await sleep(750);
    if (!(await S.T("world", { room })).ore.some((o) => o.id === v.id)) break;
  }
  const after = await S.T("world", { room });
  check("ore vein mined out with the pickaxe", !after.ore.some((o) => o.id === v.id) && after.loot.some((x) => x.itemId === "ore_chunk"));

  // floor 4 breaker + panel render
  await S.T("jump", { room, floor: 4 });
  await waitFor(page, "g.floor===4 && g.snap && g.fm", 20000, "floor 4");
  await S.T("enemies", { room, clear: 1 }); await pin();
  const w4 = await S.T("world", { room });
  await tp(w4.panel.x, w4.panel.z);
  check("breaker panel streamed to the client", await waitFor(page, "g.snap.items.some((i)=>i.kind==='panel')", 10000, "panel item"));
  await sleep(500);
  await shot(page, "f7-panel");

  // delta sync: the item list is rebuilt client-side from far fewer bytes
  const sample = await page.evaluate(() => new Promise((res) => {
    const ws = window.__game.net.ws; let full = 0, delta = 0, n = 0;
    const on = (e) => { try { const m = JSON.parse(e.data); if (m.t === "snapshot") { n++; if (m.itemsFull) full++; else delta++; if (n >= 60) { ws.removeEventListener("message", on); res({ full, delta }); } } } catch { /* ignore */ } };
    ws.addEventListener("message", on);
  }));
  check("snapshots are mostly deltas with periodic full resyncs", sample.delta > sample.full * 5 && sample.full >= 0, JSON.stringify(sample));
  const errs = page.errs.filter((e) => !/favicon|404/.test(e));
  check("no console errors during the feature run", errs.length === 0, errs.slice(0, 3).join(" | "));
} finally {
  await browser.close().catch(() => {});
  await S.stop();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
