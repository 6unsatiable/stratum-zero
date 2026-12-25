import { CELL_SIZE, RIG, arenaRigs, setPieceForFloor, weaponClassOf, type ArenaRig, type SetPiece, type SetPieceClass } from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import type { Enemy } from "./enemyAI";

/** Depth C6 (first version): floors 5 and 10 add one named boss. Each weapon class can land its named finisher on it once. */

const BODY = { collapse_hall: "grinning_man", deep_foreman: "static_husk" } as const;
/** boss health as a multiple of the ordinary creature it is built from, for one miner; each extra miner adds a share */
const BOSS_HP = { collapse_hall: 12, deep_foreman: 6 } as const;
const BOSS_HP_PER_MATE = 0.7;
const BOSS_FLINCH_IMMUNE_MS = 3000;
/** share of the boss's max HP a finisher takes, and how long it reels */
const FINISHER_HP = 0.2;
/** a squad brings every class at once: its finishers together never take more than this, so they cannot finish the boss on their own */
const SQUAD_FINISHER_CAP = 0.8;
/** the newer weapons land their finisher for less in a squad, and do not use up the older weapons' finisher of the same class */
const NEW_WEAPONS = new Set(["nail_gun", "rebar_crossbow", "dynamite", "arc_prod"]);
const SQUAD_NEW_HP = 0.02;
const REEL_MS = { fast: 600, normal: 1500, slow: 2500 } as const;

export class SetPieceFight {
  private piece: SetPiece | null = null;
  private boss: Enemy | null = null;
  private used = new Set<SetPieceClass>();
  private usedNew = new Set<SetPieceClass>();
  private spent = 0;
  private rigs: Array<ArenaRig & { held: number; falling: number; reload: number }> = [];
  private enraged = false;
  private squad = 1;

  constructor(private readonly room: GameRoom) {}

  /** Call after the floor's enemies are spawned. `cells` are walkable cells away from spawn. */
  startFloor(cells: ReadonlyArray<readonly [number, number]>) {
    const { room } = this;
    this.piece = setPieceForFloor(room.floor);
    this.boss = null; this.used.clear(); this.usedNew.clear(); this.spent = 0; this.enraged = false; this.rigs = [];
    const piece = this.piece;
    if (!piece || (!cells.length && !room.level.rooms.some((r) => r.kind === "arena"))) return;
    const { spawn } = room.level;
    const arena = room.level.rooms.find((r) => r.kind === "arena");
    // the arena's centre; the farthest room is the fallback for a level without one
    const [cx, cy] = arena ? [arena.x + (arena.w >> 1), arena.y + (arena.h >> 1)]
      : [...cells].sort((a, b) => Math.hypot(b[0] - spawn.x, b[1] - spawn.y) - Math.hypot(a[0] - spawn.x, a[1] - spawn.y))[0]!;
    const squad = this.squad = [...room.players.values()].filter((p) => p.connected).length;
    const e = room.enemies.make(BODY[piece.id as keyof typeof BODY], room.tuning.hpMult * BOSS_HP[piece.id as keyof typeof BODY] * (1 + BOSS_HP_PER_MATE * Math.max(0, squad - 1)), room.tuning.dmgMult * 1.3);
    e.mods = { ...e.mods, flinchImmuneMs: BOSS_FLINCH_IMMUNE_MS }; // hits still land, but cannot hold it in place
    e.boss = true; e.radius *= 1.35;
    e.x = (cx + 0.5) * CELL_SIZE; e.z = (cy + 0.5) * CELL_SIZE;
    room.enemies.enemies.push(e);
    this.boss = e;
    this.rigs = arenaRigs(room.level).map((r) => ({ ...r, held: 0, falling: 0, reload: 0 }));
    if (this.rigs.length) room.broadcastNotice("Lure him into a chalk ring, then stand on its winch plate.");
  }

  /** Every unpaused tick: the winch plates, the loads in the air, and the boss's second wind. */
  update(dt: number): void {
    const { room, boss, piece } = this;
    if (!piece) return;
    const ms = dt * 1000;
    if (boss && !this.enraged && boss.hp > 0 && boss.hp < boss.maxHp / 2) {
      this.enraged = true;
      room.fxAll("foreman_roar", [boss.x, 0, boss.z]);
      room.fxAll("blackout", [boss.x, 0, boss.z], 1200);
      room.broadcastNotice(`${piece.name}: the whole hall shakes. The winches are running loose.`);
      this.rigs.forEach((r, i) => { if (r.reload > 0) { r.reload = 0; room.fxAll("rig_ready", [r.wx, 0, r.wz], i); } });
    }
    this.rigs.forEach((r, i) => {
      if (r.falling > 0) { if ((r.falling -= ms) <= 0) this.land(r, i); return; }
      if (r.reload > 0) { if ((r.reload -= ms) <= 0) room.fxAll("rig_ready", [r.wx, 0, r.wz], i); return; }
      const on = [...room.players.values()].some((p) => p.state === "alive" && Math.hypot(p.x - r.wx, p.z - r.wz) <= RIG.plateM);
      r.held = on ? r.held + ms : 0;
      if (r.held < RIG.holdMs) return;
      r.held = 0; r.falling = RIG.fallMs;
      room.fxAll("rig_arm", [r.x, 0, r.z], i);
      room.fxAll("cave_arm", [r.x, 0, r.z]);
    });
  }

  private land(r: ArenaRig & { falling: number; reload: number }, i: number): void {
    const { room } = this;
    r.falling = 0; r.reload = this.enraged ? RIG.enragedReloadMs : RIG.reloadMs;
    room.fxAll("rig_drop", [r.x, 0, r.z], i);
    room.fxAll("dust_pop", [r.x, 1, r.z]);
    for (const e of room.enemies.enemies) {
      if (e.scope !== "shared" || !e.killable || e.hp <= 0 || Math.hypot(e.x - r.x, e.z - r.z) > RIG.radius) continue;
      e.stagger(RIG.stunMs);
      const dealt = e.maxHp * (e === this.boss ? RIG.bossFrac : RIG.mobFrac);
      const killed = e.takeDamage(dealt, r.x, r.z, 0, room);
      room.fxAll("hit", [e.x, 1.2, e.z], Math.round(dealt), "crit");
      if (killed) room.fxAll("shatter", [e.x, 1.2, e.z]);
    }
    for (const p of room.players.values()) if (p.state === "alive" && Math.hypot(p.x - r.x, p.z - r.z) <= RIG.radius) room.damagePlayer(p, RIG.minerDmg, r.x, r.z, 0.8, "boss_rig");
  }

  /** A weapon connected with `e`. Returns true if this hit finished it off with the class's named method. */
  hit(weaponId: string, e: Enemy, fromX: number, fromZ: number): boolean {
    if (!this.piece || e !== this.boss || e.hp <= 0) return false;
    const cls = weaponClassOf(weaponId);
    const lesser = this.squad > 1 && NEW_WEAPONS.has(weaponId);
    const used = lesser ? this.usedNew : this.used;
    if (!cls || used.has(cls)) return false;
    used.add(cls);
    const method = this.piece.killMethods[cls];
    this.room.broadcastNotice(`${method.name}!`);
    e.stagger(REEL_MS[method.timeClass]);
    let share = lesser ? SQUAD_NEW_HP : FINISHER_HP;
    if (this.squad > 1) share = Math.min(share, SQUAD_FINISHER_CAP - this.spent);
    if (share <= 1e-9) return false;
    this.spent += share;
    const dealt = e.maxHp * share;
    const killed = e.takeDamage(dealt, fromX, fromZ, 0, this.room);
    this.room.fxAll("hit", [e.x, 1.2, e.z], Math.round(dealt), "crit");
    return killed;
  }
}
