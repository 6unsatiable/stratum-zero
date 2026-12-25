import { MAX_LUCIDITY, TICK_RATE, hasFreightElevator, ITEMS, type ServerMsg, PACING } from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import { lucidityDrainMult, round2, type Player } from "../rooms/state";
import { EyeCluster, Hallucination, ShadowTall } from "./enemyAI";
import { isLookingAt } from "./perception";
import { privateCap } from "./mutatorRuntime";
import type { PrivateArchetype } from "./splitReality";

/**
 * Lucidity: drain/recovery formulas (HANDOFF section 5), the three bands and what each band does to the player:
 * private hallucinations, fake footsteps, fake loot crates, HUD lies and teammate distortion.
 * Every output here is per-player; delivery goes through SplitReality / room.fx(owner) so nothing reaches a teammate.
 */
export type Band = "clear" | "fractured" | "psychosis";
export const bandOf = (l: number): Band => (l >= 70 ? "clear" : l >= 30 ? "fractured" : "psychosis");
export const maxPrivateFor = (b: Band): number => (b === "clear" ? 0 : b === "fractured" ? 2 : 4);

export const CALM_CAP = 75;
const DARK_SOLO = 0.6, DARK_TEAM = 0.25, TEAM_RADIUS = 6;
const GAZE_DEG = 25;
const EYE_CLUSTER_DRAIN = 7;
const FEAR: Partial<Record<string, number>> = { static_husk: 0.8, spiral_hound: 0.5, grinning_man: 1.2, shadow_tall: 1.5, foreman: 2.5, tessellate: 1.0, scrivener: 0.9, tick_heap: 0.8, weight: 1.1, shadowcaster: 1.2, surveyor: 1.1 };

type HudOverride = NonNullable<Extract<ServerMsg, { t: "snapshot" }>["hudOverride"]>;

const sec = (s: number) => Math.round(s * TICK_RATE);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

interface LState {
  nextEntity: number; nextFoot: number; nextCrate: number; nextWhisper: number; nextLie: number; nextDistort: number; nextCull: number;
  forming: Array<{ at: number; arch: PrivateArchetype }>;
  lead: { at: number; hintAt: number; arch: PrivateArchetype } | null;
  lieUntil: number; lieMate: string; lieHp: number; lieDot: [number, number] | null; lieSeen: boolean;
  distort: { id: string; start: number; end: number; peak: number } | null;
  /** Test hook: freeze lucidity and suppress automatic hallucinations. */
  pinned: boolean;
}

export class LucidityManager {
  private st = new Map<string, LState>();
  constructor(private readonly room: GameRoom) {}

  reset(): void { this.st.clear(); }
  /** Test hook state: pinned players get no automatic scares (incl. pacing micro events). */
  isPinned(p: Player): boolean { return this.state(p).pinned; }

  private state(p: Player): LState {
    let s = this.st.get(p.id);
    if (!s) {
      const t = this.room.tick;
      s = {
        nextEntity: t + sec(rnd(8, 16)), nextFoot: t + sec(rnd(12, 30)), nextCrate: t + sec(rnd(15, 30)), nextWhisper: t + sec(rnd(30, 70)),
        nextLie: t + sec(rnd(6, 14)), nextDistort: t + sec(rnd(8, 18)), nextCull: 0,
        forming: [], lead: null, lieUntil: 0, lieMate: "", lieHp: 0, lieDot: null, lieSeen: false, distort: null, pinned: false,
      };
      this.st.set(p.id, s);
    }
    return s;
  }

  // ───────────── Mutators ─────────────
  /** Lose lucidity. Hypervigilant miners feel everything 15% harder. Returns the amount actually lost. */
  drain(p: Player, amount: number): number {
    if (amount <= 0) return 0;
    const amt = amount * (p.character.trait === "hypervigilant" ? 1.15 : 1) * lucidityDrainMult(p);
    const before = p.lucidity;
    p.lucidity = Math.max(0, p.lucidity - amt);
    return before - p.lucidity;
  }

  restore(p: Player, amount: number): void {
    p.lucidity = Math.min(MAX_LUCIDITY, p.lucidity + amount);
  }

  /** Test hook (STRATUM_TEST=1): set lucidity and optionally pin it (also disables automatic hallucinations). */
  testSet(p: Player, value: number, pin: boolean): void {
    p.lucidity = Math.max(0, Math.min(MAX_LUCIDITY, value));
    this.state(p).pinned = pin;
  }

  // ───────────── Tick ─────────────
  update(dt: number): void {
    const room = this.room;
    for (const p of room.enemies.alive) {
      const s = this.state(p);
      if (s.pinned) continue;
      this.formulas(p, dt);
      this.bandEffects(p, s);
    }
  }

  /** Continuous drain + recovery per HANDOFF section 5. */
  private formulas(p: Player, dt: number): void {
    const room = this.room;
    let drain = 0;

    // Carried obsidian eyes: -0.3/s each.
    for (const it of p.pack) { const d = ITEMS[it.itemId]?.lucidityDrain; if (d) drain += d * Math.max(1, it.count); } // per unit: a stack of relics drains like each of them would

    // Calm sources: road flare / flare shot light zones, the freight elevator.
    let calm = 0;
    for (const z of room.zones) if (Math.hypot(z.x - p.x, z.z - p.z) <= z.radius) calm = Math.max(calm, z.calmPerSec);
    if (hasFreightElevator(room.floor) && room.inExit(p)) calm = Math.max(calm, 2.5);

    // Chalk ward steadies the mind; an overcharged lamp keeps the dark at bay.
    if (p.inWard) calm = Math.max(calm, 1.2);
    const lampBoost = p.lampMs > 0;
    if (lampBoost && p.headlamp) calm = Math.max(calm, 0.6);

    // Darkness: -0.6/s alone, -0.25/s with a teammate within 6m. A blackout counts as darkness for everyone.
    const dark = (!p.headlamp || room.director.blackoutActive) && !lampBoost;
    if (dark && calm === 0) {
      let near = false;
      for (const o of room.enemies.alive) if (o !== p && Math.hypot(o.x - p.x, o.z - p.z) <= TEAM_RADIUS) { near = true; break; }
      drain += near ? DARK_TEAM : DARK_SOLO;
    }

    // Private hallucinations: eye contact (<25deg + LOS) and the Wall Watcher's vision cone.
    const watch = room.tick < p.watchUntilTick;
    for (const e of room.enemies.privateOf(p.id)) {
      if (e instanceof ShadowTall) {
        if (isLookingAt(room, p, e.x, e.z, GAZE_DEG, 24)) drain += 4 + 5 * e.anger; // 4..9 /s as it gets angrier
      } else if (e instanceof EyeCluster) {
        if (!watch && e.sees(p.x, p.z) && room.lineClear(e.x, e.z, p.x, p.z, false)) drain += EYE_CLUSTER_DRAIN;
      }
    }

    // Seeing real horrors in the open is unsettling too.
    for (const e of room.enemies.enemies) {
      if (e.scope !== "shared" || e.removed) continue;
      const f = FEAR[e.archetype];
      if (f && Math.hypot(e.x - p.x, e.z - p.z) < 11 && room.lineClear(p.x, p.z, e.x, e.z, false)) drain += f;
    }
    if (room.collapseMsLeft <= 0) drain += 0.3;

    if (drain > 0) this.drain(p, drain * dt);
    if (calm > 0 && p.lucidity < CALM_CAP) p.lucidity = Math.min(CALM_CAP, p.lucidity + calm * dt);
    p.lucidity = Math.max(0, Math.min(MAX_LUCIDITY, p.lucidity));
  }

  /** Band-driven hallucination scheduling. */
  private bandEffects(p: Player, s: LState): void {
    const room = this.room, t = room.tick;
    if (p.scarePref >= 2) { s.forming.length = 0; s.lead = null; return; }
    const band = bandOf(p.lucidity);
    const max = privateCap(maxPrivateFor(band), room.floor, room.mutatorFlags, room.epoch); // mutators (ghost_shift, ...) and epochs scale the private budget
    const mine = room.enemies.privateOf(p.id);

    // Inside a chalk ward nothing private can form, and what was already there frays away.
    if (p.inWard) {
      s.forming.length = 0; s.lead = null;
      if (mine.length && t >= s.nextCull) { s.nextCull = t + sec(0.5); const o = mine[0]; if (o instanceof Hallucination) o.fade(room); }
      s.nextEntity = Math.max(s.nextEntity, t + sec(4)); s.nextCrate = Math.max(s.nextCrate, t + sec(10));
      return;
    }

    // Over the cap (lucidity recovered): fade the oldest, one per second.
    if (mine.length > max && t >= s.nextCull) {
      s.nextCull = t + sec(1);
      const oldest = mine[0];
      if (oldest instanceof Hallucination) oldest.fade(room);
    }

    const lead = s.lead;
    if (lead && lead.hintAt > 0 && t >= lead.hintAt) { lead.hintAt = -1; room.split.audio(p, "knock", [rnd(-5, 5), 1, rnd(-5, 5)], 0.8, 600); }
    if (lead && t >= lead.at) { s.lead = null; if (room.enemies.privateOf(p.id).length < max) room.split.spawnPrivate(p, lead.arch); }

    // Materialise delayed hallucinations. Skeptics take 50% longer to form them.
    for (let i = s.forming.length - 1; i >= 0; i--) {
      const f = s.forming[i]!;
      if (t < f.at) continue;
      s.forming.splice(i, 1);
      if (room.enemies.privateOf(p.id).length < max) {
        if (!s.lead && room.director.pacing.shock(p)) {
          // quiet, then a hint, then it is there
          s.lead = { at: t + sec(PACING.privateLeadMs / 1000), hintAt: t + sec(PACING.privateHintMs / 1000), arch: f.arch };
          room.send(p, { t: "event", kind: "hush", ms: PACING.privateLeadMs, text: "" });
        } else if (!room.director.pacing.relaxing) s.forming.push({ at: t + sec(rnd(6, 12)), arch: f.arch }); // over budget: try again later
      }
    }

    // Dread pacing: during RELAX nothing random forms, the next spike has to land.
    if (room.director.pacing.relaxing && band !== "psychosis") {
      s.forming.length = 0;
      s.nextEntity = Math.max(s.nextEntity, t + sec(4)); s.nextFoot = Math.max(s.nextFoot, t + sec(8)); s.nextCrate = Math.max(s.nextCrate, t + sec(8));
      return;
    }
    if (band !== "clear" && t >= s.nextEntity) {
      const pending = mine.length + s.forming.length;
      if (pending < max) {
        const arch = this.pickArchetype(band);
        const form = (arch === "whisperer" ? 1.6 : 2.6) * (p.character.trait === "skeptic" ? 1.5 : 1);
        s.forming.push({ at: t + sec(form), arch });
        // A tell while it forms: a flicker of static, a breath on the neck.
        if (arch === "whisperer") room.split.audio(p, "whisper", [rnd(-3, 3), 0.8, rnd(-3, 3)], rnd(0.7, 0.9), 1200);
        else if (arch === "eye_cluster") room.split.audio(p, "static", [rnd(-6, 6), 1, rnd(-6, 6)], rnd(0.9, 1.1), 700);
        else room.split.audio(p, "breath", [rnd(-2, 2), 1.4, rnd(-2, 2)], rnd(0.7, 0.9), 1400);
      }
      s.nextEntity = t + sec(band === "psychosis" ? rnd(6, 12) : rnd(14, 26));
    }

    // Fake footsteps: Fractured+, one every ~25-40s, behind the player.
    if (band !== "clear" && t >= s.nextFoot) {
      s.nextFoot = t + sec(rnd(25, 40));
      const a = p.yaw + Math.PI + rnd(-1.2, 1.2), r = rnd(3, 7);
      room.split.audio(p, "footsteps", [round2(-Math.sin(a) * r), 0, round2(-Math.cos(a) * r)], rnd(0.9, 1.1), Math.round(rnd(2200, 3600)));
    }

    // Clear: rare peripheral whispers only.
    if (band === "clear" && t >= s.nextWhisper) {
      s.nextWhisper = t + sec(rnd(60, 120));
      if (p.lucidity < 92) room.split.audio(p, "whisper", [rnd(-7, 7), 0.5, rnd(-7, 7)], rnd(0.85, 1.1), 1500);
    }

    // Psychosis: fake loot crates.
    if (band === "psychosis" && t >= s.nextCrate) {
      s.nextCrate = t + sec(rnd(25, 45));
      if (room.split.fakeCount(p) < 2) room.split.addFakeCrate(p);
    }

    // HUD lies and teammate distortion windows.
    if (band === "psychosis") {
      if (t >= s.nextLie) {
        s.lieUntil = t + sec(rnd(3, 6));
        s.nextLie = s.lieUntil + sec(rnd(10, 22));
        const healthy = room.enemies.alive.filter((o) => o !== p && o.hp >= o.maxHp * 0.7);
        const m = healthy.length ? healthy[Math.floor(Math.random() * healthy.length)]! : null;
        s.lieMate = m ? m.id : "";
        s.lieHp = Math.round(rnd(12, 32));
        const a = rnd(0, Math.PI * 2), r = rnd(9, 18);
        s.lieDot = [round2(p.x + Math.cos(a) * r), round2(p.z + Math.sin(a) * r)];
        s.lieSeen = false;
      }
      if (t >= s.nextDistort) {
        const mates = room.enemies.alive.filter((o) => o !== p);
        const dur = sec(rnd(3, 6));
        if (mates.length) s.distort = { id: mates[Math.floor(Math.random() * mates.length)]!.id, start: t, end: t + dur, peak: rnd(0.55, 1) };
        s.nextDistort = t + dur + sec(rnd(6, 16));
      }
    }
  }

  private pickArchetype(band: Band): PrivateArchetype {
    const r = Math.random() * 100;
    if (band === "psychosis") return r < 40 ? "shadow_tall" : r < 70 ? "eye_cluster" : "whisperer";
    return r < 55 ? "shadow_tall" : r < 80 ? "eye_cluster" : "whisperer";
  }

  // ───────────── Per-viewer lies ─────────────
  /** Reality Check is the verify verb for HUD lies: it ends the current window. */
  clearLies(p: Player): void { this.state(p).lieUntil = 0; }

  hudOverrideFor(p: Player): HudOverride | undefined {
    if (p.state !== "alive" || p.inWard || p.scarePref === 2 || bandOf(p.lucidity) !== "psychosis") return undefined;
    const s = this.state(p), t = this.room.tick;
    const out: HudOverride = { breathingWallIntensity: round2(Math.min(1, (30 - p.lucidity) / 30)) };
    if (t < s.lieUntil) {
      const stack = p.hotbar[p.sel];
      if (stack && stack.itemId && ITEMS[stack.itemId]?.category === "ranged" && stack.count > 0) out.fakeAmmo = stack.count - 1;
      const m = s.lieMate ? this.room.players.get(s.lieMate) : undefined;
      if (m && m.state === "alive" && m.hp >= m.maxHp * 0.7) out.fakeTeammateHp = { [m.id]: s.lieHp };
      // a teammate dot where nobody is (tell: it stutters; check: Reality Check ends the lie). Soft scares skip it.
      const mate = [...this.room.players.values()].find((o) => o !== p && o.state === "alive");
      if (mate && s.lieDot && p.scarePref !== 1) out.fakeTeammateDot = { name: mate.name, x: s.lieDot[0], z: s.lieDot[1] };
      // one fuse more than the team really holds, on breaker floors
      const w = this.room.world;
      if (w.breaker && !w.powered && w.fusesHeld + w.fusesInserted < w.fusesNeeded - 1) out.fakeFuses = w.fusesHeld + 1;
      if (!s.lieSeen && (out.fakeTeammateDot || out.fakeFuses !== undefined || out.fakeTeammateHp || out.fakeAmmo !== undefined)) { s.lieSeen = true; this.room.meta?.sight(p, "hud", "a reading that was wrong"); }
    }
    return out;
  }

  /** Distortion (0-1) of `other` as seen only by `viewer`; undefined when none. */
  distortionFor(viewer: Player, other: Player): number | undefined {
    if (other.state === "dead" || viewer.scarePref >= 2) return undefined;
    const s = this.state(viewer), t = this.room.tick;
    let v = viewer.lucidity < 15 ? ((15 - viewer.lucidity) / 15) * 0.2 : 0;
    if (s.distort && s.distort.id === other.id && t >= s.distort.start && t <= s.distort.end) {
      v = Math.max(v, s.distort.peak * Math.sin((Math.PI * (t - s.distort.start)) / Math.max(1, s.distort.end - s.distort.start)));
    }
    return v > 0.02 && bandOf(viewer.lucidity) === "psychosis" ? round2(Math.min(1, v)) : undefined;
  }
}
