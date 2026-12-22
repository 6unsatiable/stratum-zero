#!/usr/bin/env node
// Perf / soak e2e: floor-swap leak check (renderer memory, scene children, DOM listeners/nodes, JS heap), draw calls + fps per floor,
// adaptive render scale engagement. Heavy under swiftshader, so thresholds are about *growth*, not absolute speed.
//   node e2e/perf.mjs [--swaps N] [--mobile]
import { chromium, BROWSER_ARGS, startStack, check, results, section, newPage, G, waitFor, openGame, soloRun, sleep } from "./lib.mjs";
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const SWAPS = Number(arg("--swaps", 24));
const MOBILE = process.argv.includes("--mobile");
const S = await startStack();
const browser = await chromium.launch({ args: [...BROWSER_ARGS, "--enable-precise-memory-info"] });
try {
  section(`soak: ${SWAPS} floor swaps${MOBILE ? " (mobile viewport)" : ""}`);
  const { ctx, page } = await newPage(browser, MOBILE ? { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true } : {});
  await openGame(page, S.base, MOBILE ? "?q=low" : "");
  const room = await soloRun(page);
  const cdp = await ctx.newCDPSession(page);
  const counters = async () => { const c = await cdp.send("Memory.getDOMCounters"); return { nodes: c.nodes, listeners: c.jsEventListeners }; };
  const pin = async () => { const id = (await S.T("info", { room })).players[0].id; await S.T("lucidity", { room, player: id, value: 100, pin: 1 }); await S.T("hp", { room, player: id, value: 100 }); };
  const samples = [];
  const floors = [1, 6, 12, 3, 9, 15, 2, 8, 20, 5, 11, 4];
  for (let i = 0; i < SWAPS; i++) {
    const f = floors[i % floors.length] + (i >= floors.length ? 1 : 0);
    await S.T("jump", { room, floor: f });
    if (!(await waitFor(page, `g.floor===${f} && g.snap && g.fm && !g.shell.screens.isActive`, 40000, `floor ${f}`))) break;
    await pin(); await sleep(1200);
    await cdp.send("HeapProfiler.collectGarbage"); // heap and listener counts are only comparable right after a collection
    const d = await G(page, "g.debugInfo()"), c = await counters();
    const heap = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? 0);
    samples.push({ i, f, ...d.mem, children: d.sceneChildren, fps: d.fps, ...c, heapMB: +(heap / 1048576).toFixed(1), scale: await G(page, "g.renderer.adapt.factor") });
    console.log("  ", JSON.stringify(samples[samples.length - 1]));
  }
  const half = Math.floor(samples.length / 2), a = samples.slice(half - 3, half), b = samples.slice(-3);
  const mx = (xs, k) => Math.max(...xs.map((s) => s[k]));
  check("completed all floor swaps", samples.length === SWAPS, `${samples.length}/${SWAPS}`);
  for (const k of ["geometries", "textures", "programs", "children", "listeners"]) check(`no growth in ${k} between swaps ${half - 3}..${half} and the last 3`, mx(b, k) <= mx(a, k) * 1.25 + 8, `${mx(a, k)} -> ${mx(b, k)}`);
  check("DOM node count stable", mx(b, "nodes") <= mx(a, "nodes") * 1.3 + 100, `${mx(a, "nodes")} -> ${mx(b, "nodes")}`);
  if (samples[0].heapMB) check("JS heap not growing > 60 MB over the second half", mx(b, "heapMB") - mx(a, "heapMB") < 60, `${mx(a, "heapMB")} -> ${mx(b, "heapMB")} MB`);
  check("no page errors", page.errs.length === 0, page.errs.slice(0, 3).join(" | "));
} catch (e) { check("perf run did not throw", false, String(e.stack ?? e)); }
finally { await browser.close(); await S.stop(); }
const bad = results.filter((r) => !r.ok);
console.log(bad.length ? `\n${bad.length} FAILED` : "\nPERF PASS");
process.exit(bad.length ? 1 : 0);
