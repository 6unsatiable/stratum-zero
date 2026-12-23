import { ENEMY_STATS, type EnemyId, type InventorySlot, type ServerMsg } from "@stratum/shared";
import { journal } from "./journal";
import { BEAST_BY_ID } from "./lore";

type Snap = Extract<ServerMsg, { t: "snapshot" }>;
type Fx = Extract<ServerMsg, { t: "fx" }>;

export interface Cause { kind: "entity" | "phantom" | "bleed" | "collapse" | "unknown"; id?: EnemyId; label: string }
export interface PlayerStat { id: string; name: string; self: boolean; state: "alive" | "down" | "dead"; distance: number; downs: number }
export interface RunSummary {
  durationMs: number; floorsReached: number; lootCount: number; lootValue: number; lostItems: InventorySlot[];
  killedBy: Cause | null; lucidityLoss: Array<{ cause: string; amount: number }>; lowestLucidity: number; players: PlayerStat[];
  downs: number; collapsed: boolean; foremanSeen: boolean;
  /** Truth Dividend (server RunStats, known at run end): fakes shown to me / fakes I helped dissolve / dissolved for teammates */
  fakesTotal?: number; fakesSpotted?: number; anchored?: number;
}

const LUC_LABEL: Record<string, string> = {
  darkness: "Darkness (headlamp off)", gunfire: "Firing a loud weapon", crate: "A false loot crate", phantom: "Phantom strikes", relic: "The Obsidian Eye relic",
  mine: "The mine itself", shadow_tall: "Staring at a Shadow Person", eye_cluster: "A Wall Watcher's gaze", whisperer: "The Tunnel Whisperer",
};
const PRIVATE_DRAIN: EnemyId[] = ["shadow_tall", "eye_cluster", "whisperer"];

/**
 * Passive observer of the message stream: gathers what the recap, scoreboard and journal need without touching game logic.
 * All inputs are things the client legitimately knows (own snapshot, messages it received), so it leaks nothing.
 */
export class RunTracker {
  private t0 = performance.now();
  private selfId = "";
  private names = new Map<string, string>();
  private lastLuc = 100; private lowest = 100;
  private lucLoss = new Map<string, number>();
  private lastFireAt = -1e9; private lastShriekAt = -1e9;
  private lastHurt: { at: number; phantom: boolean; bleed: boolean; dmg: number } | null = null;
  private near: { at: number; id: EnemyId; scope: string } | null = null;
  private lastState: "alive" | "down" | "dead" = "alive";
  private downCause: Cause | null = null;
  killedBy: Cause | null = null;
  private seenEnt = new Set<string>();
  private players = new Map<string, PlayerStat & { last?: [number, number]; lastState: "alive" | "down" | "dead" }>();
  private selfLast: [number, number] | null = null;
  private selfDist = 0; private selfDowns = 0;
  private lootCount = 0; private lootValue = 0;
  private lastPack: InventorySlot[] = [];
  private maxFloor = 1;
  private collapsed = false; private foreman = false;
  private lastSnapAt = 0;

  reset(selfId: string) {
    Object.assign(this, new RunTracker());
    this.selfId = selfId; this.t0 = performance.now();
  }
  setSelf(id: string) { this.selfId = id; }
  setNames(m: Map<string, string>) { this.names = m; }
  noteFire() { this.lastFireAt = performance.now(); }
  get elapsed() { return performance.now() - this.t0; }
  get wasCollapsed() { return this.collapsed; }

  onFloor(floor: number) { this.maxFloor = Math.max(this.maxFloor, floor); if (floor >= 3) journal.setProgress("c_floor_3", floor); if (floor >= 7) journal.setProgress("c_floor_7", floor); }

  onFx(m: Fx, selfPos: [number, number] | null) {
    const now = performance.now();
    if (m.kind === "hurt") this.lastHurt = { at: now, phantom: m.text === "phantom", bleed: m.text === "bleed", dmg: m.value ?? 0 };
    else if (m.kind === "static_shriek") { this.lastShriekAt = now; journal.award("c_fake_crate"); }
    else if (m.kind === "foreman_roar") { this.foreman = true; journal.award("c_foreman"); }
    else if (m.kind === "banked") journal.award("c_first_bank");
    else if (m.kind === "pickup") {
      this.lootCount++; this.lootValue += m.value ?? 0; journal.award("c_first_loot");
      if (m.text && /mine log/i.test(m.text)) journal.unlockLog();
    } else if (m.kind === "revive" && m.pos && selfPos && Math.hypot(m.pos[0] - selfPos[0], m.pos[2] - selfPos[1]) < 1.5 && m.text !== "healed") journal.award("c_revived");
    else if (m.kind === "dust_pop" || m.kind === "shatter") { if (m.text === "spread") journal.award("c_contagion"); }
  }

  private serverStats: { fakesTotal?: number; fakesSpotted?: number; anchored?: number } = {};
  /** run_end carries my RunStats: keep the Truth Dividend counters for the recap. */
  noteRunStats(s?: { fakesTotal?: number; fakesSpotted?: number; anchored?: number }) { if (s) this.serverStats = { fakesTotal: s.fakesTotal, fakesSpotted: s.fakesSpotted, anchored: s.anchored }; }

  onReality(outcome: "real" | "dissolved" | "spread") {
    if (outcome === "dissolved") journal.award("c_shatter");
    if (outcome === "spread") journal.award("c_contagion");
  }

  onSnapshot(s: Snap, headlampOn: boolean) {
    const now = performance.now();
    this.lastSnapAt = now;
    const self = s.self;
    this.lastPack = s.self.pack.map((p) => ({ ...p }));
    if (s.collapse <= 0) this.collapsed = true;
    const sp: [number, number] = [self.pos[0], self.pos[2]];
    if (this.selfLast) { const d = Math.hypot(sp[0] - this.selfLast[0], sp[1] - this.selfLast[1]); if (d < 5) this.selfDist += d; }
    this.selfLast = sp;

    // creatures: journal discovery + nearest damaging thing
    let nearest: { d: number; id: EnemyId; scope: string } | null = null;
    let drainer: EnemyId | null = null, drainD = 99;
    for (const e of s.entities) {
      if (!this.seenEnt.has(e.id)) { this.seenEnt.add(e.id); journal.noteSeen(e.archetype, this.maxFloor); if (e.archetype === "foreman") { this.foreman = true; } }
      const d = Math.hypot(e.pos[0] - sp[0], e.pos[2] - sp[1]);
      if (ENEMY_STATS[e.archetype].dmg > 0 && (!nearest || d < nearest.d)) nearest = { d, id: e.archetype, scope: e.scope };
      if (PRIVATE_DRAIN.includes(e.archetype) && d < 14 && d < drainD) { drainD = d; drainer = e.archetype; }
    }
    if (nearest && nearest.d < 6) this.near = { at: now, id: nearest.id, scope: nearest.scope };

    // lucidity bookkeeping
    const luc = self.lucidity; this.lowest = Math.min(this.lowest, luc);
    const loss = this.lastLuc - luc;
    if (loss > 0.04 && self.state === "alive") {
      let cause = "mine";
      if (now - this.lastShriekAt < 1800) cause = "crate";
      else if (now - this.lastFireAt < 1500) cause = "gunfire";
      else if (this.lastHurt && this.lastHurt.phantom && now - this.lastHurt.at < 1500) cause = "phantom";
      else if (drainer) cause = drainer;
      else if (self.pack.some((p) => p.itemId === "obsidian_eye") && headlampOn) cause = "relic";
      else if (!headlampOn) cause = "darkness";
      this.lucLoss.set(cause, (this.lucLoss.get(cause) ?? 0) + loss);
    }
    this.lastLuc = luc;

    // squad
    for (const p of s.players) {
      let rec = this.players.get(p.id);
      if (!rec) { rec = { id: p.id, name: this.names.get(p.id) ?? "Miner", self: false, state: p.state, distance: 0, downs: 0, lastState: p.state }; this.players.set(p.id, rec); }
      if (rec.last) { const d = Math.hypot(p.pos[0] - rec.last[0], p.pos[2] - rec.last[1]); if (d < 5) rec.distance += d; }
      rec.last = [p.pos[0], p.pos[2]];
      if (p.state === "down" && rec.lastState !== "down") rec.downs++;
      rec.state = rec.lastState = p.state;
      rec.name = this.names.get(p.id) ?? rec.name;
    }

    // own transitions: remember what put us down / killed us
    if (self.state !== this.lastState) {
      if (self.state === "down") { this.selfDowns++; this.downCause = this.blame(now); }
      if (self.state === "dead") this.killedBy = this.downCause && this.downCause.kind !== "unknown" ? this.downCause : this.blame(now);
      this.lastState = self.state;
    }
  }

  private blame(now: number): Cause {
    const h = this.lastHurt;
    if (h && now - h.at < 4000) {
      if (h.phantom) return { kind: "phantom", label: "A phantom only you could see" };
      if (this.near && now - this.near.at < 3000) {
        const b = BEAST_BY_ID.get(this.near.id);
        return { kind: "entity", id: this.near.id, label: b ? `${b.name}${this.near.scope === "private" ? " (hallucination)" : ""}` : this.near.id };
      }
      if (h.bleed) return { kind: "bleed", label: "Bleeding out" };
    }
    if (this.collapsed) return { kind: "collapse", label: "The collapse" };
    if (h?.bleed) return { kind: "bleed", label: "Bleeding out" };
    return { kind: "unknown", label: "The mine" };
  }

  /** Called when the run ends or the local player dies; builds the data the recap shows. */
  summary(selfState: "alive" | "down" | "dead", reason: "extract" | "wipe" | "running" = "running"): RunSummary {
    const players: PlayerStat[] = [
      { id: this.selfId, name: this.names.get(this.selfId) ?? "You", self: true, state: selfState, distance: this.selfDist, downs: this.selfDowns },
      ...[...this.players.values()].map(({ last: _l, lastState: _s, ...p }) => p),
    ];
    // a squad wipe can end the run while you are still down, bleeding: what downed you is what killed you
    if (!this.killedBy && (selfState === "dead" || (reason === "wipe" && selfState !== "alive"))) this.killedBy = this.downCause && this.downCause.kind !== "unknown" ? this.downCause : this.blame(performance.now());
    if (!this.killedBy && reason === "wipe") this.killedBy = this.blame(performance.now());
    const lucidityLoss = [...this.lucLoss.entries()].map(([k, v]) => ({ cause: LUC_LABEL[k] ?? k, amount: v })).sort((a, b) => b.amount - a.amount);
    return {
      durationMs: this.elapsed, floorsReached: this.maxFloor, lootCount: this.lootCount, lootValue: this.lootValue,
      lostItems: this.lastPack, killedBy: this.killedBy, lucidityLoss, lowestLucidity: Math.round(this.lowest), players,
      downs: this.selfDowns, collapsed: this.collapsed, foremanSeen: this.foreman,
      fakesTotal: this.serverStats.fakesTotal, fakesSpotted: this.serverStats.fakesSpotted, anchored: this.serverStats.anchored,
    };
  }
  /** milliseconds since we last heard a snapshot (connection quality input) */
  snapAge() { return this.lastSnapAt ? performance.now() - this.lastSnapAt : 0; }
}
