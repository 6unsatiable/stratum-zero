#!/usr/bin/env node
// Runs the e2e suite as concurrent shards. Each shard is its own `node e2e/playthrough.mjs` with SHARD=i/n, so each gets its
// own server (random free port), client preview (random free port) and temp DATA_DIR. The client is built ONCE and shared.
//   npm run test:e2e:parallel                 SHARDS defaults to min(3, cpus-1)
//   SHARDS=4 npm run test:e2e:parallel
//   E2E_FEATURES=0 ...                        skip e2e/features.mjs (it runs as one extra concurrent job by default)
// Output of each job goes to e2e/out/<job>.log; a one-line summary per job and a total are printed. Exit 1 if any job failed.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { cpus, tmpdir } from "node:os";
import { mkdirSync, mkdtempSync, createWriteStream, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "e2e", "out");
const n = Math.max(1, Number(process.env.SHARDS) || Math.min(3, Math.max(1, cpus().length - 1)));
const t0 = Date.now();
mkdirSync(OUT, { recursive: true });

const vite = createRequire(join(ROOT, "client") + "/")("vite");
const dist = mkdtempSync(join(tmpdir(), "stratum-e2e-dist-"));
await vite.build({ root: join(ROOT, "client"), logLevel: "warn", build: { outDir: dist, emptyOutDir: true } });
console.log(`client built once (${Math.round((Date.now() - t0) / 1000)}s); running ${n} playthrough shard(s)${process.env.E2E_FEATURES === "0" ? "" : " + features"} concurrently`);

const jobs = [];
for (let i = 1; i <= n; i++) jobs.push({ name: `playthrough-${i}of${n}`, args: ["e2e/playthrough.mjs", ...process.argv.slice(2)], env: { SHARD: `${i}/${n}` } });
if (process.env.E2E_FEATURES !== "0") jobs.push({ name: "features", args: ["e2e/features.mjs"], env: {} });

const run = (job) => new Promise((res) => {
  const log = createWriteStream(join(OUT, job.name + ".log"));
  const p = spawn(process.execPath, job.args, { cwd: ROOT, env: { ...process.env, E2E_DIST: dist, ...job.env }, stdio: ["ignore", "pipe", "pipe"] });
  p.stdout.pipe(log, { end: false }); p.stderr.pipe(log, { end: false });
  p.on("close", (code) => { log.end(); res({ ...job, code }); });
});
const done = await Promise.all(jobs.map(run));
rmSync(dist, { recursive: true, force: true });

let pass = 0, total = 0, bad = 0;
for (const j of done) {
  const text = readFileSync(join(OUT, j.name + ".log"), "utf8");
  const m = /(\d+)\/(\d+) checks passed/.exec(text);
  const p = m ? +m[1] : 0, t = m ? +m[2] : 0;
  pass += p; total += t;
  const ok = j.code === 0 && m && p === t;
  if (!ok) bad++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${j.name.padEnd(20)} ${m ? `${p}/${t}` : "no summary"} (exit ${j.code})  log: e2e/out/${j.name}.log`);
  if (!ok) console.log(text.split("\n").filter((l) => /FAIL/.test(l)).slice(0, 10).join("\n"));
}
console.log(`\n${pass}/${total} checks passed across ${done.length} jobs in ${Math.round((Date.now() - t0) / 1000)}s`);
process.exit(bad ? 1 : 0);
