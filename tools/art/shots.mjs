// In-game screenshots via client/sandbox.html and the real game. Needs `npm run dev` running (client :5173, server :8080).
// Usage: NODE_PATH=<playwright> node tools/art/shots.mjs [name...]
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../docs/art");
const B = "http://localhost:5173";
const SW = ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--no-sandbox", "--ignore-gpu-blocklist"];
const sbx = (q) => `${B}/sandbox.html?${q}`;
export const SHOTS = {
  "biome-timber": { url: sbx("floor=1&seed=7&tp=12,7,0&item=rusty_revolver&luc=85"), wait: 2500 },
  "biome-seepage": { url: sbx("floor=3&seed=7&tp=7,11,0&item=pickaxe&luc=70"), wait: 2500 },
  "biome-basalt": { url: sbx("floor=5&seed=7&tp=3,18,-1.5708&item=rusty_revolver&luc=60"), wait: 2500 },
  "biome-scribble": { url: sbx("floor=7&seed=7&tp=3,19,-1.5708&item=pickaxe&luc=35"), wait: 2500 },
  "freight-elevator": { url: sbx("floor=2&seed=7&at=exit&item=road_flare"), wait: 2500 },
  "ingame-shadow": { url: sbx("floor=3&seed=7&demo=1&ent=shadow_tall&cam=16,55.5,0&luc=30&item=road_flare"), wait: 2500 },
  "ingame-husk": { url: sbx("floor=5&seed=7&demo=1&ent=static_husk&cam=64,11.5,0&item=rusty_revolver"), wait: 2500 },
  "ingame-grinner": { url: sbx("floor=1&seed=7&demo=1&ent=grinning_man&cam=28,19.5,0&item=road_flare"), wait: 2500 },
};
const want = process.argv.slice(2);
const browser = await chromium.launch({ args: SW });
for (const [name, s] of Object.entries(SHOTS)) {
  if (want.length && !want.includes(name)) continue;
  const ctx = await browser.newContext({ viewport: s.viewport ?? { width: 1280, height: 720 }, deviceScaleFactor: 1, hasTouch: !!s.touch, isMobile: !!s.touch });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("[err]", name, e.message));
  await page.goto(s.url); await page.waitForTimeout(s.wait ?? 2500);
  if (s.after) await s.after(page);
  await page.evaluate(() => { const d = document.getElementById("dbg"); if (d) d.style.display = "none"; });
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log("shot", name); await ctx.close();
}
await browser.close();
