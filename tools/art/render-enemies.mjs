// Renders each enemy's procedural canvas sprite (client/src/world/entityVisuals.ts) to transparent PNGs.
// Usage: node tools/art/render-enemies.mjs   (needs playwright + vite; writes docs/art/enemy-*.png)
import { createServer } from "vite";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(here, "../../docs/art");
const FRAME = { shadow_tall: 2, eye_cluster: 1, static_husk: 2, mimic: 1, whisperer: 0, grinning_man: 1, spiral_hound: 2, foreman: 1 };
const server = await createServer({ root: here, server: { port: 5199 }, logLevel: "error" });
await server.listen();
const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--no-sandbox"] });
const page = await browser.newPage();
page.on("console", (m) => console.log("[page]", m.text())); page.on("pageerror", (e) => console.log("[err]", e.message));
await page.goto("http://localhost:5199/enemies.html");
await page.waitForFunction("window.__done", null, { timeout: 30000 });
const frames = await page.evaluate("window.__frames");
const scale = 4;
await page.setContent("<canvas id=c></canvas>");
for (const [a, list] of Object.entries(frames)) {
  const fi = FRAME[a] ?? 0;
  const png = await page.evaluate(async ([src, s]) => {
    const img = new Image(); img.src = src; await img.decode();
    const c = document.getElementById("c"); c.width = img.width * s; c.height = img.height * s;
    const g = c.getContext("2d"); g.imageSmoothingEnabled = false; g.clearRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height); return c.toDataURL("image/png");
  }, [list[fi], scale]);
  writeFileSync(path.join(out, `enemy-${a}.png`), Buffer.from(png.split(",")[1], "base64"));
  console.log("wrote", a);
}
await browser.close(); await server.close();
