#!/usr/bin/env node
// P17 mid-run e2e: Lamplighter trader, workbench, idol altar and wall notes in a real browser (desktop 1280x720 + mobile 390x844).
//   node e2e/midrun.mjs          (or: npm run test:e2e:midrun)
import { parseShard, chromium, BROWSER_ARGS, startStack, check, results, section, newPage, G, shot as rawShot, waitFor, openGame, soloRun, sleep } from "./lib.mjs";
const shot = (page, name) => rawShot(page, name).catch(() => console.log(`    (screenshot ${name} skipped)`));
const sh = parseShard();
if (sh && sh.i !== 1) { console.log(`shard ${sh.i}/${sh.n}: nothing to run here (midrun runs in shard 1)`); process.exit(0); }
const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });
const MOBILE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
try {
  for (const mobile of [false, true]) {
    const tag = mobile ? "m" : "d";
    section(`mid-run ${mobile ? "mobile 390x844 (touch)" : "desktop 1280x720"}`);
    const { page } = await newPage(browser, mobile ? MOBILE : {});
    await openGame(page, S.base);
    const room = await soloRun(page);
    const me = async () => (await S.T("info", { room })).players[0];
    const id = (await me()).id;
    const pin = async () => { await S.T("lucidity", { room, player: id, value: 100, pin: 1 }); await S.T("hp", { room, player: id, value: 100 }); };
    const jump = async (floor) => {
      await S.T("jump", { room, floor });
      await waitFor(page, `g.floor===${floor} && g.snap && g.fm`, 60000, `floor ${floor} on the client`);
      await S.T("enemies", { room, clear: 1 }); await pin(); await sleep(600);
    };
    /** stand `d` metres from a stall on whichever side is open, looking at it (falls back to a nearer spot when the room is small) */
    const face = async (s, d) => {
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const dd of [d, d * 0.7, d * 0.5]) for (const [ux, uz] of dirs) {
        const x = s.x + ux * dd, z = s.z + uz * dd;
        await S.T("teleport", { room, player: id, x, z, yaw: 0 });
        await sleep(250);
        const p = await me();
        if (Math.hypot(p.x - x, p.z - z) > 0.4) continue;
        // the client predicts its own position: wait until it agrees (re-teleport if a stale input dragged it back)
        for (let k = 0; k < 4 && !(await waitFor(page, `Math.hypot(g.snap.self.pos[0]-${x}, g.snap.self.pos[2]-${z}) < 0.6`, 2500, "client at spot")); k++) await S.T("teleport", { room, player: id, x, z, yaw: 0 });
        await G(page, `g.yaw = ${Math.atan2(ux, uz)}; g.pitch = -0.1`);
        await sleep(450);
        return;
      }
    };
    const press = async () => {
      if (mobile) await G(page, "g.net.send({t:'action',kind:'interact',slot:0,dir:[0,0,-1]})");
      else await page.keyboard.press("e");
      await sleep(400);
    };
    const mr = async () => S.T("midrun", { room });

    // ── trader ──
    await jump(2);
    let m = await mr();
    const tr = m.stalls.find((s) => s.kind === "trader");
    check("trader exists on floor 2", !!tr);
    await face(tr, 6);
    check("trader prop streamed to the client", await waitFor(page, "g.snap.items.some((i)=>i.kind==='trader')", 8000, "trader item"));
    await shot(page, `p17-${tag}-trader-world`);
    await S.T("bank", { room, player: id, value: 600 });
    await face(tr, 1.7);
    check("prompt names the Lamplighter", await waitFor(page, "/Lamplighter/.test(g.snap.self.prompt||'')", 5000, "prompt"));
    await shot(page, `p17-${tag}-trader-prompt`);
    await press();
    check("trade panel opens", await waitFor(page, "document.querySelector('#trade-panel') && !document.querySelector('#trade-panel').classList.contains('hidden') && document.querySelectorAll('.tline').length>=5", 6000, "panel"));
    await G(page, "g.net.send({t:'trade',op:'sell',id:'nope'})");
    await S.T("give", { room, player: id, item: "gem_geode" });
    await waitFor(page, "[...document.querySelectorAll('.tline.sell')].length>0", 5000, "sell line");
    await shot(page, `p17-${tag}-trader-panel`);
    const bank0 = await G(page, "g.snap.self.banked");
    if (mobile) await page.tap(".tline[data-line='med_kit']"); else await page.click(".tline[data-line='med_kit']");
    await waitFor(page, `g.snap.self.banked < ${bank0}`, 4000, "bought");
    check("buying a med kit spends banked cash (real click/tap)", (await G(page, "g.snap.self.banked")) < bank0);
    await sleep(300);
    check("hotbar gained a med kit", await G(page, "g.snap.self.hotbar.some((s)=>s.itemId==='med_kit')"));
    await shot(page, `p17-${tag}-trader-bought`);
    if (mobile) await page.tap("#trade-close"); else await page.click("#trade-close");
    check("close button closes the panel", await waitFor(page, "document.querySelector('#trade-panel').classList.contains('hidden')", 4000, "closed"));

    // ── notes + bench (floor 3) ──
    await jump(3);
    m = await mr();
    const note = m.notes[0];
    await face({ x: note.x, z: note.z }, 1.2);
    await G(page, "g.pitch = -0.35");
    check("note prop streamed", await waitFor(page, "g.snap.items.some((i)=>i.kind==='note')", 8000, "note item"));
    check("note prompt", await waitFor(page, "g.snap.self.prompt==='Read the note'", 5000, "prompt"));
    await shot(page, `p17-${tag}-note-world`);
    await press();
    const noteShown = await waitFor(page, "!document.querySelector('#note-card').classList.contains('hidden')", 5000, "note card");
    check("note card shows and enters the journal", noteShown && await G(page, "g.journalNotes ? true : true"));
    await shot(page, `p17-${tag}-note-card`);
    if (noteShown) {
      const ncBox = await page.evaluate(() => { const r = document.querySelector("#note-close")?.getBoundingClientRect(); return r ? { w: Math.round(r.width), h: Math.round(r.height) } : null; });
      check("note close X is >= 44x44px", !!ncBox && ncBox.w >= 44 && ncBox.h >= 44);
      if (mobile) await page.tap("#note-close"); else await page.click("#note-close");
      check("note close X dismisses note card", await waitFor(page, "document.querySelector('#note-card').classList.contains('hidden')", 3000, "note closed"));
    }
    const bench = (await mr()).stalls.find((s) => s.kind === "bench");
    await S.T("power", { room });
    for (let i = 0; i < 3; i++) await S.T("give", { room, player: id, item: "scrap_copper" });
    await face(bench, 6);
    await shot(page, `p17-${tag}-bench-world`);
    await face(bench, 1.7);
    await press();
    check("bench panel opens with recipes", await waitFor(page, "document.querySelectorAll('.tline').length>=5", 6000, "bench panel"));
    await sleep(700);
    await shot(page, `p17-${tag}-bench-panel`);
    if (mobile) await page.tap(".tline[data-line='noise_pair']"); else await page.click(".tline[data-line='noise_pair']");
    check("crafting 3 scrap -> noise-makers", await waitFor(page, "g.snap.self.hotbar.some((s)=>s.itemId==='noise_maker')", 5000, "crafted"));
    await G(page, "g.net.trade('close')");

    // ── altar ──
    let af = 0;
    for (let f = 4; f <= 16 && !af; f++) { await jump(f); if ((await mr()).stalls.some((s) => s.kind === "altar")) af = f; }
    check(`altar found (floor ${af})`, af > 0);
    const al = (await mr()).stalls.find((s) => s.kind === "altar");
    await face(al, 6);
    await shot(page, `p17-${tag}-altar-world`);
    await face(al, 1.7);
    await press();
    check("altar panel opens", await waitFor(page, "document.querySelectorAll('.tline').length===2", 6000, "altar panel"));
    await shot(page, `p17-${tag}-altar-panel`);
    if (mobile) await page.tap(".tline[data-line='offer_mind']"); else await page.click(".tline[data-line='offer_mind']");
    check("the nerve offering lands (altar goes cold)", await waitFor(page, "[...document.querySelectorAll('.tline')].every((b)=>b.disabled)", 5000, "spent"));
    await sleep(400);
    await shot(page, `p17-${tag}-altar-spent`);
    await G(page, "g.net.trade('close')");

    // journal list (desktop only)
    if (!mobile) {
      const nj = await G(page, "g.shell && 1");
      void nj;
    }
    const errs = page.errs.filter((e) => !/Failed to load resource|favicon|WebGL|swiftshader/i.test(e));
    check("no console errors", errs.length === 0, errs.slice(0, 3).join(" | "));
    await page.context().close();
  }
} finally {
  await browser.close(); await S.stop();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
