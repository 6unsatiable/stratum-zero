#!/usr/bin/env node
/**
 * Friction budget (plan v3 P1c #10): fail when the first-load download grows past budget.
 * Run after `npm run build -w client`. Measures what index.html pulls in (JS, CSS, modulepreload) gzipped,
 * plus the size of client/dist without the on-demand models. Override limits with BUDGET_INITIAL_GZ_KB / BUDGET_DIST_KB.
 * Why: a friend opening a join link on a mid phone should reach the lobby in under 10 s; bytes are the part we control.
 */
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "client", "dist");
const INITIAL_GZ_KB = Number(process.env.BUDGET_INITIAL_GZ_KB ?? 540);
const DIST_KB = Number(process.env.BUDGET_DIST_KB ?? 6144);

if (!existsSync(join(root, "index.html"))) { console.error("budget: client/dist missing, run `npm run build -w client` first"); process.exit(2); }

const html = readFileSync(join(root, "index.html"), "utf8");
const refs = new Set([...html.matchAll(/(?:src|href)="\/?([^"#?]+\.(?:js|css|woff2?))"/g)].map((m) => m[1]));
let initialGz = 0;
const rows = [];
for (const rel of refs) {
  const f = join(root, rel);
  if (!existsSync(f)) continue;
  const raw = readFileSync(f), gz = gzipSync(raw).length;
  initialGz += gz; rows.push([rel, raw.length, gz]);
}
const sizeOf = (d) => readdirSync(d).reduce((n, name) => { const p = join(d, name); const s = statSync(p); return n + (s.isDirectory() ? sizeOf(p) : s.size); }, 0);
// models/ is fetched per floor, never on first load, and has its own budget (validate-monsters.mjs)
const distKb = (sizeOf(root) - (existsSync(join(root, "models")) ? sizeOf(join(root, "models")) : 0)) / 1024;
for (const [rel, raw, gz] of rows) console.log(`  ${rel.padEnd(34)} ${(raw / 1024).toFixed(0).padStart(6)} KB  gz ${(gz / 1024).toFixed(0).padStart(5)} KB`);
const initialKb = initialGz / 1024;
console.log(`initial load (gz): ${initialKb.toFixed(0)} KB / ${INITIAL_GZ_KB} KB    dist total: ${distKb.toFixed(0)} KB / ${DIST_KB} KB`);
let bad = false;
if (rows.length === 0) { console.error("budget: index.html references no JS/CSS; parse failed"); bad = true; }
if (initialKb > INITIAL_GZ_KB) { console.error(`budget FAIL: initial gzip load ${initialKb.toFixed(0)} KB exceeds ${INITIAL_GZ_KB} KB`); bad = true; }
if (distKb > DIST_KB) { console.error(`budget FAIL: dist ${distKb.toFixed(0)} KB exceeds ${DIST_KB} KB`); bad = true; }
process.exit(bad ? 1 : 0);
