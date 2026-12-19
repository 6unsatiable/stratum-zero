#!/usr/bin/env node
// HUD overlap probe (phones 390x844 and 844x390): with the guide arrow + label up, a toast showing and the BAG button visible, no two of
// the HUD pieces (BAG/pack chip, objective strip, guide label, toast, roster, hotbar) may overlap.   node e2e/hud-overlap.mjs
import { chromium, BROWSER_ARGS, startStack, check, results, section, G, shot as rawShot, waitFor, openGame, sleep } from "./lib.mjs";
const shot = (page, name) => rawShot(page, name).catch(() => console.log(`    (screenshot ${name} skipped)`));
const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const SEL = { bag: "#hud-inv", packchip: ".pack .packh", objective: ".objective", guideLabel: ".ob-lbl", arrow: ".ob-arrow", toast: ".toasts .toast", roster: ".roster", hotbar: ".hotbar", vitals: ".vitals", netq: ".netq", floor: ".floorEl, .hud .floor" };
try {
  for (const [w, hgt] of [[390, 844], [844, 390]]) {
    section(`phone ${w}x${hgt}: BAG button, guide arrow label and toast do not overlap`);
    const ctx = await browser.newContext({ viewport: { width: w, height: hgt }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, userAgent: UA });
    const page = await ctx.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
    await openGame(page, S.base); await sleep(400);
    await page.tap("text=Solo Descent");
    await waitFor(page, "g.mode==='run' && g.snap && g.fm", 90000, "run"); await waitFor(page, "!g.shell.screens.isActive", 90000, "loading"); await waitFor(page, "g.roomCode", 30000, "room"); await sleep(500);
    await page.evaluate("window.__game.objective.peek(60); window.__game.hud.notice('Picked up ore chunk x3', 'good'); window.__game.hud.notice('Pack: stacked', 'info')");
    await waitFor(page, "document.querySelector('.ob-arrow') && !document.querySelector('.ob-arrow').classList.contains('hidden') && document.querySelector('.toasts .toast')", 15000, "arrow + toast").catch(() => {});
    await sleep(300);
    const r = await page.evaluate((SEL) => {
      const out = {};
      for (const [k, s] of Object.entries(SEL)) { const e = document.querySelector(s); if (!e) continue; const cs = getComputedStyle(e); const b = e.getBoundingClientRect(); if (cs.display === "none" || cs.visibility === "hidden" || e.classList.contains("hidden") || b.width < 2 || b.height < 2) continue; out[k] = [b.left, b.top, b.right, b.bottom].map(Math.round); }
      // touch controls (stick, buttons, hotbar) are all .sz-* elements from the input overlay
      for (const e of document.querySelectorAll('[class*="sz-"]')) { const cls = [...e.classList].find((c) => c.startsWith("sz-")); const b = e.getBoundingClientRect(); const cs = getComputedStyle(e); if (!cls || cs.display === "none" || cs.visibility === "hidden" || b.width < 8 || b.height < 8 || b.width > innerWidth * 0.6) continue; if (e.parentElement && e.parentElement.closest('[class*="sz-"]')) continue; let k = cls, n = 1; while (out[k]) k = cls + "#" + ++n; out[k] = [b.left, b.top, b.right, b.bottom].map(Math.round); }
      const hits = []; const ks = Object.keys(out);
      for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) { const a = out[ks[i]], b = out[ks[j]]; const ox = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), oy = Math.min(a[3], b[3]) - Math.max(a[1], b[1]); if (ox > 1 && oy > 1) hits.push(`${ks[i]}x${ks[j]}(${Math.round(ox)}x${Math.round(oy)})`); }
      return { out, hits, vw: innerWidth, vh: innerHeight };
    }, SEL);
    console.log("    " + JSON.stringify(r.out));
    check("BAG button + guide label + toast are all visible", !!(r.out.bag && r.out.guideLabel && r.out.toast), Object.keys(r.out).join(","));
    // the arrow is a rim marker that deliberately floats over the view; overlap among the text/button pieces is what matters
    const bad = r.hits.filter((x) => !/arrow/.test(x) && !/^bagxpackchip/.test(x) && !/sz-.*xsz-/.test(x)); // the BAG button is a child of the pack chip (contained, checked below)
    check("no overlap between HUD pieces", bad.length === 0, bad.join(" "));
    check("BAG button is contained inside the pack chip", !!(r.out.bag && r.out.packchip) && r.out.bag[0] >= r.out.packchip[0] - 1 && r.out.bag[2] <= r.out.packchip[2] + 1, JSON.stringify([r.out.bag, r.out.packchip]));
    check("BAG and label inside the viewport", [r.out.bag, r.out.guideLabel].every((b) => !b || (b[0] >= 0 && b[1] >= 0 && b[2] <= r.vw + 1 && b[3] <= r.vh + 1)));
    await shot(page, `hud-overlap-${w}x${hgt}`);
    check("no page errors", errs.length === 0, errs.slice(0, 2).join(" | "));
    await ctx.close();
  }
} finally { await browser.close(); await S.stop(); }
const bad = results.filter((r) => !r.ok);
console.log(bad.length ? `\n${bad.length} FAILED` : "\nALL PASSED");
process.exit(bad.length ? 1 : 0);
