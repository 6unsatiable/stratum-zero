#!/usr/bin/env node
// UI audit: walks screens at 4 viewports with real CDP touch, measures tap targets / overflow / clipping, saves screenshots.
//   node e2e/ui-audit.mjs [outdir] [vpFilter]
import { chromium, BROWSER_ARGS, startStack, sleep, waitFor, G, openGame, openExtras } from "./lib.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
const OUTD = process.argv[2] || "/home/user/sweep/shots"; mkdirSync(OUTD, { recursive: true });
const VPS = [["d1280", 1280, 720, false], ["p390", 390, 844, true], ["l844", 844, 390, true], ["s360", 360, 640, true]].filter((v) => !process.argv[3] || process.argv[3].split(",").includes(v[0]));
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });
const findings = [];
const MEASURE = `(() => {
  const vw = innerWidth, vh = innerHeight, out = [];
  const vis = (e) => { const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return null; let n = e; while (n && n !== document.body) { const s = getComputedStyle(n); if (s.display === "none" || s.visibility === "hidden" || +s.opacity === 0 || n.classList.contains("hidden")) return null; n = n.parentElement; } return r; };
  const sel = "button, a[href], input, select, textarea, [role=button], [tabindex]:not([tabindex='-1']), .btn, label.toggle, .sz-btn";
  for (const e of document.querySelectorAll(sel)) {
    const r = vis(e); if (!r) continue;
    { const cx = Math.min(vw - 1, Math.max(0, r.left + r.width / 2)), cy = Math.min(vh - 1, Math.max(0, r.top + r.height / 2)); const t = document.elementFromPoint(cx, cy); if (t && !(e === t || e.contains(t) || t.contains(e)) && r.top >= 0 && r.bottom <= vh) continue; }
    const id = (e.id ? "#" + e.id : "") + (e.className && typeof e.className === "string" ? "." + e.className.trim().split(/\\s+/).join(".") : "");
    const txt = (e.textContent || e.value || e.title || "").trim().slice(0, 24);
    if (e.tagName !== "DIV" && (r.width < 44 || r.height < 44) && !e.closest("canvas")) out.push({ k: "small", id: e.tagName + id, txt, w: Math.round(r.width), h: Math.round(r.height) });
    if (r.right > vw + 1 || r.bottom > vh + 1 || r.left < -1 || r.top < -1) { // clipped unless inside a scroller
      let p = e.parentElement, scroll = false; while (p && p !== document.body) { const s = getComputedStyle(p); if (/(auto|scroll)/.test(s.overflowY + s.overflowX) && (p.scrollHeight > p.clientHeight + 1 || p.scrollWidth > p.clientWidth + 1)) { scroll = true; break; } p = p.parentElement; }
      out.push({ k: scroll ? "offscreen-in-scroller" : "OFFSCREEN", id: e.tagName + id, txt, r: [r.left, r.top, r.right, r.bottom].map(Math.round) });
    }
  }
  if (document.documentElement.scrollWidth > vw + 1 || document.documentElement.scrollHeight > vh + 1) out.push({ k: "page-scroll", w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight });
  // text too small
  const seen = new Set();
  for (const e of document.querySelectorAll("#ui *")) { if (!e.childNodes.length) continue; const t = [...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).map((n) => n.textContent.trim()).join(" "); if (!t) continue; if (!vis(e)) continue; const fs = parseFloat(getComputedStyle(e).fontSize); if (fs < 10) { const key = e.className + fs; if (!seen.has(key)) { seen.add(key); out.push({ k: "tinytext", id: e.tagName + "." + e.className, fs: +fs.toFixed(1), txt: t.slice(0, 20) }); } }
    // text overflow clipped
    if (t && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflowX === "hidden") out.push({ k: "text-clipped", id: e.tagName + "." + e.className, txt: t.slice(0, 24), sw: e.scrollWidth, cw: e.clientWidth }); }
  return out;
})()`;
let cur = "";
async function snap(page, name, vp) {
  await sleep(350);
  const m = await page.evaluate(MEASURE);
  const tag = `${vp}/${name}`;
  for (const f of m) findings.push({ tag, ...f });
  await page.screenshot({ path: `${OUTD}/${vp}-${name}.png` });
  console.log(tag, m.length ? m.filter((f) => f.k !== "tinytext").map((f) => `${f.k}:${f.id}[${f.txt ?? ""}]${f.w ? f.w + "x" + f.h : f.r ?? ""}`).join("  ") : "ok");
}
async function tapEl(page, loc) { const b = await loc.boundingBox(); if (!b) throw new Error("no box"); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); }
try {
  for (const [vp, w, h, touch] of VPS) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: touch ? 2 : 1, hasTouch: touch, isMobile: touch, ...(touch ? { userAgent: UA } : {}) });
    await ctx.addInitScript(() => { if (!localStorage.getItem("stratum-zero/prefs/v1")) localStorage.setItem("stratum-zero/prefs/v1", JSON.stringify({ tutorialDone: true })); });
    const page = await ctx.newPage(); page.errs = [];
    page.on("pageerror", (e) => page.errs.push(e.message));
    const act = async (loc) => touch ? tapEl(page, loc) : loc.click();
    await page.goto(S.base);
    await waitFor(page, "g && g.mode==='hub'", 30000, "boot");
    await sleep(500);
    await snap(page, "01-warn", vp);
    await act(page.locator("#warn-ok")); await sleep(400);
    await snap(page, "02-title", vp);
    for (const id of ["settings", "bestiary", "journal", "achievements", "credits", "changelog"]) {
      if (id !== "settings") await openExtras(page, { tap: touch });
      await act(page.locator("#menu-" + id)); await sleep(600);
      await snap(page, "03-" + id, vp);
      // scroll test of modal body
      const sc = await page.evaluate(() => { const b = document.querySelector(".modal:not(.hidden) .modal-body"); return b ? { sh: b.scrollHeight, ch: b.clientHeight } : null; });
      if (sc && sc.sh > sc.ch + 2) {
        await page.evaluate(() => { const b = document.querySelector(".modal:not(.hidden) .modal-body"); b.scrollTop = b.scrollHeight; });
        await sleep(200); await snap(page, "03-" + id + "-bottom", vp);
      }
      const close = page.locator(".modal:not(.hidden) .modal-head button").first();
      if (await close.count()) await act(close); else console.log("  NO CLOSE for", id);
      await sleep(400);
      if (!(await page.locator("#menu-play").isVisible())) { findings.push({ tag: `${vp}/${id}`, k: "BACK-BROKEN" }); console.log("  title not back after", id); }
    }
    await act(page.locator("#menu-play")); await sleep(500);
    await snap(page, "04-auth", vp);
    await page.screenshot({ path: `${OUTD}/${vp}-04b.png` });
    console.log(vp, "errs", page.errs.slice(0, 3));
    await ctx.close();
    // ---- part 2: hub, creator, shop, lobby, run HUD
    {
      const c2 = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: touch ? 2 : 1, hasTouch: touch, isMobile: touch, ...(touch ? { userAgent: UA } : {}) });
      const pg = await c2.newPage(); pg.errs = [];
      pg.on("pageerror", (e) => pg.errs.push(e.message));
      const act2 = async (loc) => touch ? tapEl(pg, loc) : loc.click();
      await openGame(pg, S.base); await sleep(600);
      await snap(pg, "10-hub", vp);
      const tabs = pg.locator(".tabs .tab");
      for (let i = 1; i < await tabs.count(); i++) { if (!(await tabs.nth(i).boundingBox())) continue; await act2(tabs.nth(i)); await sleep(500); await snap(pg, "11-tab" + i, vp);
        const sc = await pg.evaluate(() => { const b = document.querySelector(".hub-content"); return b ? { sh: b.scrollHeight, ch: b.clientHeight } : null; });
        if (sc && sc.sh > sc.ch + 2) { await pg.evaluate(() => { const b = document.querySelector(".hub-content"); b.scrollTop = b.scrollHeight; }); await sleep(200); await snap(pg, "11-tab" + i + "-bottom", vp); } }
      await act2(tabs.nth(0)); await sleep(300);
      for (const id of ["Create Room"]) { await act2(pg.locator(`button:visible:has-text("${id}")`).first()); await sleep(900); await snap(pg, "12-room", vp); }
      await pg.locator("#start-btn").scrollIntoViewIfNeeded(); await sleep(200); await snap(pg, "12b-room-start", vp); await act2(pg.locator("#start-btn"));
      await waitFor(pg, "g.mode==='run' && g.snap && g.fm", 90000, "run");
      await waitFor(pg, "!g.shell.screens.isActive", 60000, "loading");
      await sleep(2500);
      await snap(pg, "20-run", vp);
      // pause
      const pb = pg.locator(".pausebtn"); if (await pb.count() && await pb.first().isVisible()) { await act2(pb.first()); await sleep(500); await snap(pg, "21-pause", vp); await act2(pg.locator("#resume-btn")); await sleep(400); }
      else { await pg.keyboard.press("Escape"); await sleep(500); await snap(pg, "21-pause", vp); await pg.keyboard.press("Escape"); await sleep(400); }
      // orientation flip mid-run
      const cdp2 = await c2.newCDPSession(pg); const setVp = (ww, hh) => cdp2.send("Emulation.setDeviceMetricsOverride", { width: ww, height: hh, deviceScaleFactor: touch ? 2 : 1, mobile: touch }); await setVp(h, w); await sleep(800); await snap(pg, "22-rotated", vp);
      await setVp(w, h); await sleep(600);
      const chat = pg.locator("#chat-btn"); if (await chat.count() && await chat.isVisible()) { await act2(chat); await sleep(500); await snap(pg, "23-chat", vp); await pg.keyboard.press("Escape"); await sleep(300); }
      const room = await G(pg, "g.roomCode");
      const info = await S.T("info", { room }); const pid = info.players?.[0]?.id;
      await S.T("collapse", { room, ms: 90000 });
      await S.T("jump", { room, floor: 2 }); await sleep(4000); await waitFor(pg, "!g.shell.screens.isActive", 30000);
      await sleep(1500); await snap(pg, "24-floor2", vp);
      console.log(vp, "errs2", pg.errs.slice(0, 3));
      await c2.close();
    }

  }
} finally { await browser.close().catch(() => {}); await S.stop(); writeFileSync(OUTD + "/findings.json", JSON.stringify(findings, null, 1)); }
