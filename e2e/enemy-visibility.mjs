// Horror pass P1a regression: each enemy at 5, 12 and 25 m must follow the distance curve (clear near, nearly gone far).
// Boots the client sandbox, spawns one enemy per distance, checks the sprite's material brightness falls with range and saves e2e/out/vis-*.png.
// Usage: node e2e/enemy-visibility.mjs   (exit 0 = pass)
import { createServer } from "vite";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "e2e", "out"); mkdirSync(OUT, { recursive: true });
const { chromium } = (() => { for (const b of [ROOT + "/", "/opt/node-tools/", process.cwd() + "/"]) { try { return createRequire(b)("playwright"); } catch { /* next */ } } throw new Error("playwright not found"); })();
const ARCHS = (process.env.ARCHS ?? "shadow_tall,static_husk,grinning_man").split(",");
const server = await createServer({ root: join(ROOT, "client"), server: { port: 0, host: "127.0.0.1" }, logLevel: "error" });
await server.listen();
const port = server.httpServer.address().port;
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl", "--no-sandbox"] });
let fail = 0;
try {
  for (const a of ARCHS) {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 } }); // fresh page per enemy: the previous one's death ghost must not pollute the reading
    await page.goto(`http://127.0.0.1:${port}/sandbox.html?floor=1&seed=7&shadows=0`);
    await page.waitForFunction("window.__s", null, { timeout: 90000 });
    await page.waitForTimeout(800);
    const dir = await page.evaluate((n) => window.__s.placeOnRun(n), Number(process.env.RUN ?? 7)); // a straight open run so the enemy is actually in view at 25 m
    if (!dir) { console.log("FAIL no straight run found"); fail++; await page.close(); continue; }
    await page.waitForTimeout(400);
    const lum = {};
    for (const d of [5, 12, 25]) {
      await page.evaluate(([a, d, dir]) => { const s = window.__s, c = s.camera.position; s.setDemoEnts([{ id: "t0", archetype: a, scope: "shared", pos: [c.x + dir[0] * d, 0, c.z + dir[1] * d], yaw: 0 }]); }, [a, d, dir]);
      await page.waitForTimeout(500);
      lum[d] = await page.evaluate(() => { let best = 0; window.__s.entities.group.traverse((m) => { const mat = m.material; if (m.isMesh && m.visible && mat && mat.isMeshLambertMaterial) best = Math.max(best, mat.color.r + mat.color.g + mat.color.b); }); return best; });
      await page.screenshot({ path: join(OUT, `vis-${a}-${d}m.png`) });
    }
    const ok = lum[5] > lum[12] && lum[12] > lum[25] && lum[25] < lum[5] * 0.15;
    console.log(`${ok ? "ok  " : "FAIL"} ${a}: body brightness 5m=${lum[5].toFixed(2)} 12m=${lum[12].toFixed(2)} 25m=${lum[25].toFixed(2)}`);
    if (!ok) fail++;
    await page.close();
  }
} finally { await browser.close(); await server.close(); }
console.log(fail ? `enemy-visibility FAILED (${fail})` : "enemy-visibility OK (screenshots in e2e/out/vis-*.png)");
process.exit(fail ? 1 : 0);
