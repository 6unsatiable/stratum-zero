/**
 * Anonymous run stats, kept on this server only (DATA_DIR/run-stats.jsonl), to tune difficulty and see where people leave.
 * One line per miner per run. No names, ids, room codes, IPs or times of day: only the US Eastern date, so rows cannot be linked
 * to a person or to each other. Off until initRunStats() is called (server/index.ts, never in STRATUM_TEST), so tests never count.
 * Automated browsers (navigator.webdriver) are never recorded, nor is any run they are part of.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import { DATA_DIR, getVersion } from "./version";
import type { Player } from "../rooms/state";

export type RunEnd = "extract" | "wipe" | "quit" | "closed" | "lost";
export interface RunRow {
  d: string; v: string; end: RunEnd | "lobby"; device: "phone" | "desktop" | "unknown"; mins: number;
  mode?: string; squad?: number; start?: number; floor?: number; resumed?: boolean;
  weekly?: boolean;
  /** which run of this visit (1 = the first), whether it is this browser's first today, and whether it had played on an earlier day */
  nth?: number; firstToday?: boolean; back?: boolean;
  /** arrived by a shared link; on the first row after arriving only */
  via?: "invite" | "daily";
  /** set when the miner was down or dead as the run ended for them */
  cause?: string; deathFloor?: number;
}
type Visit = { back: boolean; ranToday: boolean; runs: number };
interface Arrival { device?: "phone" | "desktop"; auto?: boolean; visit?: Visit; via?: "invite" | "daily" }
interface Track {
  device: RunRow["device"]; auto: boolean; since: number; ran: boolean; closed: boolean; cause?: string; deathFloor?: number;
  visit?: Visit; via?: "invite" | "daily"; started: number;
  run?: { mode: string; squad: number; start: number; resumed: boolean; weekly: boolean; nth: number; at: number; test: boolean };
}

const MAX_ROWS = 20_000;
let file = "";
let rows: RunRow[] = [];
const tracks = new WeakMap<Player, Track>();

export function initRunStats(path = join(DATA_DIR, "run-stats.jsonl")): void {
  file = path;
  rows = [];
  try {
    const lines = readFileSync(file, "utf8").split("\n").filter(Boolean);
    for (const l of lines.slice(-MAX_ROWS)) { try { rows.push(JSON.parse(l) as RunRow); } catch { /* half-written line */ } }
    if (lines.length > MAX_ROWS) writeFileSync(file, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  } catch { /* no file yet */ }
}
export const runRows = (): readonly RunRow[] => rows;

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(Date.now());
const mins = (since: number) => Math.round((Date.now() - since) / 6000) / 10;

function write(row: RunRow): void {
  if (!file) return;
  rows.push(row);
  if (rows.length > MAX_ROWS) rows.shift();
  try { mkdirSync(dirname(file), { recursive: true }); appendFileSync(file, JSON.stringify(row) + "\n"); }
  catch (err) { console.warn("run stats not saved", err); } // warn, not error: a full disk must not flood the error tracker
}

export const runStats = {
  joined(p: Player, a: Arrival = {}): void {
    tracks.set(p, { device: a.device ?? "unknown", auto: a.auto === true, since: Date.now(), ran: false, closed: false, visit: a.visit, via: a.via, started: 0 });
  },
  started(players: Iterable<Player>, mode: string, floor: number, resumed: boolean, weekly = false): void {
    const squad = [...players];
    const test = squad.some((p) => tracks.get(p)?.auto);
    for (const p of squad) {
      const t = tracks.get(p);
      if (!t) continue;
      t.ran = true; t.cause = undefined; t.deathFloor = undefined;
      t.started++;
      t.run = { mode, squad: squad.length, start: floor, resumed, weekly, nth: t.started, at: Date.now(), test };
    }
  },
  /** the miner just took the hit that put them down (or killed them outright) */
  felled(p: Player, cause: string, floor: number): void {
    const t = tracks.get(p);
    if (t) { t.cause = cause; t.deathFloor = floor; }
  },
  /** the socket closed: 1001 is the browser saying the page was closed or left, anything else is a lost connection */
  dropped(p: Player, code: number): void { const t = tracks.get(p); if (t) t.closed = code === 1001; },
  reconnected(p: Player): void { const t = tracks.get(p); if (t) t.closed = false; },
  /** this miner's run is over, however it ended; a second call for the same run does nothing */
  ended(p: Player, end: "extract" | "wipe" | "quit" | "gone", floor: number): void {
    const t = tracks.get(p), run = t?.run;
    if (!t || !run) return;
    t.run = undefined;
    if (run.test) return;
    write({
      d: today(), v: getVersion().version, end: end === "gone" ? (t.closed ? "closed" : "lost") : end, device: t.device, mins: mins(run.at),
      mode: run.mode, squad: run.squad, start: run.start, floor, resumed: run.resumed || undefined, weekly: run.weekly || undefined,
      ...(t.visit ? { nth: t.visit.runs + run.nth, firstToday: run.nth === 1 && !t.visit.ranToday, back: t.visit.back } : {}), via: t.via,
      ...(p.state === "alive" ? {} : { cause: t.cause ?? "unknown", deathFloor: t.deathFloor ?? floor }),
    });
    t.via = undefined;
  },
  /** left the room without ever starting a run */
  leftLobby(p: Player): void {
    const t = tracks.get(p);
    if (!t || t.ran || t.auto) return;
    t.ran = true;
    write({ d: today(), v: getVersion().version, end: "lobby", device: t.device, mins: mins(t.since), back: t.visit?.back, via: t.via });
  },
};

// ───────────── Private results page ─────────────
// The page is an empty shell; the numbers need a key that only the owner has (kept in the link's #fragment, which browsers never send,
// then in localStorage). Only the key's SHA-256 is here. STATS_KEY_SHA256 overrides it.
const KEY_SHA256 = process.env.STATS_KEY_SHA256 ?? "1e17929a1239738ccbc1ddd1acf8783ec4becfbb31676d410d072e9e2949929c";

function keyOk(req: IncomingMessage): boolean {
  const got = String(req.headers.authorization ?? "").replace(/^Bearer /, "");
  const a = createHash("sha256").update(got).digest(), b = Buffer.from(KEY_SHA256, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

const esc = (s: unknown) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0) + "%";

function table(title: string, head: string[], body: unknown[][]): string {
  if (!body.length) return "";
  return `<h2>${esc(title)}</h2><table><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr>${body.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</table>`;
}
function count<T>(list: readonly T[], key: (x: T) => string): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const x of list) { const k = key(x); m.set(k, [...(m.get(k) ?? []), x]); }
  return [...m].sort((a, b) => b[1].length - a[1].length);
}
function comingBack(all: readonly RunRow[], runs: readonly RunRow[]): string {
  const people = runs.filter((r) => r.firstToday), back = people.filter((r) => r.back).length;
  const known = runs.filter((r) => r.nth !== undefined), visits = known.filter((r) => r.nth === 1).length;
  const daily = runs.filter((r) => r.mode === "daily");
  return table("Coming back", ["", "Count"], [
    ["Players per day, added up", people.length],
    ["...who had played on an earlier day", `${back} (${pct(back, people.length)})`],
    ["Runs per visit", visits ? (known.length / visits).toFixed(1) : "-"],
    ["Runs of today's mine", daily.filter((r) => !r.weekly).length],
    ["Weekly contract runs", daily.filter((r) => r.weekly).length],
    ["Joined by invite link", all.filter((r) => r.via === "invite").length],
    ["Joined by today's mine link", all.filter((r) => r.via === "daily").length],
  ]);
}
const END_LABEL: Record<RunEnd, string> = { extract: "Got out", wipe: "Wiped", quit: "Pressed leave", closed: "Closed the page", lost: "Lost connection" };

export function renderStats(all: readonly RunRow[]): string {
  const runs = all.filter((r) => r.end !== "lobby"), lobby = all.filter((r) => r.end === "lobby");
  if (!all.length) return "<p>No runs recorded yet.</p>";
  const died = runs.filter((r) => r.cause);
  const median = (l: readonly RunRow[]) => (l.length ? [...l].map((r) => r.mins).sort((a, b) => a - b)[Math.floor(l.length / 2)] : 0);
  const group = (title: string, key: (r: RunRow) => string) => table(title, [title, "Runs", "Got out", "Median floor"],
    count(runs, key).map(([k, l]) => [k, l.length, pct(l.filter((r) => r.end === "extract").length, l.length), [...l].map((r) => r.floor ?? 1).sort((a, b) => a - b)[Math.floor(l.length / 2)]]));
  const byFloor = count(runs, (r) => String(r.floor ?? 1)).sort((a, b) => +a[0] - +b[0]);
  return `<p><b>${runs.length}</b> player runs, median ${median(runs)} min. ${lobby.length} left the lobby without starting.</p>`
    + comingBack(all, runs)
    + table("How runs end", ["", "Runs", "Share", "Median min"], count(runs, (r) => END_LABEL[r.end as RunEnd]).map(([k, l]) => [k, l.length, pct(l.length, runs.length), median(l)]))
    + table("Where runs end", ["Floor", "Ended here", "Died", "Walked away", "Got out"], byFloor.map(([f, l]) => [f, l.length, l.filter((r) => r.end === "wipe").length, l.filter((r) => r.end === "quit" || r.end === "closed" || r.end === "lost").length, l.filter((r) => r.end === "extract").length]))
    + table("What put people down", ["Cause", "Times", "Share", "Usual floor"], count(died, (r) => r.cause!).map(([k, l]) => [k.replace(/_/g, " "), l.length, pct(l.length, died.length), count(l, (r) => String(r.deathFloor))[0]![0]]))
    + group("Squad size", (r) => String(r.squad))
    + group("Device", (r) => r.device)
    + group("Version", (r) => r.v);
}

const PAGE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Run stats</title>
<style>body{font:15px system-ui;background:#111;color:#ddd;margin:16px auto;max-width:640px;padding:0 12px}h2{font-size:16px;margin:22px 0 6px}table{width:100%;border-collapse:collapse}td,th{text-align:right;padding:5px 4px;border-bottom:1px solid #333}td:first-child,th:first-child{text-align:left}select,input,button{font:inherit;padding:6px}</style>
<h1>Run stats</h1><select id="days"><option value="0">All time</option><option value="1">Today</option><option value="7">Last 7 days</option></select><div id="out">Loading...</div>
<script>
const out=document.getElementById("out"),days=document.getElementById("days");
const h=new URLSearchParams(location.hash.slice(1)).get("key");
if(h){localStorage.setItem("sz-stats-key",h);history.replaceState(null,"",location.pathname)}
async function load(){const r=await fetch("stats/data?days="+days.value,{headers:{authorization:"Bearer "+(localStorage.getItem("sz-stats-key")||"")},cache:"no-store"});
out.innerHTML=r.ok?await r.text():r.status===401?"<p>This page is private. Open it with your stats link.</p>":"<p>Could not load ("+r.status+").</p>"}
days.onchange=load;load();
</script>`;

/** GET /api/stats (empty page) and /api/stats/data (needs the key). */
export function handleStatsRequest(req: IncomingMessage, res: ServerResponse): boolean {
  const url = new URL(req.url ?? "/", "http://x");
  if (req.method !== "GET" || (url.pathname !== "/api/stats" && url.pathname !== "/api/stats/data")) return false;
  const data = url.pathname.endsWith("/data");
  if (data && !keyOk(req)) { res.writeHead(401, { "cache-control": "no-store" }); res.end(); return true; }
  const days = Number(url.searchParams.get("days")) || 0;
  const from = days ? new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(Date.now() - (days - 1) * 86_400_000) : "";
  res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer" });
  res.end(data ? renderStats(rows.filter((r) => r.d >= from)) : PAGE);
  return true;
}
