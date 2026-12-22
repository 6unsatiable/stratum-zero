/** "The one that got you" (shared/grudge.ts): remember who took a miner, bring it back, pay the bounty. */
import { CELL_SIZE, GRUDGE_DMG_MULT, GRUDGE_SETTLED_KEPT, grudgeBounty, grudgeHpMult, grudgePack, grudgeTitle, nextGrudge, setPieceForFloor } from "@stratum/shared";
import { accounts } from "../accounts/service";
import type { GameRoom } from "../rooms/GameRoom";
import type { Player } from "../rooms/state";
import type { Enemy } from "./enemyAI";

/** how close a damage source must be to a monster to be blamed on it (strikes pass the attacker's own position) */
const BLAME_M = 0.6;

export class GrudgeSystem {
  /** player id -> the monster that last put them down */
  private downedBy = new Map<string, Enemy>();
  /** players whose grudge has already walked this run */
  private met = new Set<string>();
  /** the monster walking this floor, and who it belongs to */
  private hunter: { enemy: Enemy; ownerId: string } | null = null;

  constructor(private readonly room: GameRoom) {}

  /** players whose grudge took them this run and so gets a cut of what they lose */
  private takers = new Set<string>();
  /** players already reminded this run of who is holding their loot */
  private told = new Set<string>();

  startRun(): void { this.takers.clear(); this.told.clear(); this.met.clear(); this.downedBy.clear(); this.hunter = null; }

  noteDowned(p: Player, fromX: number, fromZ: number): void {
    let best: Enemy | undefined, bd = BLAME_M;
    for (const e of this.room.enemies.enemies) {
      const d = Math.hypot(e.x - fromX, e.z - fromZ);
      if (e.scope === "shared" && e.killable && d < bd) { best = e; bd = d; }
    }
    if (best) this.downedBy.set(p.id, best); else this.downedBy.delete(p.id);
  }

  killerOf(p: Player) { return this.downedBy.get(p.id)?.archetype; }

  revived(p: Player): void { this.downedBy.delete(p.id); }

  /** A miner is gone for good (bled out, finished off, or left lying in a wipe). Counts once per down. */
  noteDeath(p: Player): void {
    const e = this.downedBy.get(p.id);
    if (!e) return;
    this.downedBy.delete(p.id);
    if (this.room.mode === "daily") return; // the shared mine is the same for everyone
    const next = nextGrudge(p.meta.grudge, e.archetype, this.room.floor, Math.floor(Math.random() * 1000));
    if (!next || next === p.meta.grudge) return;
    p.meta.grudge = next;
    accounts().touch(p);
    this.takers.add(p.id);
    this.room.notice(p, `${grudgeTitle(next)} has your scent now. It will be waiting below.`);
  }

  /** True when the monster that took this miner this run is holding their lost loot. */
  holdsLootOf(p: Player): boolean { return this.takers.has(p.id); }

  /** Run end, before the account is saved: `lost` is what this miner will never see again. */
  takeLoot(p: Player, lost: number): void {
    const g = p.meta.grudge;
    if (!g || !this.takers.delete(p.id)) return;
    const pack = grudgePack(g.pack, lost);
    if (!pack) return;
    p.meta.grudge = { ...g, pack };
    accounts().touch(p);
  }

  /** Call after the floor's enemies are spawned: at most one grudge walks per floor, each at most once a run. */
  startFloor(cells: ReadonlyArray<readonly [number, number]>): void {
    this.hunter = null; this.downedBy.clear();
    const { room } = this;
    // a boss hall already has its boss: it waits for the next floor instead of piling on
    if (room.mode !== "daily") for (const p of room.players.values()) {
      const held = p.meta.grudge;
      if (!held?.pack || this.told.has(p.id)) continue;
      this.told.add(p.id);
      room.notice(p, `${grudgeTitle(held)} still has your $${held.pack}. Floor ${held.floor} or deeper.`);
    }
    if (room.mode === "daily" || !cells.length || setPieceForFloor(room.floor)) return;
    const owner = [...room.players.values()].find((p) => p.connected && p.meta.grudge && !this.met.has(p.id) && room.floor >= p.meta.grudge.floor);
    if (!owner) return;
    const g = owner.meta.grudge!;
    const { spawn } = room.level;
    const far = (c: readonly [number, number]) => Math.hypot(c[0] - spawn.x, c[1] - spawn.y);
    const sorted = [...cells].sort((a, b) => far(b) - far(a));
    const [cx, cy] = sorted[Math.floor(sorted.length / 4)]!; // deep in the floor, but not on top of the exit's boss
    const e = room.enemies.make(g.arch as Parameters<typeof room.enemies.make>[0], room.tuning.hpMult * grudgeHpMult(g.rank), room.tuning.dmgMult * GRUDGE_DMG_MULT);
    e.boss = true; e.radius *= 1.2; e.title = grudgeTitle(g);
    e.x = (cx + 0.5) * CELL_SIZE; e.z = (cy + 0.5) * CELL_SIZE;
    room.enemies.enemies.push(e);
    this.hunter = { enemy: e, ownerId: owner.id };
    this.met.add(owner.id);
    room.broadcastNotice(`Something down here remembers ${owner.name}. ${e.title} is on this floor.`);
  }

  onKill(e: Enemy): void {
    const h = this.hunter;
    if (!h || h.enemy !== e) return;
    this.hunter = null;
    const p = this.room.players.get(h.ownerId);
    const g = p?.meta.grudge;
    if (!p || !g) return;
    const bounty = grudgeBounty(this.room.floor, g.rank), pack = g.pack ?? 0;
    delete p.meta.grudge;
    p.meta.settled = [g.name, ...(p.meta.settled ?? [])].slice(0, GRUDGE_SETTLED_KEPT);
    p.meta.cash = Math.min(1e9, p.meta.cash + bounty + pack); // paid straight to the stash: a wipe cannot take revenge back
    accounts().touch(p);
    this.room.broadcastNotice(`${g.name} is dead. ${p.name} is owed nothing now: +${bounty + pack} to the stash${pack ? `, $${pack} of it their own loot` : ""}.`);
  }
}
