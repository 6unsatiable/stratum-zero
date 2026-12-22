/**
 * "What did you see?" recap (plan v3 P1b #7): the log of things only ONE miner perceived this run.
 * The server records a PrivateSighting whenever a private hallucination is shown to its owner (RunMeta.sight),
 * and ships the list in run_end. Never sent mid-run, so it cannot leak a private sight to a living teammate.
 * Pure helpers shared by the server, the recap UI and Node tests. Format agreed with the director event log:
 * any system that shows a miner something nobody else can see calls `room.meta.sight(owner, kind, label)`.
 */
import { mulberry32 } from "./rng";

export type SightingKind = "entity" | "crate" | "voice" | "room" | "hud" | "chalk" | "other";

/** One private perception. `label` is a short noun phrase with an article: "a tall shadow", "a door". */
export interface PrivateSighting {
  tMs: number;
  floor: number;
  /** Player id of the only miner who perceived it. */
  playerId: string;
  /** Display name, resolved at record time so the recap survives a disconnect. */
  name: string;
  kind: SightingKind;
  label: string;
  /** The miner caught it as false (Reality Check, or they called it out). */
  caught?: boolean;
}

export const SIGHTING_RING = 160;
export const SIGHTINGS_SHOWN = 12;
const KIND_SCORE: Record<SightingKind, number> = { room: 6, entity: 5, crate: 4, voice: 4, hud: 3, chalk: 3, other: 1 };

export const SIGHTING_KINDS: readonly SightingKind[] = ["entity", "crate", "voice", "room", "hud", "chalk", "other"];

/** Clean a free-text label: strip control chars and markup, cap length, lowercase the first letter. */
export function cleanSightingLabel(raw: string): string {
  const s = String(raw ?? "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 40);
  return s ? s[0]!.toLowerCase() + s.slice(1) : "something";
}

/** Add a sighting to a ring buffer (mutates). Drops the oldest past SIGHTING_RING. Collapses an immediate repeat of the same thing. */
export function pushSighting(ring: PrivateSighting[], rec: PrivateSighting): void {
  const last = ring[ring.length - 1];
  if (last && last.playerId === rec.playerId && last.label === rec.label && rec.tMs - last.tMs < 4000) return;
  ring.push(rec);
  if (ring.length > SIGHTING_RING) ring.shift();
}

/** Best sightings to show: spread across miners, rarer kinds first, chronological. */
export function pickSightings(ring: readonly PrivateSighting[], max = SIGHTINGS_SHOWN): PrivateSighting[] {
  const perPlayer = new Map<string, number>();
  const told = new Set<string>(); // the same line twice reads as a glitch
  const ranked = [...ring].map((r, i) => ({ r, i })).sort((a, b) =>
    (KIND_SCORE[b.r.kind] - KIND_SCORE[a.r.kind]) || (a.r.tMs - b.r.tMs) || (a.i - b.i));
  const out: PrivateSighting[] = [];
  for (const { r } of ranked) {
    const n = perPlayer.get(r.playerId) ?? 0;
    if (told.has(`${r.playerId}|${r.label}`)) continue;
    told.add(`${r.playerId}|${r.label}`);
    if (n >= Math.ceil(max / 2) && ranked.length > max) continue;
    perPlayer.set(r.playerId, n + 1);
    out.push(r);
    if (out.length >= max) break;
  }
  return out.sort((a, b) => a.tMs - b.tMs);
}

/** "You saw a door. Nobody else did." for the viewer; third person for everyone else. */
export function sightingLine(r: PrivateSighting, viewerId: string, squadSize: number): string {
  const you = r.playerId === viewerId;
  const subj = you ? "You" : r.name;
  const nobody = squadSize <= 1 ? "It was never there." : you ? "Nobody else did." : "Nobody else did.";
  const verb = r.kind === "voice" ? "heard" : r.label.startsWith("hands ") ? "felt" : "saw";
  return `${subj} ${verb} ${r.label}. ${nobody}`;
}

/** The single best mismatch for the share card (deterministic per seed); null if nothing was logged. */
export function bestMismatch(ring: readonly PrivateSighting[], viewerId: string, seed: number): PrivateSighting | null {
  if (!ring.length) return null;
  const mine = ring.filter((r) => r.playerId === viewerId);
  const pool = (mine.length ? mine : [...ring]);
  const top = Math.max(...pool.map((r) => KIND_SCORE[r.kind] + (r.caught ? 0 : 1)));
  const best = pool.filter((r) => KIND_SCORE[r.kind] + (r.caught ? 0 : 1) === top);
  const rnd = mulberry32((seed ^ 0x51ab) >>> 0);
  return best[Math.floor(rnd() * best.length) % best.length] ?? null;
}

/** Plain-text share card body: the best mismatch line plus the join link. */
export function formatMismatchShare(line: string | null, floor: number, joinUrl: string): string {
  const head = line ?? "The mine showed me things.";
  return `STRATUM ZERO · Floor ${Math.max(1, Math.round(floor))}\n${head}\nWhat did you see? ${joinUrl}`;
}
