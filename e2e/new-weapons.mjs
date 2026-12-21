#!/usr/bin/env node
// New weapons in a real browser against the real server: each one is held, fired, spends ammo and hurts a monster.
//   node e2e/new-weapons.mjs
import { chromium, BROWSER_ARGS, startStack, check, results, section, newPage, G, shot, waitFor, openGame, soloRun, sleep } from "./lib.mjs";

const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });
try {
  const { page } = await newPage(browser);
  await openGame(page, S.base);
  await page.click("text=Solo Descent");
  await waitFor(page, "g.mode==='run' && g.snap && g.fm", 90000, "solo run start");
  await waitFor(page, "!g.shell.screens.isActive", 60000, "loading screen to clear");
  await sleep(500);
  const room = await G(page, "g.roomCode");
  const player = (await S.T("info", { room })).players[0].id;
  await S.T("lucidity", { room, player, value: 100, pin: 1 });

  for (const [item, count] of [["nail_gun", 8], ["rebar_crossbow", 4], ["dynamite", 2], ["arc_prod", 3], ["pipe_wrench", 1]]) {
    section(item);
    await S.T("enemies", { room, clear: 1 });
    await S.T("clearinv", { room, player });
    await S.T("give", { room, player, item, count });
    await waitFor(page, `g.snap.self.hotbar.some((s)=>s.itemId==='${item}')`, 20000, "item in hotbar");
    const slot = await G(page, `g.snap.self.hotbar.findIndex((s)=>s.itemId==='${item}')`);
    await page.keyboard.press(`Digit${slot + 1}`);
    await sleep(900);
    // a monster one and a half metres down the aim
    const me = await G(page, "({x:g.snap.self.pos?.[0] ?? g.pred.state.x, z:g.snap.self.pos?.[2] ?? g.pred.state.z, yaw:g.yaw ?? 0})");
    await S.T("teleport", { room, player, yaw: me.yaw });
    await S.T("spawnshared", { room, arch: "static_husk", x: me.x - Math.sin(me.yaw) * 1.6, z: me.z - Math.cos(me.yaw) * 1.6 });
    const hp = async () => (await S.T("enemies", { room })).find((e) => e.scope === "shared");
    const before = (await hp())?.hp;
    await page.mouse.click(640, 360);
    await sleep(120);
    await shot(page, `weapon-${item}`);
    await sleep(item === "dynamite" ? 3500 : 1600);
    const after = await hp();
    check(`${item} hurts the monster`, before !== undefined && (!after || after.hp < before), `${before} -> ${after?.hp ?? "dead"}`);
    const left = await G(page, `g.snap.self.hotbar.find((s)=>s.itemId==='${item}')?.count`);
    if (item !== "pipe_wrench") check(`${item} spends ammo`, left === count - 1, `${count} -> ${left}`);
  }
  const errs = page.errs.filter((e) => e.startsWith("PAGEERROR") || e.startsWith("error"));
  check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
} finally {
  await browser.close();
  await S.stop();
}
process.exit(results.some((r) => !r.ok) ? 1 : 0);
