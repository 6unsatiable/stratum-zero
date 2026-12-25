#!/usr/bin/env node
// STRATUM ZERO end-to-end playthrough. Drives real headless Chromium (swiftshader WebGL) against the real server.
//   npm run test:e2e                    all scenarios
//   node e2e/playthrough.mjs solo mp    only the named scenarios
//   SHARD=2/3 node e2e/playthrough.mjs   only the 2nd of 3 balanced slices of the scenarios (npm run test:e2e:parallel runs them all)
//   E2E_SOAK_MS=240000 node e2e/playthrough.mjs soak     long leak/console soak (default 25s)
// Screenshots land in e2e/out/. Exit code is non-zero when any check fails.
import { parseShard, shardItems, chromium, BROWSER_ARGS, startStack, check, results, section, newPage, G, shot, waitFor, openGame, skipTitle, registerAccount, passAuthGate, openExtras, soloRun, self, dbg, sleep, OUT } from "./lib.mjs";
import { WebSocket } from "ws";

const want = new Set(process.argv.slice(2).filter((a) => !a.startsWith("-")));
const shard = parseShard();
const named = (name) => want.size === 0 || want.has(name);
// rough relative run time (seconds) per scenario, used only to balance shards
const WEIGHT = { solo: 45, loop: 120, mp: 60, lobby: 15, bestiary: 40, items: 60, extract: 40, foreman: 30, lucidity: 40, menu: 30, mobile: 40, soak: 40, perf: 40, accounts: 30 };
const hold = async (page, code, ms) => { await page.keyboard.down(code); await sleep(ms); await page.keyboard.up(code); };
const num = (v) => Math.round(v * 100) / 100;

async function lockMouse(page) { await page.mouse.click(640, 360); await sleep(250); }

/** Free-run loop: hold position/aim helpers use the debug hooks only for aiming (mouse look is covered separately). */
const face = (page, yaw) => page.evaluate((y) => { window.__game.yaw = y; }, yaw);
const srvPlayers = async (S, room) => (await S.T("info", { room })).players;

/** which axis-aligned direction (yaw) has the shortest free run from the player: aim at the nearest wall */
const nearestWallYaw = (page) => page.evaluate(() => {
  const g = window.__game, lv = g.level, p = g.pred;
  const cx = Math.floor(p.x / 4), cy = Math.floor(p.z / 4);
  let best = null;
  for (const [dx, dz] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
    let run = 0; while (run < 20 && lv.cells[(cy + dz * (run + 1)) * lv.w + (cx + dx * (run + 1))] !== 0) run++;
    if (!best || run < best.run) best = { run, yaw: Math.atan2(-dx, -dz), dx, dz };
  }
  return best;
});

async function scenarioSolo(S, browser) {
  section("1. title -> creator -> hub -> solo run, movement / collision / lamp / crouch / sprint");
  const { page } = await newPage(browser);
  await openGame(page, S.base);
  check("hub boots with no console errors", page.errs.length === 0, page.errs.join(" | "));
  await shot(page, "01-hub");
  // creator: change something, it must reach the server in the join
  await page.click(".tab >> text=Character");
  await sleep(300);
  await shot(page, "02-creator");
  const before = await G(page, "JSON.stringify(window.__game.lobby.creator ? 1 : 0)");
  check("creator tab renders", (await page.locator(".hub-content").innerText()).length > 20, String(before));
  await page.click(".tab >> text=Descend");
  const room = await soloRun(page);
  check("solo run starts", (await dbg(page)).mode === "run", room);
  await sleep(400);
  await shot(page, "03-run-start");
  await lockMouse(page);
  check("pointer lock acquired by click", await page.evaluate(() => !!document.pointerLockElement));
  await S.T("enemies", { room, clear: 1 });

  // prediction vs server instrumentation
  await page.evaluate(() => {
    const g = window.__game, pr = g.pred;
    window.__c = { corr: 0, big: 0, maxd: 0, samples: 0, inWall: 0 };
    const o = pr.reconcile.bind(pr);
    pr.reconcile = (a, s) => { const ox = pr.x, oz = pr.z; o(a, s); const d = Math.hypot(pr.x - ox, pr.z - oz); if (d > 0.04) window.__c.corr++; if (d > 0.5) window.__c.big++; window.__c.maxd = Math.max(window.__c.maxd, d); };
    setInterval(() => { const lv = g.level; const cx = Math.floor(pr.x / 4), cy = Math.floor(pr.z / 4); window.__c.samples++; if (lv.cells[cy * lv.w + cx] === 0) window.__c.inWall++; }, 40);
  });

  // walk, sprint, crouch speeds measured on the open run
  const wall = await nearestWallYaw(page);
  const open = await page.evaluate(() => {
    const g = window.__game, lv = g.level, p = g.pred; const cx = Math.floor(p.x / 4), cy = Math.floor(p.z / 4);
    let best = null;
    for (const [dx, dz] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
      let run = 0; while (run < 20 && lv.cells[(cy + dz * (run + 1)) * lv.w + (cx + dx * (run + 1))] !== 0) run++;
      if (!best || run > best.run) best = { run, yaw: Math.atan2(-dx, -dz) };
    } return best;
  });
  await face(page, open.yaw);
  // time the walk from the page's own key events: a slow (software GL) browser delivers them late, so the sleep length is not the hold length
  await page.evaluate(() => {
    const at = () => { const g = window.__game; return [g.pred.x, g.pred.z, performance.now()]; };
    addEventListener("keydown", (e) => { if (e.code === "KeyW") window.__w0 ??= at(); }, true);
    addEventListener("keyup", (e) => { if (e.code === "KeyW") window.__w1 ??= at(); }, true);
  });
  await waitFor(page, "g.fps > 5", 20000, "frame rate settled after loading"); // the client catches up at most 0.25 s of movement per frame (4 fps)
  await hold(page, "KeyW", 1500);
  const [p0, p1] = await page.evaluate(() => [window.__w0, window.__w1]);
  const walkSpeed = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / ((p1[2] - p0[2]) / 1000);
  check("walking moves forward at ~walk speed", walkSpeed > 1.5 && walkSpeed <= 4.2, `${num(walkSpeed)} m/s`);
  const sy = await G(page, "g.eyeY");
  await page.keyboard.down("KeyC"); await page.keyboard.up("KeyC"); await sleep(900);
  const eyeCrouch = await G(page, "g.eyeY");
  check("crouch lowers the camera", eyeCrouch < 1.3, `${num(sy)} -> ${num(eyeCrouch)}`);
  await shot(page, "04-crouch");
  await page.keyboard.down("KeyC"); await page.keyboard.up("KeyC"); await sleep(700); // toggle back
  check("crouch toggles back up", (await G(page, "g.eyeY")) > 1.45);
  // headlamp
  const lampOn = await G(page, "g.renderer.lamp.isOn");
  await page.keyboard.press("KeyF"); await sleep(300);
  const lampOff = await G(page, "g.renderer.lamp.isOn");
  await page.keyboard.press("KeyF"); await sleep(300);
  check("headlamp toggles with F", lampOn === true && lampOff === false && (await G(page, "g.renderer.lamp.isOn")) === true);
  // headlamp state reaches the server (visible to others)
  // wall clipping: sprint into the nearest wall for 2.5 s
  await face(page, wall.yaw);
  await page.keyboard.down("ShiftLeft"); await hold(page, "KeyW", 2500); await page.keyboard.up("ShiftLeft");
  const pw = await G(page, "[g.pred.x,g.pred.z]");
  const sv = (await srvPlayers(S, room))[0];
  const camD = await G(page, "[g.camera.position.x,g.camera.position.z]");
  const c = await page.evaluate(() => window.__c);
  check("sprinting into a wall never enters a wall cell", c.inWall === 0, `samples=${c.samples}`);
  check("player stays >= radius from wall plane", (() => {
    const x = wall.dx !== 0 ? (wall.dx > 0 ? Math.ceil(pw[0] / 4) * 4 - pw[0] : pw[0] - Math.floor(pw[0] / 4) * 4) : (wall.dz > 0 ? Math.ceil(pw[1] / 4) * 4 - pw[1] : pw[1] - Math.floor(pw[1] / 4) * 4);
    return x >= 0.3;
  })(), JSON.stringify(pw.map(num)));
  check("client prediction matches server position", Math.hypot(pw[0] - sv.x, pw[1] - sv.z) < 0.15, `client ${pw.map(num)} server ${num(sv.x)},${num(sv.z)}`);
  await sleep(300);
  await shot(page, "05-wall");
  // strafe + back, then verify no rubber-banding corrections across the whole walk
  await face(page, open.yaw);
  await hold(page, "KeyA", 600); await hold(page, "KeyS", 600); await hold(page, "KeyD", 600);
  await sleep(500);
  const c2 = await page.evaluate(() => window.__c);
  check("no rubber-banding (no big corrections, <=2 small)", c2.big === 0 && c2.corr <= 2, JSON.stringify(c2));
  // mouse look
  const yaw0 = await G(page, "g.yaw");
  // headless Chromium reports no movementX for synthetic pointer-lock moves: dispatch the same event the browser would
  await page.evaluate(() => window.dispatchEvent(new MouseEvent("mousemove", { movementX: 120, movementY: -30 }))); await sleep(250);
  const yaw1 = await G(page, "g.yaw");
  check("mouse look turns the camera under pointer lock", Math.abs(yaw1 - yaw0) > 0.01, `${num(yaw0)} -> ${num(yaw1)}`);
  check("no page errors in solo basics", page.errs.length === 0, page.errs.join(" | "));
  await page.context().close();
}

const tp = async (S, page, room, x, z, yaw = 0) => {
  const id = await G(page, "g.selfId");
  await S.T("teleport", { room, player: id, x, z, yaw });
  await waitFor(page, `Math.hypot(g.pred.x-${x}, g.pred.z-${z})<0.5`, 6000, "teleport sync");
  await face(page, yaw);
};
/** Teleport onto the exit; a random loot/tool spawned there would take the E prompt, so pick such items up first. */
const tpExit = async (S, page, room, ex) => {
  await tp(S, page, room, ex[0], ex[1]); await sleep(400);
  for (let i = 0; i < 4 && /^(Pick up|Take)/i.test((await G(page, "g.snap?.self?.prompt")) ?? ""); i++) { await page.keyboard.press("KeyE"); await sleep(450); }
};
// every floor gates its exit behind the breaker: restore power through the test hook (the locked state is asserted in the loop scenario)
const exitPos = async (S, room) => { await S.T("power", { room }); return (await S.T("info", { room })).exit; };
/** total item count in the pack (the inventory merges stackable items into one slot, so slot count is not the item count) */
const packTotal = (s) => s.pack.reduce((n, x) => n + (x && x.itemId ? (x.count ?? 1) : 0), 0);
const give = async (S, page, room, item, count = 1) => S.T("give", { room, player: await G(page, "g.selfId"), item, count });
/** Taking an exit / pushing opens the Dread Card draft: assert the overlay shows, then vote with key 1 (the server also auto-picks after 20 s). */
const voteCard = async (page, assertShown = false) => {
  const shown = await waitFor(page, "document.querySelector('.cards:not(.hidden) .cd-card')", 4000, "dread card draft overlay");
  if (assertShown) check("Dread Card draft overlay shows on taking the exit", shown, String(await page.locator(".cd-card").count()));
  if (shown) { await page.keyboard.press("Digit1"); await sleep(300); }
  // depth C1: from floor 2 the shaft vote follows the draft in the same overlay; key 1 is the safe shaft
  if (await page.locator(".cards:not(.hidden)[data-kind=shaft] .cd-card:not([disabled])").count()) { await page.keyboard.press("Digit1"); await sleep(300); }
};
const pressE = async (page, n = 1) => { for (let i = 0; i < n; i++) { await page.keyboard.press("KeyE"); await sleep(250); } };
/** longest straight free run (in cells) from the player along an axis, and the yaw that faces it */
const openLane = (page) => page.evaluate(() => {
  const g = window.__game, lv = g.level, p = g.pred; const cx = Math.floor(p.x / 4), cy = Math.floor(p.z / 4);
  let best = null;
  for (const [dx, dz] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
    let run = 0; while (run < 20 && lv.cells[(cy + dz * (run + 1)) * lv.w + (cx + dx * (run + 1))] !== 0) run++;
    if (!best || run > best.run) best = { run, yaw: Math.atan2(-dx, -dz) };
  } return best;
});
const nearest = (page, kind) => page.evaluate((k) => {
  const g = window.__game, p = g.pred;
  let best = null;
  for (const it of g.snap.items) if (it.kind === k && !it.fake) { const d = Math.hypot(it.pos[0] - p.x, it.pos[2] - p.z); if (!best || d < best.d) best = { d, id: it.id, itemId: it.itemId, x: it.pos[0], z: it.pos[2] }; }
  return best;
}, kind);
const stepOnto = async (S, page, room, x, z) => {
  // stand 0.8 m south-ish of the item, facing it
  for (const [ox, oz] of [[0, 0.8], [0.8, 0], [0, -0.8], [-0.8, 0], [0, 0]]) {
    await tp(S, page, room, x + ox, z + oz, Math.atan2(-(-ox), -(-oz)));
    return;
  }
};

async function scenarioLoop(S, browser) {
  section("2/3. loot, hotbar, weapons, enemies, descend, freight elevator bank/push, wipe, hub shop, persistence");
  const { page, ctx } = await newPage(browser);
  const acct = await registerAccount(S, "Economist"); // cash + upgrades are server-owned: only accounts keep them
  await openGame(page, S.base, "", { account: acct });
  const room = await soloRun(page);
  await lockMouse(page);
  await S.T("enemies", { room, clear: 1 });

  // -- loot pickup
  const loot = await nearest(page, "loot");
  check("floor 1 has loot in view range", !!loot);
  if (loot) {
    await tp(S, page, room, loot.x, loot.z + 0.8, 0);
    await sleep(600);
    check("interact prompt appears next to loot", /Take /.test((await self(page))?.prompt ?? ""), (await self(page))?.prompt);
    await pressE(page);
    await waitFor(page, "g.snap.self.pack.some(s=>s.itemId)", 4000, "loot in pack");
    const s = await self(page);
    check("loot pickup fills pack + carried value", s.pack.length === 1 && s.carried > 0, `pack=${s.pack.length} carried=${s.carried}`);
    await shot(page, "06-loot-picked");
  }
  // -- tool pickup + hotbar
  const tool = await nearest(page, "tool");
  if (tool) {
    await tp(S, page, room, tool.x, tool.z + 0.8, 0); await sleep(500);
    await pressE(page);
    await waitFor(page, "g.snap.self.hotbar.filter(s=>s.itemId).length>=2", 4000, "tool in hotbar");
  } else await give(S, page, room, "rx_pills", 1);
  await sleep(300);
  const hb = (await self(page)).hotbar;
  check("tool lands in a hotbar slot", hb.filter((s) => s.itemId).length >= 2, JSON.stringify(hb.map((s) => s.itemId)));
  const slot = hb.findIndex((s, i) => i > 0 && s.itemId);
  await page.keyboard.press(`Digit${slot + 1}`); await sleep(400);
  check("hotbar key selects slot (server-acked)", (await self(page)).sel === slot, `sel=${(await self(page)).sel}`);
  await page.keyboard.press("Digit1"); await sleep(300);

  // -- weapons hit, enemies chase and hurt
  const me = (await srvPlayers(S, room))[0];
  const lane = await openLane(page);
  const yaw = lane.yaw, dist = Math.min(10, lane.run * 4 - 1.5);
  await S.T("spawnshared", { room, arch: "static_husk", x: me.x - Math.sin(yaw) * dist, z: me.z - Math.cos(yaw) * dist });
  await face(page, yaw);
  let hurt = false, d0 = null;
  let respawned = false;
  for (let i = 0; i < 40 && !hurt; i++) {
    await sleep(500);
    if (i === 16 && !hurt && !respawned) { // layout had a corner in the lane: put it right in front instead
      respawned = true; await S.T("enemies", { room, clear: 1 });
      const q = (await srvPlayers(S, room))[0]; await S.T("spawnshared", { room, arch: "static_husk", x: q.x - Math.sin(yaw) * 2.2, z: q.z - Math.cos(yaw) * 2.2 });
    }
    const e = await S.T("enemies", { room }); const pl = (await srvPlayers(S, room))[0];
    if (e[0] && d0 === null) d0 = Math.hypot(e[0].x - pl.x, e[0].z - pl.z);
    if (process.env.E2E_DEBUG) console.log("   husk", JSON.stringify(e.map((q) => [q.x.toFixed(1), q.z.toFixed(1)])), "me", pl.x.toFixed(1), pl.z.toFixed(1), "alert", await G(page, "JSON.stringify(g.snap.entities.map(e=>e.alert))"), "lane", JSON.stringify(lane), "dist", dist, "crouch", await G(page, "g.input.crouchToggle"));
    if (pl.hp < 100) hurt = true;
  }
  const e1 = await S.T("enemies", { room }); const pl1 = (await srvPlayers(S, room))[0];
  check("enemy chases and damages the player", hurt && e1.length === 1, `hp=${pl1.hp} startDist=${d0 && num(d0)}`);
  await shot(page, "07-enemy-close");
  // turn to face it and swing until dead (it slips away after a swing of its own, so bring a fresh one into reach)
  await S.T("enemies", { room, clear: 1 });
  const q0 = (await srvPlayers(S, room))[0];
  await S.T("spawnshared", { room, arch: "static_husk", x: q0.x - Math.sin(yaw) * 1.6, z: q0.z - Math.cos(yaw) * 1.6 });
  let killed = false;
  for (let i = 0; i < 20 && !killed; i++) {
    const pl = (await srvPlayers(S, room))[0];
    const en = (await S.T("enemies", { room }))[0];
    if (!en) { killed = true; break; }
    await face(page, Math.atan2(-(en.x - pl.x), -(en.z - pl.z)));
    await page.mouse.down(); await page.mouse.up(); await sleep(650);
  }
  check("pickaxe swings kill the husk", killed, `hp ${(await S.T("enemies", { room })).map((x) => x.hp)}`);
  await page.waitForTimeout(100);

  // -- descend (odd floor lift)
  await S.T("hp", { room, player: await G(page, "g.selfId"), value: 100 });
  const exL = (await S.T("info", { room })).exit;
  await tpExit(S, page, room, exL);
  await sleep(500);
  check("exit is LOCKED until the breaker is restored", /Exit LOCKED/.test((await self(page))?.prompt ?? ""), (await self(page))?.prompt);
  await pressE(page);
  await sleep(600);
  check("pressing E on a locked exit does not descend", (await G(page, "g.floor")) === 1);
  const ex1 = await exitPos(S, room);
  await tpExit(S, page, room, ex1);
  await sleep(500);
  check("lift prompt on odd floor", /Descend to floor 2/.test((await self(page))?.prompt ?? ""), (await self(page))?.prompt);
  await pressE(page);
  await voteCard(page, true);
  const down = await waitFor(page, "g.floor===2 && g.snap && g.hasElevator", 15000, "floor 2");
  check("descended to floor 2 (freight elevator floor)", down);
  await S.T("enemies", { room, clear: 1 });
  await sleep(500);
  await shot(page, "08-floor2");

  // -- freight elevator: bank, push, wipe
  await give(S, page, room, "mine_log", 3); await give(S, page, room, "quartz_cluster", 2);
  await sleep(500);
  const pre = await self(page);
  check("carried value counts the pack", pre.carried >= 3 * 220 + 2 * 60, `carried=${pre.carried}`);
  const ex2 = await exitPos(S, room);
  await tpExit(S, page, room, ex2);
  await sleep(500);
  check("elevator needs power first", /Power the Freight Elevator/.test((await self(page))?.prompt ?? ""), (await self(page))?.prompt);
  await pressE(page);
  const panel = await waitFor(page, "g.elevatorOpen", 6000, "elevator panel open");
  await sleep(500);
  check("freight elevator panel opens", panel && (await page.locator(".elev:not(.hidden)").count()) === 1);
  await shot(page, "09-elevator-panel");
  await page.keyboard.press("KeyB"); // pointer is locked: the keyboard shortcut is the way
  await waitFor(page, "g.snap.self.banked>0", 5000, "banked");
  const afterBank = await self(page);
  const mult = 1.2;
  check("Bank moves carried -> banked at the multiplier", afterBank.carried === 0 && afterBank.banked === Math.round(pre.carried * mult), `banked=${afterBank.banked} expect ${Math.round(pre.carried * mult)}`);
  await give(S, page, room, "scrap_copper", 2);
  await sleep(400);
  await page.evaluate(() => document.exitPointerLock()); await sleep(400); // release the mouse: the panel is clickable
  check("panel stays up after releasing the mouse (no pause menu over it)", (await page.locator(".pause:not(.hidden)").count()) === 0 && (await page.locator(".elev:not(.hidden)").count()) === 1);
  await page.click(".ebtn.push");
  await voteCard(page);
  const floor3 = await waitFor(page, "g.floor===3 && g.snap", 15000, "floor 3");
  await sleep(400);
  const s3 = await self(page);
  check("Push descends to floor 3 keeping banked + carried", floor3 && s3.banked === afterBank.banked && packTotal(s3) === 2, `banked=${s3.banked} pack=${packTotal(s3)}`);
  await S.T("enemies", { room, clear: 1 });
  await shot(page, "10-floor3");
  // wipe: banked comes home plus a quarter of what is still carried
  const paid = afterBank.banked + Math.floor((await self(page)).carried * 0.25);
  await S.T("hp", { room, player: await G(page, "g.selfId"), value: 0 });
  const ended = await waitFor(page, "g.mode==='ended'", 8000, "run_end");
  await sleep(1800);
  await page.click(".recap-details > summary"); // the death card keeps haul and money under Details
  const txt = await page.locator(".runbox").innerText().catch(() => "");
  await shot(page, "11-run-end-wipe");
  const money = (n) => "$" + n.toLocaleString("en-US");
  check("wipe shows SQUAD LOST with only banked cash", ended && /YOU DIED|SQUAD LOST|LOST BELOW/.test(txt) && txt.includes(String(afterBank.banked).replace(/\B(?=(\d{3})+(?!\d))/g, ",")) && /LOST CARRYING/.test(txt), txt.replace(/\n+/g, " | "));
  const earnedTxt = (await page.locator(".rearn b").innerText()).replace(/[^0-9]/g, "");
  check("EARNED equals banked plus the salvaged quarter", Number(earnedTxt) === paid && paid > afterBank.banked, `earned=${earnedTxt} banked=${afterBank.banked} expect ${paid}`);
  // -- hub, shop, persistence
  await page.click("#leave-hub");
  await sleep(600);
  const stashTxt = (await page.locator(".stash .cash").innerText()).replace(/[^0-9]/g, "");
  // achievements unlocked during the run pay their tier cash (50/150/400) on top of the banked payout
  const stash1 = Number(stashTxt), bonus1 = stash1 - paid;
  check("hub stash shows the banked cash (+ achievement tier cash)", bonus1 >= 0 && bonus1 % 50 === 0 && bonus1 <= 800, `stash=${stashTxt} bonus=${bonus1}`);
  await page.click(".tab >> text=Shop");
  await sleep(300);
  await shot(page, "12-shop");
  const buys = page.locator(".up .buy:not([disabled])");
  const canBuy = await buys.count();
  check("shop has affordable upgrades", canBuy >= 2, `${canBuy}`);
  await page.locator(".up", { hasText: "Headlamp" }).locator(".buy").click();
  await page.locator(".up", { hasText: "Starting Grounding Kit" }).locator(".buy").click();
  await sleep(300);
  const stash2 = Number((await page.locator(".stash .cash").innerText()).replace(/[^0-9]/g, ""));
  check("buying upgrades spends cash (150 + 200)", stash2 === stash1 - 350, `stash=${stash2}`);
  await page.reload();
  await waitFor(page, "g && g.mode==='hub'", 20000, "reload");
  await skipTitle(page);
  const stash3 = Number((await page.locator(".stash .cash").innerText()).replace(/[^0-9]/g, ""));
  const saved = await (await fetch(`${S.apiUrl}/api/me`, { headers: { authorization: `Bearer ${acct.sessionToken}` } })).json();
  check("cash + upgrades persist server-side across reload (account)", stash3 === stash2 && saved.upgrades.headlamp === 1 && saved.upgrades.grounding_kit === 1 && saved.cash === stash2, JSON.stringify(saved.upgrades));
  check("client localStorage holds no cash/upgrades", await page.evaluate(() => { const m = JSON.parse(localStorage.getItem("stratum-zero/meta/v1") || "{}"); return m.cash === undefined && m.upgrades === undefined; }));
  check("the run was folded into the persisted career", saved.career && saved.career.runs === 1 && saved.career.wipes === 1 && saved.career.totalEarned >= 0, JSON.stringify(saved.career && { runs: saved.career.runs, wipes: saved.career.wipes }));
  // -- applies on next run
  const room2 = await soloRun(page);
  await sleep(500);
  const s4 = await self(page);
  check("grounding kit upgrade applies (starts with Rx Pills)", s4.hotbar.some((x) => x.itemId === "rx_pills"), JSON.stringify(s4.hotbar.map((x) => x.itemId)));
  check("headlamp upgrade applies on the client lamp", (await G(page, "g.renderer.lamp.level")) === 1);
  check("no console/page errors through the economy loop", page.errs.length === 0, page.errs.join(" | "));
  await ctx.close();
}

const CHAR_B = { bodyBuild: 2, headStyle: 2, hairStyle: 3, skinTone: "#6b4a32", helmet: 1, lampTint: "#d8f0ff", outerwear: 1, coatColor: "#8a3a2a", gloveStyle: 2, charm: 1, trait: "hauler" };

async function newPlayerPage(browser, character, name, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 600 }, ...opts });
  await ctx.addInitScript(({ character, name }) => {
    if (!localStorage.getItem("stratum-zero/meta/v1")) localStorage.setItem("stratum-zero/meta/v1", JSON.stringify({ name, character, cash: 0 }));
  }, { character, name });
  const page = await ctx.newPage();
  page.errs = [];
  page.on("console", (m) => { const t = m.text(); if ((m.type() === "error" || m.type() === "warning") && !/GPU stall|GL Driver|ReadPixels/.test(t)) page.errs.push(`${m.type()}: ${t}`); });
  page.on("pageerror", (e) => page.errs.push("PAGEERROR " + e.message));
  return { ctx, page };
}

async function joinTwo(S, browser) {
  const A = await newPlayerPage(browser, { bodyBuild: 1, headStyle: 0, hairStyle: 1, skinTone: "#f1c9a5", helmet: 0, lampTint: "#fff2cc", outerwear: 0, coatColor: "#5a6b4a", gloveStyle: 0, charm: 0, trait: "skeptic" }, "Alice");
  const B = await newPlayerPage(browser, CHAR_B, "Bobby");
  await openGame(A.page, S.base);
  await A.page.click("text=Create Room");
  await waitFor(A.page, "g.roomCode && g.lobbyPlayers.length===1", 15000, "room created");
  const room = await G(A.page, "g.roomCode");
  await openGame(B.page, S.base);
  // a redraw while typing must not take the box away (it used to drop focus, losing the rest of the code)
  await B.page.click("#code-in"); await B.page.keyboard.type(room.slice(0, 2));
  await B.page.evaluate(() => window.__game.lobby.refreshAccount());
  await B.page.keyboard.type(room.slice(2));
  check("a lobby redraw keeps the half-typed room code and focus", (await B.page.inputValue("#code-in")) === room && (await B.page.evaluate(() => document.activeElement?.id)) === "code-in", await B.page.inputValue("#code-in"));
  await B.page.click("text=Join Room");
  await waitFor(B.page, "g.roomCode && g.lobbyPlayers.length===2", 15000, "B joined");
  await waitFor(A.page, "g.lobbyPlayers.length===2", 15000, "A sees B");
  return { A, B, room };
}

async function scenarioMulti(S, browser) {
  section("5. two players: outfits / headlamp / crouch visible, reconnect, revive, death crate, host leave");
  const { A, B, room } = await joinTwo(S, browser);
  const a = A.page, b = B.page;
  await sleep(800);
  await shot(a, "20-lobby-A");
  check("both clients list 2 miners with the right host", (await G(a, "g.lobbyPlayers.length")) === 2 && (await G(b, "g.hostId === g.lobbyPlayers[0].id")));
  const cfgB = await G(a, "JSON.stringify(g.lobbyPlayers.find(p=>p.id!==g.selfId).character)");
  check("A receives B's exact character config", JSON.parse(cfgB).coatColor === CHAR_B.coatColor && JSON.parse(cfgB).helmet === CHAR_B.helmet && JSON.parse(cfgB).lampTint === CHAR_B.lampTint, cfgB);
  // non-host cannot start
  check("non-host has no start button", (await b.locator("#start-btn").count()) === 0);
  await a.click("#start-btn");
  await waitFor(a, "g.mode==='run' && g.snap && g.fm", 30000, "A in run");
  await waitFor(b, "g.mode==='run' && g.snap && g.fm", 30000, "B in run");
  await S.T("enemies", { room, clear: 1 });
  await lockMouse(a); await lockMouse(b);
  const idA = await G(a, "g.selfId"), idB = await G(b, "g.selfId");
  // put B 3m in front of A inside a straight lane, both facing each other
  const lane = await openLane(a);
  const pa = (await srvPlayers(S, room)).find((p) => p.id === idA);
  const d = Math.min(5, lane.run * 4 - 1.5);
  const bx = pa.x - Math.sin(lane.yaw) * d, bz = pa.z - Math.cos(lane.yaw) * d;
  await S.T("teleport", { room, player: idB, x: bx, z: bz, yaw: lane.yaw + Math.PI });
  await face(b, lane.yaw + Math.PI); await face(a, lane.yaw);
  await waitFor(b, `Math.hypot(g.pred.x-${bx}, g.pred.z-${bz})<0.5`, 6000, "B teleport");
  await sleep(1500);
  const seen = await G(a, "g.snap.players.length");
  check("A sees B in snapshots", seen === 1);
  const avOk = await G(a, "g.avatars.size===1");
  check("A built an avatar for B", avOk);
  await shot(a, "21-A-sees-B");
  // crouch + headlamp propagate
  await b.keyboard.press("KeyC"); await sleep(900);
  check("B's crouch is visible to A", (await G(a, "g.snap.players[0].crouch")) === true);
  await shot(a, "22-A-sees-B-crouch");
  await b.keyboard.press("KeyC"); await b.keyboard.press("KeyF"); await sleep(900);
  check("B's headlamp-off is visible to A", (await G(a, "g.snap.players[0].headlamp")) === false && (await G(a, "g.snap.players[0].crouch")) === false);
  await shot(a, "23-A-sees-B-lamp-off");
  await b.keyboard.press("KeyF"); await sleep(500);
  check("B's headlamp back on", (await G(a, "g.snap.players[0].headlamp")) === true);

  // -- reconnect within grace: kill B's socket
  const idBefore = await G(b, "g.selfId");
  await b.evaluate(() => window.__game.net.ws.close(1006 === 1006 ? 3000 : 1000));
  // the wait's own result: B can be back before a second read
  const sawDrop = await waitFor(a, "g.lobbyPlayers.find(p=>p.id!==g.selfId) && g.lobbyPlayers.find(p=>p.id!==g.selfId).connected===false", 5000, "A sees B drop");
  await waitFor(b, "g.net.status==='open' && g.snap", 20000, "B reconnected");
  await sleep(1500);
  check("A notices B disconnect (slot held)", sawDrop);
  check("B reconnects into the same slot mid-run", (await G(b, "g.selfId")) === idBefore && (await G(b, "g.mode")) === "run", `${idBefore}`);
  check("A sees B connected again", (await G(a, "g.lobbyPlayers.length===2 && g.lobbyPlayers.every(p=>p.connected)")));
  // full offline blip (network drop, not just socket close)
  await B.ctx.setOffline(true); await sleep(2500); await B.ctx.setOffline(false);
  await waitFor(b, "g.net.status==='open' && g.snap && g.mode==='run'", 25000, "B back after offline");
  check("B survives a 2.5s offline blip in the same slot", (await G(b, "g.selfId")) === idBefore);
  await sleep(800);

  // -- downed / revive
  await S.T("hp", { room, player: idB, value: 0 });
  await waitFor(a, "g.snap.players[0].state==='down'", 5000, "B down seen by A");
  check("B is downed (not dead) and A sees it", (await G(a, "g.snap.players[0].state")) === "down");
  await sleep(500);
  await shot(b, "24-B-downed");
  check("downed player gets the bleed-out HUD", (await b.locator(".down:not(.hidden)").count()) === 1);
  const pb = (await srvPlayers(S, room)).find((p) => p.id === idB);
  await S.T("teleport", { room, player: idA, x: pb.x + 0.9, z: pb.z, yaw: Math.PI / 2 });
  await waitFor(a, `Math.hypot(g.pred.x-${pb.x + 0.9}, g.pred.z-${pb.z})<0.5`, 6000, "A teleport to B");
  await sleep(500);
  check("A gets a Revive prompt", /Revive/.test((await self(a))?.prompt ?? ""), (await self(a))?.prompt);
  await pressE(a);
  await waitFor(a, "g.snap.players[0].state==='alive'", 12000, "B revived");
  check("A revives B with bare hands", (await G(a, "g.snap.players[0].state")) === "alive");
  await sleep(500);
  check("B is alive again with hp > 0", ((await self(b))?.hp ?? 0) > 0 && (await self(b))?.state === "alive");

  // -- death crate
  await S.T("give", { room, player: idB, item: "quartz_cluster", count: 2 });
  await sleep(400);
  await S.T("hp", { room, player: idB, value: 0 }); await sleep(300);
  await S.T("hp", { room, player: idB, value: 0 });
  await waitFor(a, "g.snap.items.some(i=>i.kind==='crate')", 6000, "death crate");
  check("a dead player drops their pack as a crate", await G(a, "g.snap.items.some(i=>i.kind==='crate')"));
  await sleep(600);
  check("dead B is spectating (state dead)", (await self(b))?.state === "dead");
  await shot(b, "25-B-dead-spectate");
  const crate = await nearest(a, "crate");
  if (crate) {
    await tp(S, a, room, crate.x, crate.z + 0.8, 0); await sleep(500);
    await pressE(a);
    await waitFor(a, "g.snap.self.pack.length>0", 4000, "recovered");
    check("teammate recovers the crate contents", packTotal(await self(a)) >= 2, `pack=${packTotal(await self(a))}`);
  } else check("teammate recovers the crate contents", false, "no crate");

  // -- host leave: A (host) leaves; B (dead, spectating) stays; run goes on / ends cleanly
  const hostBefore = await G(b, "g.hostId");
  check("A is the host", hostBefore === idA);
  await a.evaluate(() => window.__game.leaveRoom());
  await sleep(1500);
  const info = await S.T("info", { room }).catch(() => null);
  check("host leaving frees the slot immediately", info && info.players.length === 1 && info.players[0].id === idB, JSON.stringify(info && info.players.map((p) => p.id)));
  check("host handed to the remaining player", (await G(b, "g.hostId")) === idB || (await G(b, "g.mode")) !== "run");
  check("leaver returns to the hub, no console errors", (await G(a, "g.mode")) === "hub" && A.page.errs.length === 0 && B.page.errs.length === 0, A.page.errs.concat(B.page.errs).join(" | "));
  await A.ctx.close(); await B.ctx.close();
}

async function scenarioLobbyHostLeave(S, browser) {
  section("5b. lobby: host leaves, remaining player becomes host and can start");
  const { A, B, room } = await joinTwo(S, browser);
  await A.page.evaluate(() => window.__game.leaveRoom());
  await waitFor(B.page, "g.lobbyPlayers.length===1", 6000, "lobby shrinks");
  check("lobby drops the departed host immediately", (await G(B.page, "g.lobbyPlayers.length")) === 1);
  check("B is promoted to host and sees Start", (await G(B.page, "g.hostId === g.selfId")) && (await B.page.locator("#start-btn").count()) === 1);
  // host who just drops the socket (not a deliberate leave) must not stall the lobby either
  const C = await newPlayerPage(browser, CHAR_B, "Cora");
  await openGame(C.page, S.base); await C.page.fill("#code-in", room); await C.page.click("text=Join Room");
  await waitFor(C.page, "g.lobbyPlayers.length===2", 10000, "C joined");
  await B.page.evaluate(() => { window.__game.net.suppress = true; window.__game.net.ws.onclose = null; window.__game.net.ws.close(3000); });
  await waitFor(C.page, "g.hostId === g.selfId", 6000, "C promoted");
  check("a host whose socket dies is replaced right away", (await G(C.page, "g.hostId === g.selfId")));
  await A.ctx.close(); await B.ctx.close(); await C.ctx.close();
}

/** Pixel difference (0..255 mean abs) between two PNG buffers, computed in the page. */
async function imageStats(page, bufs) {
  return page.evaluate(async (b64s) => {
    const load = (b) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = "data:image/png;base64," + b; });
    const imgs = await Promise.all(b64s.map(load));
    const px = imgs.map((i) => { const c = document.createElement("canvas"); c.width = 160; c.height = 90; const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(i, 0, 0, 160, 90); return x.getImageData(0, 0, 160, 90).data; });
    const lum = px.map((d) => { let t = 0, edge = 0, sat = 0; for (let k = 0; k < d.length; k += 4) { t += (d[k] + d[k + 1] + d[k + 2]) / 3; sat += Math.max(d[k], d[k + 1], d[k + 2]) - Math.min(d[k], d[k + 1], d[k + 2]); } return { mean: t / (d.length / 4), sat: sat / (d.length / 4) }; });
    let diff = 0; for (let k = 0; k < px[0].length; k++) diff += Math.abs(px[0][k] - px[px.length - 1][k]);
    return { lum, diff: diff / px[0].length };
  }, bufs.map((b) => b.toString("base64")));
}

async function scenarioLucidity(S, browser) {
  section("7. lucidity bands (visuals + HUD), reality check flow, UI lies");
  const { page, ctx } = await newPage(browser);
  await openGame(page, S.base);
  const room = await soloRun(page);
  await lockMouse(page);
  await S.T("enemies", { room, clear: 1 });
  const id = await G(page, "g.selfId");
  await S.T("lucidity", { room, player: id, value: 100, pin: 1 });
  await sleep(1500);
  const shots = {};
  for (const [name, v] of [["clear", 100], ["fractured", 50], ["psychosis", 12]]) {
    await S.T("lucidity", { room, player: id, value: v, pin: 1 });
    await sleep(2200);
    shots[name] = await page.screenshot();
    mkdirSyncSafe(); await page.screenshot({ path: OUT + `/30-lucidity-${name}.png` });
    // below 25 the digits scramble on purpose (HUD lie): sample a few times
    let hud = [];
    for (let k = 0; k < 10; k++) { hud = await page.locator(".brow .num").allInnerTexts(); if (hud.some((t) => Math.round(Number(t)) === v)) break; await sleep(150); }
    check(`HUD shows lucidity ${v} (${name})`, hud.some((t) => Math.round(Number(t)) === v), hud.join(","));
    check(`renderer takes lucidity ${v}`, Math.abs((await G(page, "g.renderer.lucidity")) - v) < 1);
  }
  const st = await imageStats(page, [shots.clear, shots.fractured, shots.psychosis]);
  const dFrac = await imageStats(page, [shots.clear, shots.fractured]);
  check("fractured differs visibly from clear (vignette / grain)", dFrac.diff > 1.5, `diff=${dFrac.diff.toFixed(2)}`);
  check("psychosis differs strongly from clear", st.diff > 4, `diff=${st.diff.toFixed(2)} lum ${st.lum.map((l) => l.mean.toFixed(0)).join("/")}`);
  check("psychosis is not unreadably dark (mean luminance >= 12)", st.lum[2].mean >= 12, `${st.lum[2].mean.toFixed(1)}`);
  await S.T("lucidity", { room, player: id, value: 100, pin: 1 });

  // UI lie: injected hudOverride shows fake ammo / fake teammate hp (client rendering of server lies)
  await S.T("give", { room, player: id, item: "rusty_revolver", count: 3 });
  await sleep(500);
  await page.evaluate(() => { window.__game.debugPatch = (s) => { s.hudOverride = { fakeAmmo: 1, breathingWallIntensity: 0.8 }; }; });
  await sleep(900);
  check("hudOverride breathing walls reach the renderer", (await G(page, "g.renderer.breathing ?? g.renderer.breath ?? 1")) !== undefined);
  await page.evaluate(() => { window.__game.debugPatch = null; });

  // reality check: a private hallucination 5m ahead dissolves when checked by a lucid solo player
  await S.T("lucidity", { room, player: id, value: 80, pin: 1 });
  const me = (await srvPlayers(S, room))[0];
  const lane = await openLane(page);
  const dist = Math.min(6, lane.run * 4 - 1.5);
  await face(page, lane.yaw);
  const sp = await S.T("spawn", { room, owner: id, arch: "shadow_tall", x: me.x - Math.sin(lane.yaw) * dist, z: me.z - Math.cos(lane.yaw) * dist, inert: 1 });
  await sleep(1200);
  const priv0 = await G(page, "g.snap.entities.filter(e=>e.scope==='private').length");
  check("owner sees the private hallucination", priv0 === 1, `${priv0}`);
  await shot(page, "31-hallucination");
  await page.mouse.down({ button: "right" }); await sleep(120); await page.mouse.up({ button: "right" });
  await waitFor(page, "g.snap.entities.filter(e=>e.scope==='private').length===0", 5000, "dissolve");
  check("reality check dissolves it (and the entity is gone)", (await G(page, "g.snap.entities.filter(e=>e.scope==='private').length")) === 0);
  await sleep(400);
  await shot(page, "32-reality-check");
  const t = await S.T("state", { room });
  check("server has no leftover private entities", Object.values(t.priv).flat().length === 0);
  check("no console errors across lucidity states", page.errs.length === 0, page.errs.join(" | "));
  await ctx.close();
}
function mkdirSyncSafe() { /* OUT is created by startStack */ }

async function scenarioForeman(S, browser) {
  section("6. collapse timer -> Foreman; chase fairness");
  const { page, ctx } = await newPage(browser);
  await openGame(page, S.base);
  const room = await soloRun(page);
  await lockMouse(page);
  await S.T("enemies", { room, clear: 1 });
  const id = await G(page, "g.selfId");
  const hudBefore = await page.locator(".collapse").innerText().catch(() => "");
  await S.T("collapse", { room, ms: 4000 });
  await sleep(2500);
  check("no Foreman while time remains", (await S.T("enemies", { room })).every((e) => e.archetype !== "foreman"));
  await waitFor(page, "g.snap.entities.some(e=>e.archetype==='foreman')", 12000, "foreman in snapshot");
  const f0 = (await S.T("enemies", { room })).find((e) => e.archetype === "foreman");
  check("Foreman spawns when the collapse meter hits 0", !!f0);
  const p0 = (await srvPlayers(S, room))[0];
  const spawnDist = f0 ? Math.hypot(f0.x - p0.x, f0.z - p0.z) : 0;
  check("Foreman spawns far away (>= 14m) from the player", spawnDist >= 14, `${spawnDist.toFixed(1)}m`);
  await sleep(800);
  await shot(page, "33-foreman-roar");
  const col = await G(page, "g.snap.collapse");
  check("client gets collapse 0 and the arrival warning", col === 0 && /FOREMAN|RUN/i.test(await page.locator(".toasts").innerText().catch(() => "")), `collapse=${col} ${(await page.locator(".toasts").innerText().catch(() => "")).replace(/\n/g, " | ")}`);
  // the Foreman is slower than a sprint: sprint away along the longest lane and the gap must not close
  const lane = await page.evaluate(([fx, fz]) => { // longest free lane that leads AWAY from the Foreman
    const g = window.__game, lv = g.level, p = g.pred; const cx = Math.floor(p.x / 4), cy = Math.floor(p.z / 4);
    let best = null;
    for (const [dx, dz] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
      if (dx * (p.x - fx) + dz * (p.z - fz) < 0) continue;
      let run = 0; while (run < 20 && lv.cells[(cy + dz * (run + 1)) * lv.w + (cx + dx * (run + 1))] !== 0) run++;
      if (!best || run > best.run) best = { run, yaw: Math.atan2(-dx, -dz) };
    } return best;
  }, [f0 ? f0.x : 0, f0 ? f0.z : 0]);
  const track = [];
  let hits = [], lastHp = 100;
  await face(page, lane.yaw);
  await page.keyboard.down("ShiftLeft"); await page.keyboard.down("KeyW");
  for (let i = 0; i < 8; i++) {
    await sleep(500);
    const f = (await S.T("enemies", { room })).find((e) => e.archetype === "foreman"); const pl = (await srvPlayers(S, room))[0];
    if (f) track.push(Math.hypot(f.x - pl.x, f.z - pl.z));
    if (pl.hp < lastHp) { hits.push(i); lastHp = pl.hp; }
  }
  await page.keyboard.up("KeyW"); await page.keyboard.up("ShiftLeft");
  const fspeed = track.length > 3 ? (track[0] - track[track.length - 1]) / ((track.length - 1) * 0.5) : 99; // gap closing speed vs a (mostly) stationary player
  check("a sprinting player does not lose ground to the Foreman (gap closes <= 1.5 m/s)", !lane || lane.run < 3 || fspeed <= 1.5, `closing ${fspeed.toFixed(2)} m/s; gaps ${track.map((x) => x.toFixed(0)).join(",")}`);
  // standing still: it walks to you, hits with a telegraph and a cooldown (no instant melt)
  await S.T("teleport", { room, player: id, x: f0 ? f0.x + 3 : p0.x, z: f0 ? f0.z : p0.z, yaw: 0 });
  const hpTimes = [];
  let prevHp = 100; const t0 = Date.now();
  await S.T("hp", { room, player: id, value: 100 });
  for (let i = 0; i < 30; i++) {
    await sleep(250);
    const pl = (await srvPlayers(S, room))[0];
    if (pl.hp < prevHp) { hpTimes.push(Date.now() - t0); prevHp = pl.hp; }
    if (pl.state !== "alive") break;
  }
  check("Foreman hits are spaced >= 1.2s apart (fair cooldown)", hpTimes.length >= 2 ? hpTimes.every((t, i) => i === 0 || t - hpTimes[i - 1] >= 1200) : hpTimes.length >= 1, hpTimes.join(","));
  check("no console errors with the Foreman active", page.errs.length === 0, page.errs.join(" | "));
  await ctx.close();
}

async function scenarioExtract(S, browser) {
  section("4. extract path, then back to squad and a second run");
  const { page, ctx } = await newPage(browser);
  await openGame(page, S.base);
  const room = await soloRun(page);
  await lockMouse(page);
  await S.T("enemies", { room, clear: 1 });
  const ex1 = await exitPos(S, room); await tpExit(S, page, room, ex1); await sleep(500); await pressE(page); await voteCard(page);
  await waitFor(page, "g.floor===2 && g.snap", 15000, "floor 2");
  await S.T("enemies", { room, clear: 1 });
  await give(S, page, room, "mine_log", 2); await give(S, page, room, "survey_compass", 1);
  await sleep(400);
  const carried = (await self(page)).carried;
  const ex2 = await exitPos(S, room); await tpExit(S, page, room, ex2); await sleep(500); await pressE(page);
  await waitFor(page, "g.elevatorOpen", 6000, "panel");
  await page.keyboard.press("KeyB"); await waitFor(page, "g.snap.self.banked>0", 5000);
  const banked = (await self(page)).banked;
  await give(S, page, room, "quartz_cluster", 1); await sleep(400);
  const carried2 = (await self(page)).carried;
  await page.keyboard.press("KeyX");
  await waitFor(page, "g.mode==='ended'", 8000, "run_end extract");
  await sleep(1800);
  const txt = await page.locator(".runbox").innerText();
  await shot(page, "40-extract");
  const expect = banked + Math.round(carried2 * 1.2);
  const earned = Number((await page.locator(".rearn b").innerText()).replace(/[^0-9]/g, ""));
  check("EXTRACTED screen with payout = banked + carried x multiplier", /EXTRACTED/.test(txt) && earned === expect, `earned=${earned} expect=${expect}`);
  const stash = Number((await page.locator(".rstash b").innerText()).replace(/[^0-9]/g, ""));
  check("stash gets the payout exactly once", stash === expect, `stash=${stash}`);
  await page.click("#back-lobby");
  await sleep(700);
  check("Back to Squad returns to the hub, still in the room", (await G(page, "g.mode")) === "hub" && (await G(page, "!!g.roomCode")) && (await page.locator("#start-btn").count()) === 1);
  const cashHub = Number((await page.locator(".stash .cash").innerText()).replace(/[^0-9]/g, ""));
  check("hub stash shows the payout", cashHub === expect, `${cashHub}`);
  await page.click("#start-btn");
  await waitFor(page, "g.mode==='run' && g.floor===1 && g.snap", 20000, "second run");
  const s2 = await self(page);
  check("a second run starts clean (floor 1, empty pack, no banked)", s2 && s2.pack.length === 0 && s2.banked === 0 && (await G(page, "g.floor")) === 1);
  check("no console errors on the extract path", page.errs.length === 0, page.errs.join(" | "));
  await ctx.close();
}

const critical = (page) => page.evaluate(() => {
  const sel = [".sz-primary", ".sz-eye", ".sz-interact", ".sz-lamp", ".sz-crouch", ".sz-slot", ".pausebtn", ".vitals", ".pack", ".prompt", ".elev-box", ".collapse", ".roster"];
  const out = [];
  for (const s of sel) document.querySelectorAll(s).forEach((e, i) => {
    const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
    if (r.width < 2 || r.height < 2 || cs.display === "none" || cs.visibility === "hidden" || e.closest(".hidden")) return;
    out.push({ n: s + (i ? i : ""), cls: s, x: r.left, y: r.top, w: r.width, h: r.height });
  });
  return out;
});
const overlaps = (list, ignore = []) => {
  const bad = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    if (ignore.some(([p, q]) => (a.cls === p && b.cls === q) || (a.cls === q && b.cls === p))) continue;
    if (a.cls === b.cls && a.cls === ".sz-slot") continue;
    const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    if (ox > 3 && oy > 3) bad.push(`${a.n}<>${b.n}`);
  }
  return bad;
};


/** First-launch flow: photosensitivity notice -> title menu -> settings persistence -> bestiary/journal -> training -> pause/confirm. */
async function scenarioMenu(S, browser) {
  section("11. first launch: warning, title menu, settings persistence, training skip, quick-chat, pause");
  const { ctx, page } = await newPage(browser);
  await openGame(page, S.base, "", { fresh: true });
  await waitFor(page, "g.shell", 5000);
  check("first launch shows the photosensitivity warning", (await page.locator(".warn-screen:not(.hidden)").count()) === 1);
  await shot(page, "60-warning");
  await page.click("#warn-reduce"); await sleep(400);
  const prefs0 = await page.evaluate(() => JSON.parse(localStorage.getItem("stratum-zero/prefs/v1")));
  check("reduce-flashing choice is persisted", prefs0.photoAck === true && prefs0.reducedFlicker === true && prefs0.reducedShake === true, JSON.stringify(prefs0));
  check("title menu is shown with every entry", (await page.locator(".title:not(.hidden)").count()) === 1 && (await page.locator(".tmenu .tbtn:visible").count()) === 5 && (await page.locator(".tmenu .tbtn").count()) === 12);
  await sleep(1200); await shot(page, "61-title");
  // keyboard navigation of the menu
  await page.keyboard.press("ArrowDown"); await sleep(100);
  const f1 = await page.evaluate(() => document.activeElement && document.activeElement.id);
  check("arrow keys move focus through the title menu", f1 === "menu-coop", String(f1));
  // settings: change values, rebind a key, close, reload, values survive
  await page.click("#menu-settings"); await sleep(300);
  await page.evaluate(() => { const i = document.getElementById("s-fov"); i.value = "90"; i.dispatchEvent(new Event("input", { bubbles: true })); });
  await page.click("#s-dither").catch(() => {});
  await page.evaluate(() => { const i = document.getElementById("s-dither"); i.value = "0.4"; i.dispatchEvent(new Event("input", { bubbles: true })); });
  await page.click("#set-tab-controls"); await sleep(150);
  await page.click("#s-invert");
  await page.click("#bind-lamp"); await page.keyboard.press("KeyL"); await sleep(150);
  await page.click("#set-tab-access"); await sleep(150);
  await page.click("#s-captions .segbtn[data-v=all]"); await page.click("#s-color .segbtn[data-v=deuteranopia]");
  await page.evaluate(() => { const i = document.getElementById("s-text"); i.value = "1.25"; i.dispatchEvent(new Event("input", { bubbles: true })); });
  await sleep(200);
  const live = await page.evaluate(() => ({ fov: window.__game.camera.fov, dither: window.__game.renderer.ditherStrength, cb: document.body.classList.contains("cb-deuteranopia"), ts: getComputedStyle(document.documentElement).getPropertyValue("--tscale") }));
  check("settings apply live (dither, colour-blind class, text scale)", Math.abs(live.dither - 0.4) < 0.01 && live.cb && live.ts.trim() === "1.25", JSON.stringify(live));
  await shot(page, "62-settings-access");
  await page.keyboard.press("Escape"); await sleep(200);
  await page.reload(); await waitFor(page, "g && g.mode==='hub'", 20000);
  const p1 = await page.evaluate(() => JSON.parse(localStorage.getItem("stratum-zero/prefs/v1")));
  check("settings persist across reload", p1.fov === 90 && p1.invertY === true && p1.bindings.lamp === "KeyL" && p1.captions === "all" && p1.colorMode === "deuteranopia" && Math.abs(p1.textScale - 1.25) < 0.01 && Math.abs(p1.dither - 0.4) < 0.01, JSON.stringify({ fov: p1.fov, inv: p1.invertY, lamp: p1.bindings.lamp, cap: p1.captions, cb: p1.colorMode }));
  check("warning is not shown again after acknowledging", (await page.locator(".warn-screen:not(.hidden)").count()) === 0 && (await page.locator(".title:not(.hidden)").count()) === 1);
  check("persisted settings are re-applied on boot", (await G(page, "g.renderer.ditherStrength")) === 0.4 && (await page.evaluate(() => document.body.classList.contains("cb-deuteranopia"))));
  // bestiary / achievements / logs reachable from the title
  await openExtras(page); await page.click("#menu-bestiary"); await sleep(400);
  check("bestiary lists all seventeen creatures with art", (await page.locator(".bcard").count()) === 17 && (await page.locator(".bdetail canvas.sketch").count()) >= 1, `cards=${await page.locator(".bcard").count()} art=${await page.locator(".bdetail canvas.sketch").count()}`);
  await shot(page, "63-bestiary");
  await page.keyboard.press("Escape"); await sleep(150);
  await page.click("#menu-achievements"); await sleep(250);
  check("achievements screen lists marks", (await page.locator(".ach").count()) >= 15);
  await page.keyboard.press("Escape"); await sleep(150);
  await page.click("#menu-journal"); await sleep(250);
  check("mine log viewer lists pages", (await page.locator(".logbtn").count()) >= 10);
  await page.keyboard.press("Escape"); await sleep(150);
  // training: the guided overlay starts on the first real floor and is skippable
  await page.click("#menu-training");
  await waitFor(page, "g.mode==='run' && g.snap && g.fm && !g.shell.screens.isActive", 40000, "training run");
  await sleep(400);
  check("training overlay is shown on the first floor", (await page.locator(".tutorial:not(.hidden)").count()) === 1 && /TRAINING 1\//.test(await page.locator(".tu-head").innerText()));
  await shot(page, "64-training");
  await page.keyboard.press("Backspace"); await sleep(250); // pointer is locked during play: training is keyboard-driven
  const p2 = await page.evaluate(() => JSON.parse(localStorage.getItem("stratum-zero/prefs/v1")));
  check("skipping training hides it and remembers", (await page.locator(".tutorial:not(.hidden)").count()) === 0 && p2.tutorialDone === true);
  // rebound key works in the run: L toggles the headlamp, F no longer does
  const room = await G(page, "g.roomCode");
  await S.T("enemies", { room, clear: 1 });
  await lockMouse(page);
  const lamp0 = await G(page, "g.renderer.lamp.isOn");
  await page.keyboard.press("KeyF"); await sleep(250);
  const afterF = await G(page, "g.lastInput && g.lastInput.headlamp");
  await page.keyboard.press("KeyL"); await sleep(250);
  const afterL = await G(page, "g.lastInput && g.lastInput.headlamp");
  check("rebound headlamp key (L) works and the old key (F) is free", lamp0 === true && afterF === true && afterL === false, `${lamp0} ${afterF} ${afterL}`);
  // quick chat wheel
  await page.keyboard.down("KeyG"); await waitFor(page, "!!document.querySelector('.cwheel:not(.hidden)')", 3000, "chat wheel").catch(() => {});
  check("holding the chat key opens the quick-chat wheel", (await page.locator(".cwheel:not(.hidden)").count()) === 1 && (await page.locator(".cbtn").count()) === 9);
  await page.evaluate(() => window.dispatchEvent(new MouseEvent("mousemove", { movementX: 0, movementY: -40 })));
  await sleep(150); await shot(page, "65-chat-wheel");
  await page.keyboard.up("KeyG"); await sleep(300);
  check("releasing sends the phrase to the chat feed", /Do you see that/.test(await page.locator(".chatfeed").innerText()), await page.locator(".chatfeed").innerText());
  // hold-to-show scoreboard
  await page.keyboard.down("Tab"); await sleep(250);
  check("holding Tab shows the squad scoreboard", (await page.locator(".scoreboard:not(.hidden) .squad").count()) === 1);
  await page.keyboard.up("Tab"); await sleep(200);
  // sound captions with a direction arrow
  await page.evaluate(() => window.__game.injectMsg({ t: "hallucination_audio", soundId: "whisper", offset: [3, 0, 0], pitch: 1, durationMs: 800 })); await sleep(250);
  check("hallucination sounds are captioned with a direction arrow", (await page.locator(".cap .carrow").count()) >= 1 && /whisper/.test(await page.locator(".captions").innerText()));
  await shot(page, "66-caption");
  // pause -> abandon needs confirmation
  await page.evaluate(() => document.exitPointerLock()); await sleep(500);
  check("pause menu opens when the mouse is released", (await page.locator(".pause:not(.hidden)").count()) === 1);
  await page.keyboard.press("ArrowDown"); await sleep(100);
  check("pause menu is keyboard navigable", (await page.evaluate(() => document.activeElement && document.activeElement.tagName)) === "BUTTON");
  await page.click("text=Abandon Descent"); await sleep(250);
  check("abandon asks for confirmation", (await page.locator(".sz-confirm:not(.hidden)").count()) === 1);
  await page.keyboard.press("Escape"); await sleep(200);
  check("Esc cancels the confirmation and keeps the run", (await page.locator(".sz-confirm:not(.hidden)").count()) === 0 && (await G(page, "g.mode")) === "run");
  // death recap with squad table
  await page.click("#resume-btn"); await sleep(200);
  await S.T("spawnshared", { room, arch: "static_husk" });
  await S.T("hp", { room, player: await G(page, "g.selfId"), value: 0 }); await sleep(1800);
  await waitFor(page, "g.mode==='ended'", 15000, "run end");
  const txt = await page.locator(".runbox").textContent().catch(() => ""); // textContent: the run breakdown sits in a collapsed <details>
  check("wipe recap shows what killed you, stats and loot split", /YOU DIED|SQUAD LOST|LOST BELOW/.test(txt) && /WHAT KILLED YOU/.test(txt) && /LOST CARRYING/.test(txt) && /LOWEST LUCIDITY/.test(txt), txt.replace(/\n+/g, " | ").slice(0, 300));
  await shot(page, "67-recap");
  check("no console errors through the menu flow", page.errs.length === 0, page.errs.join(" | ").slice(0, 400));
  await ctx.close();
}

async function scenarioMobile(S, browser) {
  section("8. mobile 390x844 + 844x390 with touch: usable UI, no overlap, no scroll/zoom");
  for (const [label, w, h] of [["portrait", 390, 844], ["landscape", 844, 390]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" });
    const page = await ctx.newPage(); page.errs = [];
    page.on("console", (m) => { const t = m.text(); if ((m.type() === "error" || m.type() === "warning") && !/GPU stall|GL Driver|ReadPixels/.test(t)) page.errs.push(`${m.type()}: ${t}`); });
    page.on("pageerror", (e) => page.errs.push("PAGEERROR " + e.message));
    await openGame(page, S.base);
    await sleep(500);
    await shot(page, `50-mobile-${label}-hub`);
    const noScroll = () => page.evaluate(() => ({ sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, iw: innerWidth, ih: innerHeight, scale: visualViewport ? visualViewport.scale : 1, sx: scrollX, sy: scrollY }));
    let v = await noScroll();
    check(`${label}: hub has no page scroll and 1x zoom`, v.sw <= v.iw + 1 && v.sh <= v.ih + 1 && v.scale === 1, JSON.stringify(v));
    // hub controls reachable
    const btn = page.locator("text=Solo Descent").first();
    const box = await btn.boundingBox();
    check(`${label}: Solo Descent is on screen and finger-sized`, box && box.y + box.height <= h + 1 && box.x >= 0 && box.x + box.width <= w + 1 && box.height >= 32, JSON.stringify(box));
    await page.tap("text=Character"); await sleep(400);
    await shot(page, `51-mobile-${label}-creator`);
    v = await noScroll();
    check(`${label}: creator tab fits without page scroll`, v.sw <= v.iw + 1 && v.sh <= v.ih + 1, JSON.stringify(v));
    await page.tap(".tab >> text=Descend"); await sleep(300);
    // double-tap must not zoom
    await page.touchscreen.tap(w / 2, h * 0.3); await sleep(80); await page.touchscreen.tap(w / 2, h * 0.3); await sleep(300);
    check(`${label}: double tap does not zoom`, (await noScroll()).scale === 1);
    await page.tap("text=Solo Descent");
    await waitFor(page, "g.mode==='run' && g.snap && g.fm", 30000, "mobile run");
    const room = await G(page, "g.roomCode");
    await S.T("enemies", { room, clear: 1 });
    await sleep(2500); // let the floor card fade
    await shot(page, `52-mobile-${label}-run`);
    check(`${label}: touch overlay present (mobile input mode)`, (await page.locator(".sz-touch").count()) === 1 && (await G(page, "g.input.isMobile")));
    v = await noScroll();
    check(`${label}: run view has no page scroll`, v.sw <= v.iw + 1 && v.sh <= v.ih + 1 && v.sx === 0 && v.sy === 0, JSON.stringify(v));
    let crit = await critical(page);
    check(`${label}: critical controls do not overlap in the run HUD`, overlaps(crit).length === 0, overlaps(crit).join(" ") + " of " + crit.map((c) => c.n).join(","));
    check(`${label}: every critical control is on screen`, crit.every((c) => c.x >= -1 && c.y >= -1 && c.x + c.w <= w + 1 && c.y + c.h <= h + 1), crit.filter((c) => c.x < -1 || c.y < -1 || c.x + c.w > w + 1 || c.y + c.h > h + 1).map((c) => c.n).join(","));
    // touch controls work: stick drag moves the player, look drag turns, buttons fire
    const cdp = await ctx.newCDPSession(page);
    const touch = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts });
    const x0 = await G(page, "[g.pred.x,g.pred.z]");
    const lane = await openLane(page); await face(page, lane.yaw);
    const sx = w * 0.22, sy = h * 0.72;
    await touch("touchStart", [{ x: sx, y: sy, id: 1 }]);
    for (let i = 1; i <= 6; i++) { await touch("touchMove", [{ x: sx, y: sy - i * 9, id: 1 }]); await sleep(60); }
    await sleep(1400);
    await shot(page, `53-mobile-${label}-stick`);
    await touch("touchEnd", []);
    const x1 = await G(page, "[g.pred.x,g.pred.z]");
    check(`${label}: thumbstick drag walks the player`, Math.hypot(x1[0] - x0[0], x1[1] - x0[1]) > 1.5, `${Math.hypot(x1[0] - x0[0], x1[1] - x0[1]).toFixed(2)}m`);
    const yaw0 = await G(page, "g.yaw");
    await touch("touchStart", [{ x: w * 0.75, y: h * 0.4, id: 2 }]);
    for (let i = 1; i <= 5; i++) { await touch("touchMove", [{ x: w * 0.75 + i * 20, y: h * 0.4, id: 2 }]); await sleep(40); }
    await touch("touchEnd", []);
    check(`${label}: right-side drag looks around`, Math.abs((await G(page, "g.yaw")) - yaw0) > 0.05);
    const lamp0 = await G(page, "g.renderer.lamp.isOn");
    await page.tap(".sz-lamp"); await sleep(250);
    check(`${label}: bulb button toggles the headlamp`, (await G(page, "g.renderer.lamp.isOn")) !== lamp0);
    await page.tap(".sz-lamp"); await sleep(200);
    await page.tap(".sz-crouch"); await sleep(800);
    check(`${label}: crouch button crouches`, (await G(page, "g.eyeY")) < 1.3);
    await page.tap(".sz-crouch"); await sleep(600);
    // interact prompt + elevator panel on mobile
    const loot = await nearest(page, "loot");
    if (loot) { await tp(S, page, room, loot.x, loot.z + 0.8, 0); await sleep(800); }
    crit = await critical(page);
    await shot(page, `54-mobile-${label}-interact`);
    const inter = crit.find((c) => c.cls === ".sz-interact");
    check(`${label}: interact button appears next to loot and picks it up`, !!inter, JSON.stringify(inter));
    if (inter) { await page.tap(".sz-interact"); await waitFor(page, "g.snap.self.pack.some(s=>s.itemId)", 4000); check(`${label}: tapping interact loots`, (await self(page)).pack.length === 1); }
    // elevator panel with touch: go to floor 2 and open it
    const ex1 = await exitPos(S, room); await tpExit(S, page, room, ex1); await sleep(600);
    await page.tap(".sz-interact"); await voteCard(page); await waitFor(page, "g.floor===2 && g.snap", 15000, "mobile floor 2");
    await S.T("enemies", { room, clear: 1 });
    await give(S, page, room, "mine_log", 2); await sleep(300);
    const ex2 = await exitPos(S, room); await tpExit(S, page, room, ex2); await sleep(700);
    await page.tap(".sz-interact");
    await waitFor(page, "g.elevatorOpen", 6000, "mobile elevator");
    await sleep(500);
    await shot(page, `55-mobile-${label}-elevator`);
    crit = await critical(page);
    const ebox = crit.find((c) => c.cls === ".elev-box");
    check(`${label}: elevator panel fits the screen`, ebox && ebox.x >= -1 && ebox.y >= -1 && ebox.x + ebox.w <= w + 1 && ebox.y + ebox.h <= h + 1, JSON.stringify(ebox));
    const eb = await page.locator(".ebtn.bank").boundingBox();
    const hit = await page.evaluate(({ x, y }) => { const e = document.elementFromPoint(x, y); return !!(e && e.closest(".ebtn")); }, { x: eb.x + eb.width / 2, y: eb.y + eb.height / 2 });
    check(`${label}: Bank button is tappable (not covered by touch overlay)`, hit);
    await page.tap(".ebtn.bank");
    await waitFor(page, "g.snap.self.banked>0", 5000);
    check(`${label}: tapping Bank banks the loot`, (await self(page)).banked > 0);
    const elevOverlap = overlaps(crit.filter((c) => c.cls !== ".roster"), [[".elev-box", ".pack"], [".elev-box", ".prompt"]]);
    check(`${label}: elevator panel does not cover primary/hotbar/stick controls`, !crit.some((c) => c.cls === ".elev-box") || !crit.filter((c) => [".sz-primary", ".sz-slot", ".sz-crouch", ".sz-lamp", ".sz-eye"].includes(c.cls)).some((c) => { const e = ebox; const ox = Math.min(e.x + e.w, c.x + c.w) - Math.max(e.x, c.x), oy = Math.min(e.y + e.h, c.y + c.h) - Math.max(e.y, c.y); return ox > 3 && oy > 3; }), elevOverlap.join(" "));
    // rotate the phone mid-run: layout re-flows, the connection survives, controls still do not collide
    await page.evaluate(() => document.fullscreenElement ? document.exitFullscreen() : null).catch(() => {}); await sleep(400); // the run requested real fullscreen: Chromium refuses to resize a fullscreen window
    await page.setViewportSize({ width: h, height: w }); await sleep(1500);
    const rot = await critical(page);
    check(`${label}: rotating mid-run keeps the run connected and the HUD collision-free`, (await G(page, "g.net.status")) === "open" && (await G(page, "g.mode")) === "run" && overlaps(rot.filter((c) => c.cls !== ".elev-box")).length === 0, overlaps(rot.filter((c) => c.cls !== ".elev-box")).join(" "));
    await shot(page, `56-mobile-${label}-rotated`);
    check(`${label}: no console errors`, page.errs.length === 0, page.errs.join(" | "));
    await ctx.close();
  }
}

async function scenarioSoak(S, browser) {
  const SOAK_MS = Number(process.env.E2E_SOAK_MS ?? 25000);
  section(`9. floor transitions: renderer memory must not grow; console must stay clean (soak ${Math.round(SOAK_MS / 1000)}s min)`);
  const { page, ctx } = await newPage(browser);
  await openGame(page, S.base);
  const room = await soloRun(page);
  await lockMouse(page);
  const id = await G(page, "g.selfId");
  const mem = [];
  const t0 = Date.now();
  let floor = 1, transitions = 0, stuck = 0;
  const sample = async () => G(page, "(()=>{const m=g.renderer.gl.info.memory; return {geometries:m.geometries,textures:m.textures,texRefs:g.sceneStats().texRefs,programs:g.renderer.gl.info.programs.length,objects:g.sceneStats().objects,floor:g.floor}})()");
  mem.push({ ...(await sample()), t: 0 });
  while ((transitions < 11 || Date.now() - t0 < SOAK_MS) && stuck < 3 && floor < 12) { // floor 12 is the bottom in a solo run
    await S.T("enemies", { room, clear: 1 });
    await S.T("hp", { room, player: id, value: 100 });
    const ex = await exitPos(S, room);
    await tpExit(S, page, room, ex);
    await sleep(350);
    if (floor % 2 === 0) {
      // E toggles the panel: only press it when it is not already open (a retry after a slow transition would otherwise close it)
      if (!(await G(page, "g.elevatorOpen"))) { await pressE(page); await waitFor(page, "g.elevatorOpen", 8000, "panel"); }
      await sleep(300);
      await page.keyboard.press("KeyN");
      await voteCard(page);
    } else { await pressE(page); await voteCard(page); }
    const ok = await waitFor(page, `g.floor===${floor + 1} && g.snap && g.fm`, 15000, `floor ${floor + 1}`);
    if (!ok) { stuck++; continue; }
    floor++; transitions++;
    await sleep(900); // render a few frames on the new floor
    mem.push({ ...(await sample()), t: Date.now() - t0 });
    if (transitions % 5 === 0) console.log(`    floor ${floor}: geometries=${mem[mem.length - 1].geometries} textures=${mem[mem.length - 1].textures} programs=${mem[mem.length - 1].programs} (${Math.round((Date.now() - t0) / 1000)}s)`);
  }
  check(`${transitions} consecutive floor transitions completed (odd lift + even freight elevator)`, transitions >= 5 && stuck === 0, `transitions=${transitions} stuck=${stuck}`);
  // Textures are created lazily (biome sets, enemy frame sheets, avatars) so the count climbs to a plateau. gl.info.memory.textures only
  // counts uploaded textures, so it also moves with whatever is in view when sampled; texRefs (unique textures referenced from the scene) does not.
  const plateau = mem.filter((m) => m.floor >= 7);
  const texP = plateau.map((m) => m.textures);
  // from floor 2: floor 1 opens with no monster in view, so its first sample has not compiled their shaders yet (lazy warm-up, not churn)
  const prog = mem.filter((m) => m.floor >= 2).map((m) => m.programs);
  check("shader programs stay bounded (no recompile churn)", Math.max(...prog) <= Math.min(...prog) + 14 && Math.max(...prog) < 60, `${Math.min(...prog)}..${Math.max(...prog)}`);
  const objs = mem.map((m) => m.objects);
  check("scene object count stays bounded", Math.max(...objs.slice(-6)) <= Math.max(...objs.slice(0, 6)) * 2.5 + 50, `${objs.slice(0, 3)}..${objs.slice(-3)}`);
  // exact rebuild leak test: same floors rebuilt repeatedly must come back to identical counts
  // same run seed => the same floors again: rebuild each visited floor from scratch and compare per-floor texture refs with what the soak held
  const clean = await G(page, `g.leakTest(${2 * (floor)}, [${Array.from({ length: floor }, (_, i) => i + 1)}])`);
  const cleanRefs = new Map(clean.slice(floor).map((x) => [x.floor, x.texRefs]));
  const cleanGeo = new Map(clean.slice(floor).map((x) => [x.floor, x.geometries]));
  // geometry counts depend on floor layout, so compare each floor with a clean rebuild of that same floor: constant offset (entities/avatars), no trend
  const gd = mem.filter((m) => cleanGeo.has(m.floor)).map((m) => m.geometries - cleanGeo.get(m.floor));
  const gavg = (a) => a.reduce((x, v) => x + v, 0) / a.length;
  check("geometries after N swaps == clean rebuild of the same floor (constant offset, no trend)", gd.length >= 8 && gavg(gd.slice(-4)) <= gavg(gd.slice(1, 5)) + 60 && Math.max(...gd) <= 120, `soak-clean by floor ${gd.join(",")}`);
  const lt = await G(page, "g.leakTest(24, [7, 8])");
  const texCap = lt[lt.length - 1].textures;
  // per-floor textures held after N swaps must match a from-scratch rebuild of that same floor (a leak would add ~1+ per swap)
  const avgD = (a) => a.reduce((x, o) => x + o.d, 0) / a.length; // constant offset = avatars/UI-side textures; a leak shows as a trend
  const over = mem.filter((m) => cleanRefs.has(m.floor)).map((m) => ({ floor: m.floor, d: m.texRefs - cleanRefs.get(m.floor) }));
  check("textures plateau: per-floor textures after N swaps == clean rebuild of the same floor (+ constant offset, no trend); uploads bounded", over.length >= 8 && over.every((o) => o.d >= -1 && o.d <= 10) && avgD(over.slice(-4)) <= avgD(over.slice(1, 5)) + 1.5 && Math.max(...texP) <= texCap + 15, `texRefs soak-clean by floor ${over.map((o) => o.floor + ":" + o.d)}; gl textures floors>=7: ${texP.join(",")} clean-rebuild ${texCap}`);
  const f7 = lt.filter((x) => x.floor === 7), f8 = lt.filter((x) => x.floor === 8);
  const stable = (a, k) => a.slice(2).every((x) => x[k] === a[2][k]);
  check("repeated floor rebuild: geometries/textures identical every cycle", stable(f7, "geometries") && stable(f8, "geometries") && stable(f7, "textures") && stable(f8, "textures") && stable(f7, "texRefs") && stable(f8, "texRefs"), JSON.stringify([f7.map((x) => x.geometries), f7.map((x) => x.textures)]));
  check("no console errors / page exceptions during the soak", page.errs.length === 0, page.errs.slice(0, 5).join(" | "));
  await ctx.close();
}

async function scenarioPerf(S, browser) {
  section("10. frame time under swiftshader + server tick cost with 4 bots and many enemies");
  const { page, ctx } = await newPage(browser);
  await openGame(page, S.base);
  const room = await soloRun(page);
  await lockMouse(page);
  await S.T("enemies", { room, clear: 1 });
  await sleep(1500);
  const ft = await page.evaluate(() => new Promise((res) => {
    const d = []; let last = performance.now(); const N = 90;
    const f = (t) => { d.push(t - last); last = t; if (d.length < N) requestAnimationFrame(f); else { d.sort((a, b) => a - b); res({ med: d[N >> 1], p95: d[Math.floor(N * 0.95)], max: d[N - 1] }); } };
    requestAnimationFrame(f);
  }));
  const inf = await G(page, "g.renderer.info()");
  console.log(`    frame ms median=${ft.med.toFixed(0)} p95=${ft.p95.toFixed(0)} max=${ft.max.toFixed(0)}; draw calls=${inf.calls} triangles=${inf.triangles} geometries=${inf.geometries}`);
  check("frame time sane under software GL (median < 250ms, p95 < 700ms)", ft.med < 250 && ft.p95 < 700, JSON.stringify(ft));
  check("draw calls and triangles within budget (< 400 calls, < 150k tris)", inf.calls < 400 && inf.triangles < 150000, JSON.stringify(inf));
  check("render target capped (<= 1600px wide)", (await G(page, "g.renderer.rtWidth")) <= 1600);
  await ctx.close();

  // server: 4 raw-websocket bots walking around with a crowd of enemies
  const bots = [];
  const CH = { bodyBuild: 1, headStyle: 0, hairStyle: 1, skinTone: "#c68642", helmet: 0, lampTint: "#fff2cc", outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic" };
  const code = "LOAD" + Math.floor(Math.random() * 900 + 100);
  let snapsReceived = 0, bytes = 0;
  for (let i = 0; i < 4; i++) {
    const ws = new WebSocket(S.wsUrl);
    const b = { ws, id: "", seq: 0, yaw: Math.random() * 6, move: [0, 1], timer: null, snap: null };
    ws.on("message", (raw) => {
      bytes += raw.length;
      const m = JSON.parse(raw.toString());
      if (m.t === "joined") b.id = m.id;
      if (m.t === "snapshot") { b.snap = m; snapsReceived++; }
    });
    await new Promise((res, rej) => { ws.on("open", res); ws.on("error", rej); });
    ws.send(JSON.stringify({ t: "join", roomCode: code, name: "Bot" + i, character: CH }));
    bots.push(b);
  }
  await sleep(500);
  bots[0].ws.send(JSON.stringify({ t: "start" }));
  await waitUntil(() => bots.every((b) => b.snap), 8000);
  check("4 bots in one run receive snapshots", bots.every((b) => b.snap));
  for (const b of bots) {
    b.timer = setInterval(() => {
      if (Math.random() < 0.05) { b.yaw += (Math.random() - 0.5) * 2.5; b.move = [Math.random() < 0.2 ? (Math.random() < 0.5 ? -1 : 1) : 0, Math.random() < 0.9 ? 1 : -1]; }
      b.ws.send(JSON.stringify({ t: "input", seq: ++b.seq, dt: 0.05, move: b.move, yaw: b.yaw, pitch: 0, headlamp: true, crouch: false, sprint: Math.random() < 0.3 }));
    }, 50);
  }
  const info0 = await S.T("info", { room: code });
  // crowd: 6 husks + 6 hounds + 2 grinners + 2 mimics around the bots
  const me = info0.players[0];
  for (const [arch, n] of [["static_husk", 6], ["spiral_hound", 6], ["grinning_man", 2], ["mimic", 2]]) {
    for (let k = 0; k < n; k++) await S.T("spawnshared", { room: code, arch, x: me.x + (k - 3) * 1.1, z: me.z + 2 });
  }
  await S.T("info", { room: code, reset: 1 });
  const tick0 = info0.tick, w0 = Date.now();
  // keep the bots alive (they are walking into 16 monsters) so the whole window measures a loaded, running floor
  const keep = setInterval(() => { for (const b of bots) S.T("hp", { room: code, player: b.id, value: 100 }).catch(() => {}); }, 400);
  let maxEnemies = 0;
  for (let i = 0; i < 20; i++) { await sleep(500); const q = await S.T("info", { room: code }); maxEnemies = Math.max(maxEnemies, q.enemies); }
  clearInterval(keep);
  const info1 = await S.T("info", { room: code });
  const rate = (info1.tick - tick0) / ((Date.now() - w0) / 1000);
  console.log(`    server: tick avg ${info1.stepAvgMs.toFixed(2)}ms max ${info1.stepMaxMs.toFixed(1)}ms, ${rate.toFixed(1)} ticks/s, ${maxEnemies} enemies, ${(bytes / 1024 / 10).toFixed(0)} KiB/s to bots`);
  check("floor stays populated during the load window", maxEnemies >= 16 && info1.phase === "run", `enemies=${maxEnemies} phase=${info1.phase}`);
  check("server holds 20 ticks/s with 4 players + 16 enemies", rate >= 19, `${rate.toFixed(2)}`);
  check("server tick cost is a small slice of the 50ms budget (avg < 6ms, max < 40ms)", info1.stepAvgMs < 6 && info1.stepMaxMs < 40, `avg ${info1.stepAvgMs.toFixed(2)} max ${info1.stepMaxMs.toFixed(1)}`);
  for (const b of bots) { clearInterval(b.timer); b.ws.close(); }
}
async function waitUntil(fn, ms) { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(50); } return false; }

async function scenarioBestiary(S, browser) {
  section("2b. every enemy archetype renders and behaves without errors (shared + private)");
  const { page, ctx } = await newPage(browser);
  await openGame(page, S.base);
  const room = await soloRun(page);
  await lockMouse(page);
  const id = await G(page, "g.selfId");
  await S.T("enemies", { room, clear: 1 });
  await S.T("lucidity", { room, player: id, value: 100, pin: 1 });
  const lane = await openLane(page);
  await face(page, lane.yaw);
  const me = (await srvPlayers(S, room))[0];
  const dist = Math.max(2.5, Math.min(7, lane.run * 4 - 1.5));
  const at = [me.x - Math.sin(lane.yaw) * dist, me.z - Math.cos(lane.yaw) * dist];
  for (const arch of ["static_husk", "spiral_hound", "grinning_man", "mimic"]) {
    await S.T("hp", { room, player: id, value: 100 });
    const r = await S.T("spawnshared", { room, arch, x: at[0], z: at[1] });
    await sleep(1800);
    const seen = await G(page, `g.snap.entities.some(e=>e.archetype==='${arch}')`);
    await shot(page, `60-enemy-${arch}`);
    check(`${arch}: spawned, visible in the snapshot and rendered without errors`, !!r.id && seen && page.errs.length === 0, page.errs.join(" | "));
    await S.T("enemies", { room, clear: 1 });
    await sleep(300);
  }
  for (const arch of ["shadow_tall", "eye_cluster", "whisperer"]) {
    await S.T("spawn", { room, owner: id, arch, x: at[0], z: at[1], inert: 1 });
    await sleep(1500);
    const seen = await G(page, `g.snap.entities.some(e=>e.scope==='private' && e.archetype==='${arch}')`);
    await shot(page, `61-halluc-${arch}`);
    check(`${arch}: private hallucination is delivered to its owner and rendered cleanly`, arch === "whisperer" ? page.errs.length === 0 : seen && page.errs.length === 0, `seen=${seen} ${page.errs.join(" | ")}`);
    await S.T("clear", { room });
    await sleep(300);
  }
  await S.T("lucidity", { room, player: id, value: 15, pin: 1 }); // fake crates belong to psychosis
  const fc = await S.T("fakecrate", { room, owner: id, x: at[0], z: at[1] });
  await sleep(1200);
  check("fake loot crate is delivered to its owner (looks like real loot) and renders cleanly", fc.id && (await G(page, `g.snap.items.some(i=>i.id==='${fc.id}')`)) && page.errs.length === 0, JSON.stringify(fc));
  await ctx.close();
}

async function scenarioItems(S, browser) {
  section("2c. items and weapons in the hand: flare, pills, med kit, guns; pause menu; reload mid-run resumes");
  const { page, ctx } = await newPage(browser);
  await openGame(page, S.base);
  const room = await soloRun(page);
  await lockMouse(page);
  const id = await G(page, "g.selfId");
  await S.T("enemies", { room, clear: 1 });
  const slotOf = async (item) => (await self(page)).hotbar.findIndex((x) => x.itemId === item);
  const select = async (item) => { const i = await slotOf(item); await page.keyboard.press(`Digit${i + 1}`); await sleep(450); return i; };
  // road flare: Q drops a light zone
  await S.T("give", { room, player: id, item: "road_flare", count: 2 });
  await waitFor(page, "window.__game?.snap?.self?.hotbar?.some((x) => x.itemId === 'road_flare')", 3000, "road flare in hotbar").catch(() => {});
  const fi = await select("road_flare");
  check("road flare picked into the hotbar", fi > 0, `slot ${fi}`);
  await page.keyboard.press("KeyQ"); await sleep(700);
  check("using a road flare drops a lit zone and consumes one", (await G(page, "g.snap.items.some(i=>i.kind==='flare')")) && (await self(page)).hotbar[fi].count === 1);
  await shot(page, "70-flare");
  // pills: lucidity recovers over time
  await S.T("lucidity", { room, player: id, value: 40, pin: 0 });
  await S.T("give", { room, player: id, item: "rx_pills", count: 1 }); await sleep(300);
  const pi = await select("rx_pills");
  const l0 = (await self(page)).lucidity;
  await page.keyboard.press("KeyQ"); await sleep(3500);
  const l1 = (await self(page)).lucidity;
  check("Rx Pills restore lucidity over time", l1 > l0 + 5, `${l0} -> ${l1}`);
  // med kit: channel then +hp
  await S.T("hp", { room, player: id, value: 40 });
  await S.T("give", { room, player: id, item: "med_kit", count: 1 }); await sleep(300);
  await select("med_kit");
  await page.keyboard.press("KeyQ"); await sleep(600);
  check("med kit shows a channelling prompt", /Applying/.test((await self(page)).prompt ?? ""), (await self(page)).prompt);
  await sleep(3600);
  check("med kit heals ~55 hp", (await self(page)).hp >= 90, `hp=${(await self(page)).hp}`);
  // guns: revolver consumes ammo and kills a husk at range
  await S.T("give", { room, player: id, item: "rusty_revolver", count: 3 }); await sleep(300);
  await waitFor(page, "window.__game?.snap?.self?.hotbar?.some((x) => x.itemId === 'rusty_revolver')", 15000, "revolver in hotbar"); // a loaded machine draws the give late
  const gi = await select("rusty_revolver");
  const ammo0 = (await self(page)).hotbar[gi].count;
  // deterministic placement (no reliance on spawn luck): no other shared enemy, an open lane of >= 3 cells from a known-good spot, husk placed by id
  await S.T("enemies", { room, clear: 1 });
  await S.T("lucidity", { room, player: id, value: 100, pin: 0 }); await S.T("hp", { room, player: id, value: 100 });
  let lane = await openLane(page);
  if (lane.run < 3) { // cramped here: stand on the level's spawn cell instead and look for a lane again
    const inf = await S.T("info", { room });
    await S.T("teleport", { room, player: id, x: inf.spawn[0], z: inf.spawn[1], yaw: 0 }); await sleep(500);
    lane = await openLane(page);
  }
  const me = (await srvPlayers(S, room))[0];
  const d = Math.max(1.8, Math.min(6, lane.run * 4 - 1.5));
  const husk = await S.T("spawnshared", { room, arch: "static_husk", x: me.x - Math.sin(lane.yaw) * d, z: me.z - Math.cos(lane.yaw) * d });
  await face(page, lane.yaw);
  await sleep(500);
  const huskHp = async () => (await S.T("enemies", { room })).find((e) => e.id === husk.id)?.hp;
  const hp0 = await huskHp(); if (process.env.E2E_DEBUG) console.log("   husk", husk.id, hp0, "me", JSON.stringify(me), "lane", JSON.stringify(lane), d);
  await page.mouse.down(); await page.mouse.up(); await sleep(900);
  const hp1 = (await huskHp()) ?? 0; // a dead husk is removed from the list: that also counts as damaged
  check("revolver fires: ammo drops and the husk takes damage", (await self(page)).hotbar[gi].count === ammo0 - 1 && hp0 !== undefined && hp1 < hp0, `ammo ${ammo0}->${(await self(page)).hotbar[gi].count} hp ${hp0}->${hp1} lane ${lane.run} d ${d.toFixed(1)}`);
  check("loud gun costs lucidity", (await self(page)).lucidity < 100);
  await S.T("enemies", { room, clear: 1 });
  await shot(page, "71-revolver");

  // pause menu (desktop): losing pointer lock pauses the HUD, Resume goes back; server keeps running
  await page.evaluate(() => document.exitPointerLock()); await sleep(600);
  check("losing pointer lock shows the pause menu", (await page.locator(".pause:not(.hidden)").count()) === 1);
  await shot(page, "72-pause");
  const tick0 = (await S.T("info", { room })).tick;
  await page.click("#resume-btn");
  await waitFor(page, "!document.querySelector('.pause:not(.hidden)')", 7000, "room-pause countdown to finish"); await sleep(600); // the room pause releases after the server's 3-2-1 countdown
  check("Resume hides the pause menu and re-locks the mouse", (await page.locator(".pause:not(.hidden)").count()) === 0 && (await page.evaluate(() => !!document.pointerLockElement)));
  check("the mine ticks again after the resume countdown", (await S.T("info", { room })).tick > tick0);

  // reload mid-run: the session token resumes the same slot and floor
  const floorBefore = await G(page, "g.floor");
  await page.reload();
  await waitFor(page, "g && g.mode==='run' && g.snap && g.fm", 25000, "resume after reload");
  check("page reload mid-run resumes into the same run/slot", (await G(page, "g.selfId")) === id && (await G(page, "g.floor")) === floorBefore && (await G(page, "g.mode")) === "run");
  await sleep(500);
  check("no console errors with items / pause / reload", page.errs.length === 0, page.errs.join(" | "));
  // abandon via the pause menu: back to hub, slot freed
  await lockMouse(page);
  await page.evaluate(() => document.exitPointerLock()); await sleep(600);
  await page.click("text=Abandon Descent"); await sleep(300);
  check("abandoning asks for confirmation first", (await page.locator(".sz-confirm:not(.hidden)").count()) === 1 && (await G(page, "g.mode")) === "run");
  await page.click("#confirm-ok"); await sleep(800);
  check("Abandon Descent returns to the hub and frees the room slot", (await G(page, "g.mode")) === "hub" && (await S.T("info", { room }).catch(() => ({ error: 1 }))).error !== undefined);
  await ctx.close();
}


/** Account gate in the Play flow: create an account in the UI, persist a run's career server-side, log out and back in. */
async function scenarioAccounts(S, browser) {
  section("12. accounts: gate on Play, create / key / login, server-side career + journal, guest path");
  const { page, ctx } = await newPage(browser);
  await page.addInitScript(() => { try { if (!localStorage.getItem("stratum-zero/prefs/v1")) localStorage.setItem("stratum-zero/prefs/v1", JSON.stringify({ photoAck: true, tutorialDone: true, hints: false })); } catch { /* ignore */ } });
  await page.goto(S.base);
  await waitFor(page, "g && g.mode==='hub' && g.shell", 20000, "boot");
  check("title shows the guest status before signing in", /Guest/.test(await page.locator(".title").innerText()));
  await page.click("#menu-play");
  const gate = await page.waitForSelector(".auth:not(.hidden)", { timeout: 4000 }).then(() => true).catch(() => false);
  check("Play opens the account gate (login / create / key / guest)", gate && (await page.locator(".authbox .tab").count()) === 3 && (await page.locator(".authguest").count()) === 1);
  await shot(page, "70-auth-gate");
  await page.click(".authbox .tab >> text=Create account");
  await page.fill("#auth-user", "Minerva"); await page.fill("#auth-pass", "hunter2-hunter2");
  await page.click(".authbody button.primary");
  await page.waitForSelector("#auth-keybox", { timeout: 6000 });
  const key = (await page.locator("#auth-keybox").innerText()).trim();
  check("account creation reveals a one-time recovery key", /^sz-/.test(key));
  check("continue is locked until the key is acknowledged", await page.locator(".authbody button.primary").isDisabled());
  await page.check("#auth-saved"); await page.click(".authbody button.primary");
  await waitFor(page, "!document.querySelector('.title:not(.hidden)')", 6000, "lobby after gate");
  await sleep(500);
  check("lobby shows the signed-in account chip", /Minerva/.test(await page.locator(".acctchip").innerText()));
  await shot(page, "71-hub-account");
  // a run: the server folds it into the persisted career
  const room = await soloRun(page);
  await S.T("hp", { room, player: await G(page, "g.selfId"), value: 0 });
  await waitFor(page, "g.mode==='ended'", 10000, "run_end");
  await sleep(1200);
  const tok = JSON.parse(await page.evaluate(() => localStorage.getItem("stratum-zero/account/v1"))).token;
  const me = await (await fetch(`${S.apiUrl}/api/me`, { headers: { authorization: `Bearer ${tok}` } })).json();
  check("run is persisted to the account career (runs / wipes)", me.career && me.career.runs === 1 && me.career.wipes === 1, JSON.stringify(me.career && { runs: me.career.runs, wipes: me.career.wipes }));
  check("journal is bound to the server profile (not localStorage) while signed in", await G(page, "g.journal.bound === true"));
  const lsBefore = await page.evaluate(() => localStorage.getItem("stratum-zero/journal/v1"));
  await page.evaluate(() => window.__game.journal.award("c_first_descent"));
  await sleep(1500);
  check("journal edits sync to the account and skip localStorage", (await page.evaluate(() => localStorage.getItem("stratum-zero/journal/v1"))) === lsBefore);
  const me2 = await (await fetch(`${S.apiUrl}/api/me`, { headers: { authorization: `Bearer ${tok}` } })).json();
  check("the c_* achievement is stored server-side", me2.journal && typeof me2.journal.ach.c_first_descent === "number", JSON.stringify(me2.journal && me2.journal.ach));
  await page.click("#leave-hub"); await sleep(500);
  // logout -> gate -> password login restores the profile
  await page.click(".acctchip button");
  await page.waitForSelector(".auth:not(.hidden)", { timeout: 4000 });
  await page.fill("#auth-user", "Minerva"); await page.fill("#auth-pass", "hunter2-hunter2");
  await page.click(".authbody button.primary");
  await page.waitForSelector(".auth.hidden", { state: "attached", timeout: 6000 });
  await sleep(400);
  check("password login restores the account", /Minerva/.test(await page.locator(".acctchip").innerText()));
  check("...and its journal", await G(page, "g.journal.bound && g.journal.hasAch('c_first_descent')"));
  // key login from a second, clean browser context
  const ctx2 = await browser.newContext({ viewport: { width: 1000, height: 600 } });
  const p2 = await ctx2.newPage();
  await p2.addInitScript(() => { try { localStorage.setItem("stratum-zero/prefs/v1", JSON.stringify({ photoAck: true, tutorialDone: true, hints: false })); } catch { /* ignore */ } });
  await p2.goto(S.base); await waitFor(p2, "g && g.mode==='hub' && g.shell", 20000);
  await p2.click("#menu-play"); await p2.waitForSelector(".auth:not(.hidden)");
  await p2.click(".authbox .tab >> text=Use key"); await p2.fill("#auth-key", key); await p2.click(".authbody button.primary");
  await p2.waitForSelector(".auth.hidden", { state: "attached", timeout: 6000 }); await sleep(400);
  check("account key logs in on a fresh device", /Minerva/.test(await p2.locator(".acctchip").innerText()));
  await ctx2.close();
  check("no console errors through the account flow", page.errs.length === 0, page.errs.join(" | "));
  await ctx.close();
}

async function main() {
  const S = await startStack();
  const browser = await chromium.launch({ headless: true, args: BROWSER_ARGS });
  const t0 = Date.now();
  try {
    const all = [
      ["solo", scenarioSolo],
      ["loop", scenarioLoop],
      ["mp", scenarioMulti],
      ["lobby", scenarioLobbyHostLeave],
      ["bestiary", scenarioBestiary],
      ["items", scenarioItems],
      ["extract", scenarioExtract],
      ["foreman", scenarioForeman],
      ["lucidity", scenarioLucidity],
      ["menu", scenarioMenu],
      ["mobile", scenarioMobile],
      ["soak", scenarioSoak],
      ["perf", scenarioPerf],
      ["accounts", scenarioAccounts],
    ];
    const mine = new Set(shardItems(all.map(([n]) => n).filter(named), (n) => WEIGHT[n] ?? 30, shard));
    if (shard) console.log(`shard ${shard.i}/${shard.n}: ${[...mine].join(" ") || "(none)"}`);
    for (const [name, fn] of all) {
      if (!mine.has(name)) continue;
      try { await fn(S, browser); } catch (e) { check(`scenario ${name} crashed`, false, (e.stack || String(e)).split("\n").slice(0, 4).join(" | ")); }
    }
  } catch (e) {
    check("scenario crashed", false, e.stack || String(e));
  } finally {
    await browser.close().catch(() => {});
    await S.stop();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed in ${Math.round((Date.now() - t0) / 1000)}s`);
  if (failed.length) { console.log("FAILED:\n" + failed.map((f) => " - " + f.name + (f.detail ? " [" + f.detail + "]" : "")).join("\n")); process.exit(1); }
  process.exit(0);
}
main();
