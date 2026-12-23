#!/usr/bin/env node
// Floor jobs on a landscape phone, solo: the objective line, the generator hold and the power core, seen on screen.
//   node e2e/jobs.mjs
import { chromium, BROWSER_ARGS, startStack, check, results, section, newPage, G, shot, waitFor, openGame, soloRun, sleep } from "./lib.mjs";

const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });
try {
  section("floor jobs on a phone");
  const { page } = await newPage(browser, { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  await openGame(page, S.base);
  const room = await soloRun(page);
  const me = async () => (await S.T("info", { room })).players[0];
  const pin = async () => { const id = (await me()).id; await S.T("lucidity", { room, player: id, value: 100, pin: 1 }); await S.T("hp", { room, player: id, value: 100 }); return id; };
  const tp = async (x, z) => { const id = (await me()).id; await S.T("teleport", { room, player: id, x, z, yaw: 0 }); };
  const text = () => page.evaluate(() => document.querySelector(".objective")?.innerText.replace(/\n/g, " ") ?? "");
  const says = (re, what) => waitFor(page, `${re}.test(document.querySelector('.objective')?.innerText ?? '')`, 10000, what);
  const use = () => G(page, "g.input.interactEdge = true");
  const jump = async (floor, job) => {
    await S.T("jump", { room, floor, job });
    await waitFor(page, `g.floor===${floor} && g.snap && g.fm && g.feat.floorState?.job==='${job}'`, 20000, `floor ${floor} ${job}`);
    await S.T("enemies", { room, clear: 1 }); await pin(); await sleep(600);
  };

  await jump(2, "generator");
  check("generator floor asks for the generator", await says("/Start the generator/i", "start"), await text());
  const w = await S.T("world", { room });
  // stand on whichever side of the panel is open
  for (const [dx, dz] of [[0, 1.3], [0, -1.3], [1.3, 0], [-1.3, 0]]) { await tp(w.panel.x + dx, w.panel.z + dz); await sleep(300); await G(page, `(g.yaw = ${Math.atan2(dx, dz)}, 0)`); await sleep(300); if (/generator/i.test((await G(page, "g.snap.self.prompt")) ?? "")) break; }
  await shot(page, "jobs-1-generator-prompt");
  await use();
  check("objective shows the charge while it runs", await says("/Stay by the generator[\\s\\S]*%/i", "running"), await text());
  await S.T("enemies", { room, clear: 1 });
  await S.T("gen", { room, left: 200 }); await sleep(500);
  await shot(page, "jobs-2-generator-running");
  check("generator finishes and opens the exit", await says("/Reach the/i", "exit"), await text());

  await jump(3, "core");
  check("core floor asks for the core", await says("/Find the power core/i", "find"), await text());
  const c = (await S.T("world", { room })).quest.find((q) => q.itemId === "power_core");
  await tp(c.x, c.z + 1.4); await sleep(500);
  await G(page, "(g.yaw = 0, g.pitch = -0.4, 0)"); await sleep(700);
  await shot(page, "jobs-3-core");
  await use();
  check("carrying it changes the objective", await says("/Carry the core/i", "carry"), await text());
  await shot(page, "jobs-4-carrying");
  const errs = page.errs.filter((e) => !/favicon|404/.test(e));
  check("no console errors", errs.length === 0, errs.slice(0, 3).join(" | "));
} finally {
  await browser.close().catch(() => {});
  await S.stop();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
