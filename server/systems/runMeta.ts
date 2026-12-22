import {
  ACHIEVEMENTS, TICK_MS, TESTIMONY_RING, emptyProfile, evaluateAchievements, metricOf, pickContracts, pickHighlights, statMetric, superlatives,
  cleanSightingLabel, pickSightings, pushSighting,
  type ContractView, type EnemyId, type RunMode, type RunStats, type SightingKind, type PrivateSighting, type Superlative, type TestimonyEntry,
} from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import { beginRunStats, type Player } from "../rooms/state";
import type { Enemy } from "./enemyAI";
import { gazeAngle, DEG } from "./perception";

/**
 * Per-run meta tracking: stats, bestiary sightings/kills and mid-run achievements. Pure data goes out through
 * RunStats (shared/achievements.ts); persistence is the accounts branch's job via applyRunResult(profile, stats).
 */
interface ActiveContract { view: ContractView; base: number; done: boolean; lastProgress: number }

export class RunMeta {
  constructor(private readonly room: GameRoom) {}
  /** Testimony ring buffer (<=120). Only ever leaves the server inside run_end. */
  readonly log: TestimonyEntry[] = [];
  /** "What did you see?" log: private perceptions, per owner. Only leaves the server inside run_end (shared/sightings.ts). */
  readonly privateSights: PrivateSighting[] = [];
  contracts: ActiveContract[] = [];
  private lastState = new Map<string, string>();
  /** player id -> "arch:mut" already reported (one bestiary `mut` message per player/arch/mutation) */
  private mutSent = new Map<string, Set<string>>();
  private runMs = 0;

  startRun(mode: RunMode, dailyId?: string): void {
    this.log.length = 0; this.privateSights.length = 0; this.lastState.clear(); this.runMs = 0; this.contracts = []; this.mutSent.clear();
    for (const p of this.room.players.values()) { beginRunStats(p, mode, dailyId); p.stats.tier = this.room.tier; }
  }

  floorReached(floor: number): void {
    for (const p of this.room.players.values()) p.stats.floorReached = Math.max(p.stats.floorReached, floor);
    if (floor > 1) this.note("floor", `The squad reached floor ${floor}.`, 6);
    this.startContracts(floor);
  }

  /** Append a Testimony event. `score` ranks it for the highlight reel. */
  note(kind: string, text: string, score: number, playerId?: string): void {
    this.log.push({ tMs: Math.round(this.runMs), floor: this.room.floor, kind, text, playerId, score });
    if (this.log.length > TESTIMONY_RING) this.log.shift();
  }

  private squadSum(metric: Parameters<typeof statMetric>[1]): number {
    let n = 0;
    for (const p of this.room.players.values()) n += statMetric(p.stats, metric);
    return n;
  }

  startContracts(floor: number): void {
    const room = this.room;
    this.contracts = pickContracts(room.runSeed, floor).map((view) => ({ view, base: this.squadSum(metricOf(view.id)!), done: false, lastProgress: -1 }));
  }
  contractViews(): ContractView[] { return this.contracts.map((c) => c.view); }

  private updateContracts(): void {
    const room = this.room;
    for (const c of this.contracts) {
      if (c.done) continue;
      const progress = Math.min(c.view.target, this.squadSum(metricOf(c.view.id)!) - c.base);
      if (progress !== c.lastProgress) { c.lastProgress = progress; room.broadcast({ t: "contract_progress", id: c.view.id, progress, target: c.view.target }); }
      if (progress < c.view.target) continue;
      c.done = true;
      for (const p of room.players.values()) {
        if (p.state !== "alive") continue;
        p.banked += c.view.reward; // paid as banked cash (survives a wipe)
        p.stats.contractsDone = (p.stats.contractsDone ?? 0) + 1;
        room.send(p, { t: "contract_done", id: c.view.id, name: c.view.name, reward: c.view.reward });
      }
      this.note("contract", `Contract complete: ${c.view.name} (+$${c.view.reward} each).`, 7);
    }
  }

  /** Testimony + superlatives for run_end. */
  testimony(): { testimony: TestimonyEntry[]; superlatives: Superlative[] } {
    const ps = [...this.room.players.values()].map((p) => ({ id: p.id, name: p.name, stats: p.stats }));
    return { testimony: pickHighlights(this.log), superlatives: superlatives(ps) };
  }

  onKill(e: Enemy): void {
    const room = this.room;
    if (e.scope !== "shared") return;
    room.grudge?.onKill(e);
    const killer = room.players.get(e.lastHitBy);
    const credit = killer ? [killer] : [...room.players.values()].filter((p) => p.state === "alive");
    for (const p of credit) {
      p.stats.killsTotal++;
      p.stats.kills[e.archetype] = (p.stats.kills[e.archetype] ?? 0) + 1;
      this.noteMuts(p, e, "killed");
      if (e.elite) { p.stats.elites++; this.note("elite", `${p.name} felled an elite ${e.archetype.replace("_", " ")}.`, 8, p.id); }
      if (e.isApex) { p.stats.apexKilled++; const ak = (p.stats.apexKills ??= {}); ak[e.archetype] = (ak[e.archetype] ?? 0) + 1; this.note("apex", `${p.name} felled the apex ${e.archetype.replace("_", " ")}.`, 10, p.id); }
      if (e.boss) { p.stats.bossesKilled++; this.note("boss", `${p.name} brought down a ${e.archetype.replace("_", " ")}.`, 9, p.id); }
      if (!p.killedArch.has(e.archetype)) { p.killedArch.add(e.archetype); room.send(p, { t: "bestiary", id: e.archetype, how: "killed" }); }
    }
  }

  /** Record mutations a player saw / killed in RunStats and tell their journal once per (arch, mutation). */
  private noteMuts(p: Player, e: Enemy, how: "seen" | "killed"): void {
    if (!e.muts.length) return;
    const list = ((p.stats.muts ??= {})[e.archetype] ??= []);
    let sent = this.mutSent.get(p.id);
    if (!sent) { sent = new Set(); this.mutSent.set(p.id, sent); }
    for (const m of e.muts) {
      if (!list.includes(m)) list.push(m);
      const k = e.archetype + ":" + m;
      if (sent.has(k)) continue;
      sent.add(k);
      this.room.send(p, { t: "bestiary", id: e.archetype as EnemyId, how, mut: m });
    }
  }

  onDissolved(...ps: Array<Player | null | undefined>): void {
    for (const p of new Set(ps)) if (p) { p.stats.hallucinationsDissolved++; p.stats.fakesSpotted = (p.stats.fakesSpotted ?? 0) + 1; }
  }
  /** A fake was shown to `owner` (private entity or fake crate): the denominator of fakesSpotted. */
  noteFake(owner: Player | null | undefined, label?: string, kind: SightingKind = "entity"): void {
    if (!owner) return;
    owner.stats.fakesTotal = (owner.stats.fakesTotal ?? 0) + 1;
    if (label) this.sight(owner, kind, label);
  }
  /** Record something only `owner` perceived (recap "What did you see?"). Any system that shows a private sight calls this. */
  sight(owner: Player, kind: SightingKind, label: string): void {
    pushSighting(this.privateSights, { tMs: Math.round(this.runMs), floor: this.room.floor, playerId: owner.id, name: owner.name, kind, label: cleanSightingLabel(label) });
  }
  /** Mark the owner's most recent matching sighting as caught (dissolved by Reality Check). */
  sightCaught(owner: Player): void {
    for (let i = this.privateSights.length - 1; i >= 0; i--) { const r = this.privateSights[i]!; if (r.playerId === owner.id && !r.caught) { r.caught = true; return; } }
  }
  sightingsOut(): PrivateSighting[] { return pickSightings(this.privateSights); }
  /** `verifier` confirmed a fake that was not theirs: The Anchor's counter. */
  noteAnchor(verifier: Player | null | undefined): void { if (verifier) verifier.stats.anchored = (verifier.stats.anchored ?? 0) + 1; }

  /** Per-tick: playtime, sightings (every 10 ticks), achievements (every 20 ticks). */
  update(): void {
    const room = this.room, tick = room.tick;
    this.runMs += TICK_MS;
    for (const p of room.players.values()) {
      p.stats.timeMs += TICK_MS;
      const prev = this.lastState.get(p.id);
      if (prev && prev !== p.state) {
        if (p.state === "down") { this.note("down", `${p.name} went down.`, 8, p.id); }
        else if (p.state === "dead") this.note("dead", `${p.name} was lost to the dark.`, 10, p.id);
        else if (p.state === "alive" && prev === "down") this.note("revive", `${p.name} was pulled back up.`, 8, p.id);
      }
      this.lastState.set(p.id, p.state);
    }
    if (tick % 5 === 0) this.updateContracts();
    if (tick % 10 === 0) this.sightings();
    if (tick % 20 === 0) for (const p of room.players.values()) this.checkAchievements(p);
  }

  private sightings(): void {
    const room = this.room;
    for (const p of room.enemies.alive) {
      for (const e of room.enemies.enemies) {
        if (e.removed) continue;
        const known = p.stats.muts?.[e.archetype as EnemyId];
        const newMut = e.scope === "shared" && e.muts.some((m) => !known?.includes(m));
        if (p.seenArch.has(e.archetype) && !newMut) continue;
        if (e.scope === "private" && e.ownerId !== p.id) continue;
        const d = Math.hypot(e.x - p.x, e.z - p.z);
        if (d > (e.archetype === "foreman" ? 26 : 15)) continue;
        if (gazeAngle(p, e.x, e.z) > 100 * DEG || !room.lineClear(p.x, p.z, e.x, e.z, false)) continue;
        this.noteMuts(p, e, "seen");
        if (p.seenArch.has(e.archetype)) continue;
        p.seenArch.add(e.archetype);
        if (!p.stats.seen.includes(e.archetype)) p.stats.seen.push(e.archetype);
        room.send(p, { t: "bestiary", id: e.archetype as EnemyId, how: "seen" });
      }
    }
  }

  checkAchievements(p: Player): void {
    // already-owned account achievements never re-fire; p.achieved only holds what THIS run unlocked
    const owned = new Set([...p.achieved, ...p.meta.profile.achievements]);
    const hits = evaluateAchievements(p.stats, emptyProfile(), owned, ["run"]);
    for (const a of hits) {
      p.achieved.add(a.id);
      this.room.send(p, { t: "achievement", id: a.id, name: a.name, description: a.description });
    }
  }

  /** Finalise stats for run_end. */
  finish(p: Player, extracted: boolean, earned: number, floor: number): RunStats {
    p.stats.extracted = extracted;
    p.stats.lootValue = earned;
    p.stats.floorReached = Math.max(p.stats.floorReached, floor);
    this.checkAchievements(p);
    return p.stats;
  }

  achievementIds(p: Player): string[] {
    return ACHIEVEMENTS.filter((a) => p.achieved.has(a.id)).map((a) => a.id);
  }
}
