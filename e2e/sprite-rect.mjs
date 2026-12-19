// Sprite-rectangle check (P1 from Gemini's visual QA): a monster billboard must never render as a SOLID cream (#FFEBB0) opaque rectangle.
// Boots the client sandbox (vite dev server + SwiftShader WebGL), spawns every monster type at 3/8/16 m with the headlamp on/off, the biome palette
// on/off, after floor swaps and hit/strike flashes, grabs frames and looks for a near-constant cream axis-aligned filled rectangle.
// Usage: node e2e/sprite-rect.mjs [--quick] [--shots] [--keep-going]   (exit 0 = pass). --shots writes e2e/out/sprite-rect-*.png of every failure.
import { createServer } from "vite";
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "e2e", "out");
const { chromium } = (() => { for (const b of [ROOT + "/", "/opt/node-tools/", process.cwd() + "/"]) { try { return createRequire(b)("playwright"); } catch { /* next */ } } throw new Error("playwright not found"); })();
const args = new Set(process.argv.slice(2));
const SELFTEST = args.has("--selftest"), QUICK = args.has("--quick") || SELFTEST, SHOTS = args.has("--shots");
const ARCHS = ["shadow_tall", "eye_cluster", "static_husk", "mimic", "whisperer", "grinning_man", "spiral_hound", "foreman", "occupant"];
const DISTS = QUICK ? [3, 8] : [3, 8, 16];
const W = +(process.env.W ?? 960), H = +(process.env.H ?? 540);

const install = (page) => page.evaluate(() => {
    window.__quads = () => {
      const s = window.__s, cam = s.camera, out = [];
      cam.updateMatrixWorld(true);
      for (const m of s.entities.group.children) {
        const mat = m.material;
        // every billboard/deco plane (sprite bodies, ember/mark/haze/glint decals) with a texture: their corners are transparent by construction
        if (!m.isMesh || !m.visible || !mat || !mat.map || m.geometry?.type !== "PlaneGeometry" || (mat.isMeshLambertMaterial && mat.transparent)) continue;
        m.geometry.boundingBox ?? m.geometry.computeBoundingBox();
        const bb = m.geometry.boundingBox;
        m.updateWorldMatrix(true, false);
        const pts = [[bb.min.x, bb.min.y], [bb.max.x, bb.min.y], [bb.min.x, bb.max.y], [bb.max.x, bb.max.y]].map(([x, y]) => { const v = new m.position.constructor(x, y, 0).applyMatrix4(m.matrixWorld).project(cam); return [(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight, v.z]; });
        if (pts.some((p) => p[2] > 1 || p[2] < -1)) continue;
        out.push({ pts, size: [m.scale.x, m.scale.y] });
      }
      return out;
    };
    window.__rect = async (png, quads, tol) => {
      const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], { type: "image/png" }));
      const c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext("2d"); g.drawImage(bmp, 0, 0);
      const w = bmp.width, h = bmp.height, d = g.getImageData(0, 0, w, h).data, T = [255, 235, 176];
      const bad = [];
      for (const q of quads) {
        const xs = q.pts.map((p) => p[0]), ys = q.pts.map((p) => p[1]);
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), bw = x1 - x0, bh = y1 - y0;
        if (bw < 14 || bh < 14 || x1 < 0 || y1 < 0 || x0 > w || y0 > h) continue; // too small / off screen: no reliable corner patch
        const pw = Math.max(3, Math.round(bw * 0.12)), ph = Math.max(3, Math.round(bh * 0.12));
        let hits = 0; const detail = [];
        for (const [cx, cy] of [[x0 + 2, y0 + 2], [x1 - 2 - pw, y0 + 2], [x0 + 2, y1 - 2 - ph], [x1 - 2 - pw, y1 - 2 - ph]]) {
          let n = 0, ok = 0;
          for (let y = Math.round(cy); y < Math.round(cy) + ph; y++) for (let x = Math.round(cx); x < Math.round(cx) + pw; x++) {
            if (x < 0 || y < 0 || x >= w || y >= h) continue; n++; const i = (y * w + x) * 4;
            if (Math.abs(d[i] - T[0]) <= tol && Math.abs(d[i + 1] - T[1]) <= tol && Math.abs(d[i + 2] - T[2]) <= tol) ok++;
          }
          detail.push(n ? +(ok / n).toFixed(2) : -1); if (n >= 6 && ok / n >= 0.7) hits++;
        }
        if (hits >= 3) bad.push({ bbox: [Math.round(x0), Math.round(y0), Math.round(bw), Math.round(bh)], corners: detail });
      }
      return { bad, quads: quads.length };
    };
  });

const server = await createServer({ root: join(ROOT, "client"), server: { port: 0, host: "127.0.0.1" }, logLevel: "error" });
await server.listen();
const port = server.httpServer.address().port;
const browser = await chromium.launch({ args: process.env.GLFLAGS ? process.env.GLFLAGS.split(" ") : ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl", "--no-sandbox"] });
let failures = 0, frames = 0;
try {
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  page.on("pageerror", (e) => console.log("[pageerror]", e.message));
  page.on("console", (m) => { const t = m.text(); if (/THREE|WebGL: |shader|INVALID|texture/i.test(t) && !/GPU stall/.test(t)) console.log("[console]", t.slice(0, 200)); });
  await page.goto(`http://127.0.0.1:${port}/sandbox.html?floor=1&seed=7&shadows=${process.env.SHADOWS ?? "0"}${process.env.EXTRA ?? ""}`);
  await page.waitForFunction("window.__s", null, { timeout: 90000 });
  await page.waitForTimeout(800);

  // In-page detector. Every sprite quad has fully transparent corners (cornerA 0), so we project each visible sprite billboard to screen space, sample
  // small patches in its four corners and flag the sprite when >= 3 corners are a near-constant cream (#FFEBB0 +- TOL): that is the "solid opaque
  // rectangle" symptom (the alpha cut-out was lost). Legit pale sprites/haze/lit walls never fill the corners with constant cream.
  await install(page);
  if (SELFTEST) { // positive control: a sprite texture that went fully opaque cream, the detector must flag it
    await page.evaluate(() => { const s = window.__s, c = s.camera.position; s.setDemoEnts([{ id: "t0", archetype: "static_husk", scope: "shared", pos: [c.x, 0, c.z - 3], yaw: 0 }]); });
    await page.waitForTimeout(600);
    await page.evaluate(() => { for (const t of window.__s.entities.frames.get("static_husk")) { const g = t.image.getContext("2d"); g.globalCompositeOperation = "source-over"; g.fillStyle = "#ffebb0"; g.fillRect(0, 0, t.image.width, t.image.height); t.needsUpdate = true; } });
    await page.waitForTimeout(150);
  }

  const check = async (label) => {
    frames++;
    const quads = await page.evaluate(() => window.__quads());
    const png = (await page.screenshot()).toString("base64");
    const r = await page.evaluate(([p, q, tol]) => window.__rect(p, q, tol), [png, quads, 32]);
    if (r.bad.length) {
      failures++;
      console.log(`FAIL ${label}: ${r.bad.length}/${r.quads} sprite(s) render as a solid cream rectangle: ${JSON.stringify(r.bad.slice(0, 3))}`);
      if (SHOTS) { mkdirSync(OUT, { recursive: true }); writeFileSync(join(OUT, `sprite-rect-${failures}.png`), Buffer.from(png, "base64")); }
    }
    if (process.env.DEBUG) console.log("dbg", label, JSON.stringify(quads.map(q=>q.pts.map(p=>p.map(Math.round)).slice(0,2))), r.quads);
    return r;
  };
  const setLamp = (on) => page.evaluate((on) => { window.__s.renderer.lamp.setOn(on); }, on);
  const spawn = (archs, d, extra = {}) => page.evaluate(([archs, d, extra]) => {
    const s = window.__s, c = s.camera.position, n = archs.length;
    s.setDemoEnts(archs.map((a, i) => { const ang = n === 1 ? 0 : -0.5 + (i / (n - 1)) * 1.0; return { id: "t" + i, archetype: a, scope: "shared", pos: [c.x + Math.sin(ang) * d, 0, c.z - Math.cos(ang) * d], yaw: 0, ...extra }; }));
  }, [archs, d, extra]);
  const settle = (ms = 450) => page.waitForTimeout(ms);

  // headlamp state in the sandbox is driven by input.poll(); the Renderer lamp is overwritten each frame, so toggle through the input state.
  const lamp = (on) => page.evaluate((on) => { const i = window.__s.input; if (i.lamp !== undefined) i.lamp = on; window.__s.renderer.lamp.setOn(on); }, on);

  for (const palette of [true, false]) {
    await page.evaluate((p) => window.__s.renderer.setPalette(p), palette);
    for (const lampOn of [true, false]) {
      await lamp(lampOn);
      for (const d of DISTS) {
        for (const a of ARCHS) { await spawn([a], d); await settle(250); await check(`${a} d=${d} lamp=${lampOn} pal=${palette} single`); }
        await spawn(ARCHS, d); await settle(500); await check(`ALL d=${d} lamp=${lampOn} pal=${palette} group`);
      }
    }
  }
  // hit-flash / strike / stagger poses (pose canvases are built lazily and swapped into the material)
  await lamp(true);
  for (const anim of ["tell", "strike", "stagger", "jolt", "stalk", "emerge", "retreat"]) {
    for (const d of QUICK ? [3] : [3, 8]) { await spawn(ARCHS, d, { anim, hp: 5, maxHp: 10, staggered: anim === "stagger", tl: anim === "tell" ? 400 : 0 }); await settle(400); await check(`ALL anim=${anim} d=${d}`); }
  }
  // elite / apex mutations: ember seam, floor mark, haze and glint decals are extra billboards per monster
  for (const [el, mu] of [[1, 3], [2, 255]]) for (const d of [3, 8]) { await spawn(ARCHS, d, { el, mu, alert: 1, boss: el === 2 }); await settle(450); await check(`ALL mutated el=${el} d=${d}`); }
  // floor swaps: dispose + rebuild, then immediately view monsters again (stale/disposed textures, pooled materials)
  for (const f of QUICK ? [3] : [3, 5, 2]) {
    await page.evaluate((f) => window.__s.load(f), f); await settle(300);
    for (const d of [3, 8]) { await spawn(ARCHS, d); await settle(400); await check(`ALL after floor swap ${f} d=${d}`); }
    await page.evaluate(() => window.__s.entities.resetFloor()); await settle(200);
    await spawn(ARCHS, 4); await settle(400); await check(`ALL after resetFloor floor=${f}`);
  }
  // rapid frame churn: respawn every few frames so pooled sprite materials are reassigned while the GPU still holds older textures
  for (let i = 0; i < (QUICK ? 6 : 14); i++) { await spawn(ARCHS.slice(i % 3), 3 + (i % 4)); await page.waitForTimeout(60); await check(`churn ${i}`); }

  // cold boot: the sandbox loads with the monster already in view (first frame compiles the program and uploads the textures) — the intermittent case
  if (!QUICK) for (const a of ARCHS) for (const [vw, vh] of [[960, 540], [1280, 720]]) {
    const p2 = await browser.newPage({ viewport: { width: vw, height: vh } });
    await p2.goto(`http://127.0.0.1:${port}/sandbox.html?floor=1&seed=7&shadows=${process.env.SHADOWS ?? "0"}${process.env.EXTRA ?? ""}&demo=1&ent=${a}`);
    await p2.waitForFunction("window.__s", null, { timeout: 90000 }); await install(p2);
    for (const delay of [0, 100, 400, 1200]) {
      await p2.waitForTimeout(delay);
      const quads = await p2.evaluate(() => window.__quads()), png = (await p2.screenshot()).toString("base64");
      const r = await p2.evaluate(([pp, q, tol]) => window.__rect(pp, q, tol), [png, quads, 32]); frames++;
      if (r.bad.length) { failures++; console.log(`FAIL cold ${a} ${vw}x${vh} +${delay}ms: ${JSON.stringify(r.bad.slice(0, 2))}`); if (SHOTS) { mkdirSync(OUT, { recursive: true }); writeFileSync(join(OUT, `sprite-rect-${failures}.png`), Buffer.from(png, "base64")); } }
    }
    await p2.close();
  }
} finally { await browser.close(); await server.close(); }
if (!SELFTEST) console.log(failures ? `sprite-rect FAILED: ${failures}/${frames} frames had a solid cream rectangle` : `sprite-rect OK (${frames} frames, no solid cream rectangles)`);
if (SELFTEST) { console.log(failures ? "selftest OK: the detector flagged the deliberately broken sprite" : "selftest FAILED: detector missed a solid cream sprite"); process.exit(failures ? 0 : 1); }
process.exit(failures ? 1 : 0);
