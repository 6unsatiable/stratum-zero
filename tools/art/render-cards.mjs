// Composes docs/art/banner.png and docs/art/card-*.png (needs docs/art/enemy-*.png from render-enemies.mjs).
import { createServer } from "vite";
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");
const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(here, "../../docs/art");
const CARDS = [
  ["shadow_tall", "Shadow Person", "Private hallucination", "Don't stare. Lamp off.", "#8fb7c9"],
  ["eye_cluster", "Wall Watcher", "Private hallucination", "Break line of sight.", "#8fb7c9"],
  ["static_husk", "Static Husk", "Shared / physical", "Flare it. Heavy swing.", "#d9a441"],
  ["mimic", "The Mimic", "Shared / disguised", "Verify. Then strike.", "#d9a441"],
  ["whisperer", "Tunnel Whisperer", "Private hallucination", "Keep moving.", "#8fb7c9"],
  ["grinning_man", "The Grinner", "Shared / physical", "Group light. Flares.", "#d9a441"],
  ["spiral_hound", "Spiral Crawler", "Shared / physical", "Crouch. Stay quiet.", "#d9a441"],
  ["foreman", "The Foreman", "Shared / unkillable", "RUN to the lift.", "#c1352a"],
];
const server = await createServer({ root: here, server: { port: 5198, fs: { strict: false } }, logLevel: "error" });
await server.listen();
const browser = await chromium.launch({ args: ["--no-sandbox"] });
const page = await browser.newPage();
page.on("pageerror", (e) => console.log("[err]", e.message));
await page.goto("http://localhost:5198/cards.html"); await page.evaluate((o) => { window.ART = o; }, out);
const save = (name, url) => { writeFileSync(path.join(out, name), Buffer.from(url.split(",")[1], "base64")); console.log("wrote", name); };
save("banner.png", await page.evaluate("makeBanner()"));
for (const c of CARDS) save(`card-${c[0]}.png`, await page.evaluate((a) => makeCard(...a), c));
await browser.close(); await server.close();
