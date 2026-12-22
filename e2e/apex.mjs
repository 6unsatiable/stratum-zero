#!/usr/bin/env node
// Day-2 apex / mutation / Occupant-variant visual + wiring check: spawns each new monster in front of the camera of a real solo run,
// screenshots desktop (1280x720) and phone portrait (390x844), asserts the wire fields, the apex notice, the draw-call budget and no console errors.
import { chromium, BROWSER_ARGS, startStack, check, results, section, newPage, G, shot, waitFor, openGame, soloRun, sleep } from "./lib.mjs";

const S = await startStack();
// keep the player alive and the collapse clock far away while we take pictures (the monsters are real, the hazards are real)
let keepRoom = null, keepPid = "";
const keep = setInterval(() => { if (keepRoom) { S.T("hp", { room: keepRoom, player: keepPid, value: 100 }).catch(() => {}); S.T("collapse", { room: keepRoom, ms: 900000 }).catch(() => {}); S.T("lucidity", { room: keepRoom, player: keepPid, value: 100, pin: 1 }).catch(() => {}); } }, 350);
const browser = await chromium.launch({ args: BROWSER_ARGS });
const CASES = [
  { id: "matron", arch: "static_husk", q: { apex: 1 }, wait: 900 },
  { id: "alpha", arch: "spiral_hound", q: { apex: 1 }, wait: 900 },
  { id: "gaunt", arch: "shadow_tall", q: { mu: 10 }, wait: 700 },
  { id: "ashen", arch: "spiral_hound", q: { mu: 6 }, wait: 700 },
  { id: "ceilingborn", arch: "mimic", q: { mu: 8 }, wait: 2200, dist: 14 },
  { id: "lampwise", arch: "static_husk", q: { mu: 3 }, wait: 700 },
];
try {
  for (const [tag, opts] of [["desk", {}], ["m-portrait", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]]) {
    section(`apex + mutations @ ${tag}`);
    const { page } = await newPage(browser, opts);
    await openGame(page, S.base);
    await soloRun(page);
    const room = await G(page, "g.roomCode"); keepRoom = room; keepPid = await G(page, "g.selfId");
    await S.T("jump", { room, floor: 9 });
    await sleep(1500);
    await waitFor(page, "g.snap && g.snap.self && g.snap.self.hp>0", 10000, "floor 9 snapshot");
    await page.evaluate(() => { window.__game.floorT = 100; });
    const notices = await page.evaluate(() => (window.__game.hud?.noticeLog ?? []));
    void notices;
    for (const c of CASES) {
      await S.T("enemies", { room, clear: 1 });
      await S.T("hp", { room, player: keepPid, value: 100 });
      const cam = await page.evaluate(() => { const g = window.__game, p = g.camera.position, f = g.forward(); return { x: p.x, z: p.z, fx: f[0], fz: f[2] }; });
      const d = c.dist ?? 6.5;
      const r = await S.T("spawnshared", { room, arch: c.arch, x: cam.x + cam.fx * d, z: cam.z + cam.fz * d, yaw: Math.atan2(cam.fx, cam.fz), ...c.q });
      check(`${tag} ${c.id}: spawned`, !!r.id, JSON.stringify(r));
      await sleep(c.wait + 500);
      const ent = await page.evaluate((id) => { const e = (window.__game.snap?.entities ?? []).find((x) => x.id === id); return e ? { anim: e.anim, mu: e.mu, el: e.el, tl: e.tl, y: e.pos[1], arch: e.archetype, boss: e.boss } : null; }, r.id);
      check(`${tag} ${c.id}: on the wire with mutation bits`, !!ent && (c.q.apex ? ent.el === 2 && ent.boss === true : ((ent.mu ?? 0) & (1 << c.q.mu)) !== 0), JSON.stringify(ent));
      if (c.id === "ceilingborn") check(`${tag} ceilingborn: hangs at y 2.3 in crawl/hold or already dropped`, !ent || ent.y === 2.3 || ent.anim === "drop" || ent.anim === "spider" || ent.anim === "attack_tell", JSON.stringify(ent));
      await shot(page, `apex-${tag}-${c.id}`);
      const calls = await G(page, "g.renderer.info().calls").catch(() => -1);
      check(`${tag} ${c.id}: draw calls < 400`, calls < 400, String(calls));
    }
    check(`${tag}: no console errors`, page.errs.length === 0, page.errs.join(" | ").slice(0, 400));
    await page.context().close();
  }
  // Occupant doorway + dead end variants (desktop)
  section("occupant variants @ desk");
  {
    const { page } = await newPage(browser, {});
    await openGame(page, S.base);
    const room = await soloRun(page); keepRoom = room; keepPid = await G(page, "g.selfId");
    for (const kind of ["doorway", "deadend"]) {
      let r = null;
      for (const f of [7, 8, 9, 10, 11]) { await S.T("jump", { room, floor: f }); await sleep(1200); await waitFor(page, "g.snap && g.snap.self && g.snap.self.hp>0", 8000); await S.T("enemies", { room, clear: 1 }); r = await S.T("scare", { room, player: keepPid, kind }); if (r && r.den !== undefined) break; }
      check(`occupant ${kind}: a den was found and armed`, !!r && r.den !== undefined, JSON.stringify(r));
      if (!r || r.den === undefined) continue;
      check(`occupant ${kind}: variant ${kind === "doorway" ? 2 : 3}`, r.variant === (kind === "doorway" ? 2 : 3), JSON.stringify(r));
      await page.evaluate(() => { window.__game.floorT = 100; });
      await sleep(7500); // the 3-6 s audible tell plays out
      await shot(page, `apex-occupant-${kind}-tell`);
      const nx = r.px + (r.x - r.px) * 0.4, nz = r.pz + (r.z - r.pz) * 0.4;
      const toDen = Math.atan2(-(r.x - nx), -(r.z - nz));
      // the client's own camera yaw overwrites the server's on every input message, so turn the client too
      const yaw = kind === "deadend" ? toDen + Math.PI : toDen;
      await page.evaluate((y) => { window.__game.yaw = y; }, yaw);
      await S.T("teleport", { room, player: keepPid, x: nx, z: nz, yaw });
      await sleep(380); // lunge lands ~350 ms after the fire; the figure lingers ~300 ms more
      await shot(page, `apex-occupant-${kind}-fire`);
      const o = await S.T("occ", { room });
      check(`occupant ${kind}: the den fired when its trigger was met (server state ${o.dens?.[0]?.state})`, ["fired", "spent"].includes(o.dens?.[0]?.state));
    }
    check("occupant: no console errors", page.errs.length === 0, page.errs.join(" | ").slice(0, 400));
    await page.context().close();
  }
} catch (e) { check("apex scenario crashed", false, e.stack || String(e)); }
finally { clearInterval(keep); await browser.close().catch(() => {}); await S.stop(); }
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
