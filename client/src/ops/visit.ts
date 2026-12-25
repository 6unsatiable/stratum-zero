/**
 * What this browser knows about its own visits, for the anonymous run stats. Nothing here identifies anyone: no id is made, and only
 * three plain facts (played on an earlier day, already had a run today, runs so far this visit) plus "came by link" are sent.
 */
import type { ClientMsg } from "@stratum/shared";

type Join = Extract<ClientMsg, { t: "join" }>;
const KEY = "stratum-zero/visits/v1", RUNS = "stratum-zero/visit-runs", SEED = "stratum-zero/visit-seed";
// read at load: these parameters are stripped from the address early in startup. ?daily= is the "beat my floor" link; its values are not read.
const params = new URLSearchParams(typeof location === "undefined" ? "" : location.search);
let via: Join["via"] = params.has("daily") ? "daily" : params.has("join") ? "invite" : undefined;

const today = () => new Date().toLocaleDateString("en-CA");
function saved(): { first: string; ran?: string } {
  const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as { first?: unknown; ran?: unknown } | null;
  if (s && typeof s === "object" && typeof s.first === "string" && s.first) {
    return typeof s.ran === "string" ? { first: s.first, ran: s.ran } : { first: s.first };
  }
  const fresh = { first: today() };
  localStorage.setItem(KEY, JSON.stringify(fresh));
  return fresh;
}

export function visitFacts(): Pick<Join, "visit" | "via"> {
  const link = via;
  via = undefined; // one arrival counts once, however many rooms follow
  try {
    const s = saved();
    return { via: link, visit: { back: s.first < today(), ranToday: s.ran === today(), runs: Number(sessionStorage.getItem(RUNS)) || 0 } };
  } catch { return { via: link }; } // storage blocked: not counted
}

/** A run just appeared on screen. `seed` stops a reload mid-floor from counting twice. */
export function noteRun(seed: number): void {
  try {
    if (sessionStorage.getItem(SEED) === String(seed)) return;
    localStorage.setItem(KEY, JSON.stringify({ ...saved(), ran: today() }));
    sessionStorage.setItem(RUNS, String((Number(sessionStorage.getItem(RUNS)) || 0) + 1));
    sessionStorage.setItem(SEED, String(seed));
  } catch { /* storage blocked */ }
}
