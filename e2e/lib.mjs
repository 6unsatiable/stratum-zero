// Shared plumbing for e2e/playthrough.mjs: stack launcher (game server + built client), Playwright, assertions.
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const OUT = join(ROOT, "e2e", "out");
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ───────────── fixed run seed + failure reporting ─────────────
/** Every e2e run uses one fixed run seed (override: STRATUM_SEED=n) so a failure reproduces; on a non-zero exit the seed and a rerun command are printed. */
export const SEED = process.env.STRATUM_SEED ? Number(process.env.STRATUM_SEED) >>> 0 : 424242;
process.on("exit", (code) => {
  if (!code) return;
  const script = process.argv[1] ? process.argv[1].replace(ROOT + "/", "") : "e2e/playthrough.mjs";
  const rest = [process.env.SHARD ? `SHARD=${process.env.SHARD}` : "", process.env.E2E_SOAK_MS ? `E2E_SOAK_MS=${process.env.E2E_SOAK_MS}` : ""].filter(Boolean).join(" ");
  console.error(`\n[seed] ${script} FAILED (exit ${code}) with run seed ${SEED}\n[seed] rerun: STRATUM_SEED=${SEED} ${rest ? rest + " " : ""}node ${script} ${process.argv.slice(2).join(" ")}`.trimEnd());
});

function resolvePlaywright() {
  const tries = [ROOT + "/", "/opt/node-tools/node_modules/", process.cwd() + "/"];
  for (const base of tries) {
    try { return createRequire(base)("playwright"); } catch { /* try next */ }
  }
  throw new Error("playwright not found (npm i -D playwright, or set NODE_PATH)");
}
export const { chromium } = resolvePlaywright();
// swiftshader flags make WebGL work on GPU-less CI machines.
export const BROWSER_ARGS = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"];

// ───────────── sharding ─────────────
/** SHARD=i/n (1-based, e.g. SHARD=2/3). Returns {i,n} or null when unset. */
export function parseShard(spec = process.env.SHARD) {
  if (!spec) return null;
  const m = /^(\d+)\/(\d+)$/.exec(String(spec).trim());
  if (!m || +m[1] < 1 || +m[2] < 1 || +m[1] > +m[2]) throw new Error(`bad SHARD "${spec}" (expected i/n with 1 <= i <= n, e.g. 2/3)`);
  return { i: +m[1], n: +m[2] };
}
/**
 * Deterministic partition of weighted items (greedy longest-first into the lightest bin), so every shard computes the same split
 * and the union of all shards is exactly the full list. Returns the items belonging to shard i, in their original order.
 */
export function shardItems(items, weightOf, shard) {
  if (!shard) return items;
  const bins = Array.from({ length: shard.n }, () => ({ w: 0, names: new Set() }));
  for (const it of [...items].sort((a, b) => weightOf(b) - weightOf(a) || String(a).localeCompare(String(b)))) {
    const bin = bins.reduce((m, b) => (b.w < m.w ? b : m));
    bin.w += weightOf(it); bin.names.add(it);
  }
  return items.filter((it) => bins[shard.i - 1].names.has(it));
}

function freePort() {
  return new Promise((res, rej) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); });
    s.on("error", rej);
  });
}

/** Start the authoritative server (STRATUM_TEST=1) and serve a fresh production build of the client with a /ws proxy. */
export async function startStack({ dist = process.env.E2E_DIST } = {}) {
  mkdirSync(OUT, { recursive: true });
  const serverPort = await freePort();
  const webPort = await freePort();
  // `node --import tsx` (no wrapper process) so killing the child really frees the port
  const srv = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
    cwd: ROOT, env: { ...process.env, PORT: String(serverPort), STRATUM_TEST: "1", STRATUM_SEED: String(SEED), ALLOWED_ORIGIN: "", DATA_DIR: mkdtempSync(join(tmpdir(), "stratum-e2e-data-")) }, stdio: ["ignore", "pipe", "pipe"],
  });
  let serverLog = "";
  srv.stdout.on("data", (d) => (serverLog += d));
  srv.stderr.on("data", (d) => (serverLog += d));
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(`http://127.0.0.1:${serverPort}/health`); if (r.ok) break; } catch { /* not up yet */ }
    await sleep(150);
    if (i === 99) throw new Error("server did not start:\n" + serverLog);
  }
  const vite = createRequire(join(ROOT, "client") + "/")("vite");
  let outDir = dist;
  let tmp = null;
  if (!outDir) {
    tmp = mkdtempSync(join(tmpdir(), "stratum-e2e-"));
    outDir = tmp;
    await vite.build({ root: join(ROOT, "client"), logLevel: "warn", build: { outDir, emptyOutDir: true } });
  }
  const web = await vite.preview({
    root: join(ROOT, "client"), configFile: false, logLevel: "warn", build: { outDir },
    preview: { port: webPort, host: "127.0.0.1", strictPort: true, proxy: { "/ws": { target: `ws://127.0.0.1:${serverPort}`, ws: true }, "/api": { target: `http://127.0.0.1:${serverPort}` } } },
  });
  const base = `http://127.0.0.1:${webPort}/`;
  const T = async (cmd, params = {}) => {
    const q = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
    const r = await fetch(`http://127.0.0.1:${serverPort}/__test/${cmd}?${q}`);
    return r.json();
  };
  return {
    serverPort, webPort, base, T, serverLog: () => serverLog,
    wsUrl: `ws://127.0.0.1:${serverPort}/ws`,
    apiUrl: `http://127.0.0.1:${serverPort}`,
    async stop() {
      try { await web.close(); } catch { /* ignore */ }
      srv.kill("SIGKILL");
      if (tmp) { try { rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ } }
    },
  };
}

// ───────────── assertions / reporting ─────────────
export const results = [];
export function check(name, ok, detail = "") {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "  PASS" : "  FAIL"}  ${name}${detail !== "" ? "  [" + detail + "]" : ""}`);
  return !!ok;
}
export function section(name) { console.log(`\n== ${name}`); }

// ───────────── browser helpers ─────────────
export async function newPage(browser, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, ...opts });
  const page = await ctx.newPage();
  page.errs = [];
  page.on("console", (m) => {
    const t = m.text();
    if (m.type() === "error" || m.type() === "warning") {
      if (/GPU stall|GL Driver|ReadPixels/.test(t)) return;
      page.errs.push(`${m.type()}: ${t}`);
    }
  });
  page.on("pageerror", (e) => page.errs.push("PAGEERROR " + e.message));
  return { ctx, page };
}

/** Evaluate an expression with `g` bound to window.__game. */
export const G = (page, expr) => page.evaluate(`(()=>{const g=window.__game;return ${expr}})()`);

export async function shot(page, name) {
  mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: join(OUT, name + ".png") });
}

export async function waitFor(page, expr, timeout = 20000, what = expr) {
  try { await page.waitForFunction(`(()=>{const g=window.__game;return !!(${expr})})()`, null, { timeout, polling: 100 }); return true; }
  catch { console.log(`    (timeout waiting for ${what})`); return false; }
}

/**
 * Open the game. By default onboarding is pre-dismissed (photosensitivity notice acknowledged, training done, hints off) and the
 * title menu is clicked through to the lobby, so scenarios that test gameplay start where they always did. Pass `{ fresh: true }`
 * to see a brand-new player's first launch instead.
 */
export async function openGame(page, base, qs = "", { fresh = false, account = null } = {}) {
  // `account` = result of registerAccount(): the page boots already signed in (otherwise Play goes through the guest choice)
  if (account) await page.addInitScript((a) => { try { localStorage.setItem("stratum-zero/account/v1", JSON.stringify({ token: a.sessionToken, username: a.username })); } catch { /* ignore */ } }, account);
  if (!fresh) {
    await page.addInitScript(() => {
      try { if (!localStorage.getItem("stratum-zero/prefs/v1")) localStorage.setItem("stratum-zero/prefs/v1", JSON.stringify({ photoAck: true, tutorialDone: true, hints: false })); } catch { /* ignore */ }
    });
  }
  await page.goto(base + qs);
  await waitFor(page, "g && g.mode==='hub'", 20000, "game boot");
  if (!fresh) {
    await waitFor(page, "g.shell", 5000, "shell");
    if (await page.locator("#menu-play").isVisible().catch(() => false)) { await page.click("#menu-play"); await sleep(120); await passAuthGate(page); }
  }
}

/** Create a real account through the HTTP API (the server allows 5 registrations / hour / IP: keep it to a handful per run). */
export async function registerAccount(S, username, password = "e2e-password-1") {
  const r = await fetch(`${S.apiUrl}/api/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, password }) });
  const j = await r.json();
  if (r.status !== 200) throw new Error(`register ${username}: ${r.status} ${JSON.stringify(j)}`);
  return { username: j.username, sessionToken: j.sessionToken, accountKey: j.accountKey, password };
}

/** Title entries beyond Play / Co-op / Settings / Help sit behind "More": open it before pressing one. */
export async function openExtras(page, { tap = false } = {}) {
  if (await page.locator("#menu-training").isVisible().catch(() => false)) return;
  if (tap) await page.tap("#menu-more"); else await page.click("#menu-more");
}

/** If the account gate shows (Play pressed while signed out), continue as a guest. No-op when already signed in. */
export async function passAuthGate(page, { timeout = 1500 } = {}) {
  try { await page.waitForSelector(".auth:not(.hidden)", { timeout }); } catch { return false; }
  await page.click(".authguest button:has-text('Continue as guest')");
  await page.click(".authguest button:has-text('Play as guest anyway')");
  await sleep(150);
  return true;
}

/** Click through the title menu if it is showing (after a reload the game boots to the title again). */
export async function skipTitle(page) {
  if (await page.locator("#menu-play").isVisible().catch(() => false)) { await page.click("#menu-play"); await sleep(150); await passAuthGate(page); }
}

export async function soloRun(page) {
  await page.click("text=Solo Descent");
  await waitFor(page, "g.mode==='run' && g.snap && g.fm", 30000, "solo run start");
  await waitFor(page, "!g.shell.screens.isActive", 8000, "loading screen to clear");
  await sleep(300);
  return G(page, "g.roomCode");
}

export const self = (page) => G(page, "g.snap ? g.snap.self : null");
export const dbg = (page) => G(page, "g.debugInfo()");
