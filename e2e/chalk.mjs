#!/usr/bin/env node
// S21 chalk social: real solo run, open the wheel with K, place marks on a wall, assert the server echoes chalk_state, cooldown holds, no console errors.
import { chromium, BROWSER_ARGS, startStack, check, results, section, newPage, G, shot, openGame, soloRun, sleep } from "./lib.mjs";

const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });
try {
  section("chalk");
  const { page } = await newPage(browser, {});
  const states = [];
  page.on("websocket", (ws) => ws.on("framereceived", (f) => { const s = String(f.payload); if (s.includes('"chalk_state"')) { try { states.push(JSON.parse(s)); } catch { /* ignore */ } } }));
  await openGame(page, S.base);
  await soloRun(page);
  await sleep(500);
  const base = states.length;
  check("chalk_state (empty) sent at floor start", states.some((m) => Array.isArray(m.marks) && m.marks.length === 0));
  // turn until a wall is within reach, then place
  let placed = false;
  for (let i = 0; i < 16 && !placed; i++) {
    await page.evaluate((a) => { window.__game.yaw = a; }, (i * Math.PI) / 8);
    await sleep(80);
    await page.evaluate(() => window.__game.placeChalk("danger"));
    await sleep(350);
    placed = states.length > base && states[states.length - 1].marks.length > 0;
  }
  check("server echoes a chalk mark after placement", placed);
  const m = states[states.length - 1]?.marks?.[0];
  check("mark shape valid", !!m && m.kind === "danger" && Number.isFinite(m.x) && Number.isFinite(m.z) && m.face >= 0 && m.face <= 3 && typeof m.by === "string", JSON.stringify(m));
  const n = states[states.length - 1].marks.length;
  await page.evaluate(() => window.__game.placeChalk("safe"));
  await sleep(300);
  check("cooldown: immediate second mark refused", states[states.length - 1].marks.length === n);
  await sleep(1700);
  await page.evaluate(() => window.__game.placeChalk("safe"));
  await sleep(400);
  check("second mark accepted after cooldown", states[states.length - 1].marks.length === n + 1);
  await page.keyboard.press("KeyK");
  await sleep(200);
  check("K opens the chalk wheel", (await page.locator(".chalk-wheel.open").count()) === 1);
  await sleep(300);
  check("opening the wheel does not pause the game", !(await G(page, "g.pause.visible")));
  await shot(page, "chalk-wheel");
  check("no console errors", page.errs.length === 0, page.errs.join(" | ").slice(0, 300));
  await page.context().close();
} catch (e) { check("chalk scenario crashed", false, e.stack || String(e)); }
finally { await browser.close().catch(() => {}); await S.stop(); }
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
