import { MODS } from "@stratum/shared";
import { modLines, parseMod } from "./mods";
/**
 * P17: mid-run depth. The Lamplighter trader, the repair bench, the Idol Altar and wall notes.
 * Everything here is server authoritative: positions come from the pure `placeMidrun(level)` (same cells on the client),
 * prices/stock/recipes from shared/midrun.ts, and every buy / sell / craft / offer re-checks panel, distance, funds and room.
 * GameRoom owns the instance (`room.midrun`), forwards `trade` messages, asks `interactFor` for the stall prompt and routes
 * note pickups to `readNote`. Trade results go only to the acting socket; the trader's stock is public (a squad shop).
 *
 * Cash: "run cash" = banked + carried loot. A purchase spends banked first, then carried relics cheapest-first (change goes
 * to banked). Selling a relic pays 60% straight into banked: the only way to make carried loot safe mid-floor, at a loss.
 */
import {
  ALTAR_FRACTURE_AT, ALTAR_LUCIDITY, ALTAR_MIN_LUCIDITY, CARDS, CELL_SIZE, CURSED_STORM_DELAY_S, ITEMS, MIDRUN_SAFE_RADIUS, NOTE_BY_ID, RECIPES, TICK_MS, TRADER_TX_CAP,
  TRADE_RANGE, TRADE_WALKAWAY, altarCash, beatData, buildStock, inSafeZone, lampRefillPrice, placeMidrun, pickNotes, profileRank, sellPrice, traderPrice, packAdd, packTake, packTakeAt, packUnits, share,
  type ClientMsg, type ItemView, type MidrunPlacement, type NoteFact, type StockDef, type TradeLine,
} from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import type { Player, WorldItem } from "../rooms/state";
import { carriedValue, packCapFor, slotValue } from "../rooms/state";
import { addToHotbar, hasMeleeWeapon, itemName } from "./loot";
import { noteNoise } from "./combat";
import type { FeatureInteract } from "./floorState";

export type PanelKind = "trader" | "bench" | "altar";
interface Stall { kind: PanelKind; cx: number; cy: number; x: number; z: number; id: string }
const secToTicks = (s: number) => Math.round((s * 1000) / TICK_MS);
const STALL_REACH = 3.0; // interact prompt range around a stall centre (props are not solid)

export class MidrunRuntime {
  placement: MidrunPlacement | null = null;
  private stalls: Stall[] = [];
  private stock: Array<StockDef & { left: number }> = [];
  private traderClosed = false;
  private altarSpent = false;
  /** panels currently open: player id -> stall kind */
  private open = new Map<string, PanelKind>();
  /** per player per trader transactions this floor */
  private txCount = new Map<string, number>();
  private lastSig = new Map<string, string>();
  private stormAtTick = -1;
  private safeCells: Array<[number, number]> = [];
  /** per run: note ids already placed (no repeats) and per-player notes read; per floor: which player read which world note */
  private runKey = -1;
  private usedNotes = new Set<string>();
  private seenNotes = new Map<string, Set<string>>();
  private readBy = new Map<string, Set<string>>();
  private noteDefOf = new Map<string, string>();

  constructor(readonly room: GameRoom) {}

  /** STRATUM_TEST control plane: stalls, stock, notes on the floor and who has a panel open. */
  debug() {
    const notes = [...this.room.items.values()].filter((i) => i.kind === "note" && !i.id.startsWith("obj")).map((i) => ({ id: i.id, noteId: i.itemId, x: i.x, z: i.z }));
    return { stalls: this.stalls.map((s) => ({ kind: s.kind, x: s.x, z: s.z })), stock: this.stock.map((s) => ({ id: s.id, left: s.left, price: traderPrice(s, this.room.floor) })), notes, traderClosed: this.traderClosed, altarSpent: this.altarSpent, open: Object.fromEntries(this.open), stormAtTick: this.stormAtTick, safe: this.safeCells };
  }

  // ───────────── probes (occupant / director / enemy spawns) ─────────────
  safeZones(): ReadonlyArray<readonly [number, number]> { return this.safeCells; }
  tradeOpen(): boolean { return this.open.size > 0; }
  /** hostile spawn exclusion: metres from a trader / bench */
  inSafe(x: number, z: number): boolean { return inSafeZone(this.safeCells, x, z, MIDRUN_SAFE_RADIUS); }

  // ───────────── floor lifecycle ─────────────
  /** After the floor loaded (items populated, enemies spawned): build the stalls, stock and notes. */
  onFloorStart(): void {
    const room = this.room, level = room.level;
    if (this.runKey !== room.runSeed) { this.runKey = room.runSeed; this.usedNotes.clear(); this.seenNotes.clear(); }
    const pl = (this.placement = placeMidrun(level));
    this.safeCells = [pl.trader, pl.bench].filter((s): s is NonNullable<typeof s> => !!s).map((s) => [s.cx, s.cy]);
    const mk = (kind: PanelKind, s: { cx: number; cy: number } | null) => {
      if (s) this.stalls.push({ kind, cx: s.cx, cy: s.cy, x: (s.cx + 0.5) * CELL_SIZE, z: (s.cy + 0.5) * CELL_SIZE, id: `mr_${kind}` });
    };
    mk("trader", pl.trader); mk("bench", pl.bench); mk("altar", pl.altar);
    // a stall never sits behind a barricade (it would be unreachable, and the Lamplighter would be a closed shop)
    for (const s of [pl.trader, pl.bench, pl.altar]) {
      if (!s) continue;
      for (const [k, b] of [...room.barricades]) if (b.roomIndex === s.room) room.barricades.delete(k);
    }
    if (pl.trader) {
      const rank = Math.max(0, ...[...room.players.values()].map((p) => (p.accountId ? profileRank(p.meta.profile) : 0)));
      this.stock = buildStock(room.runSeed ^ (room.floor * 0x9e3779b1), room.floor, rank).map((s) => ({ ...s, left: s.qty }));
    }
    this.clearStallSpace();
    this.placeNotes(pl);
  }

  /** Loot or tools lying on a stall would steal its interact prompt: push them out to the edge of the stall's room. */
  private clearStallSpace(): void {
    const room = this.room, lvl = room.level;
    for (const s of this.stalls) {
      const r = lvl.rooms[[this.placement?.trader, this.placement?.bench, this.placement?.altar].find((q) => q && q.cx === s.cx && q.cy === s.cy)?.room ?? -1];
      for (const it of room.items.values()) {
        if (it.kind === "note") continue;
        const dx = it.x - s.x, dz = it.z - s.z, d = Math.hypot(dx, dz);
        if (d >= STALL_REACH + 0.6) continue;
        const ux = d > 0.05 ? dx / d : 1, uz = d > 0.05 ? dz / d : 0, out = STALL_REACH + 0.9;
        let nx = s.x + ux * out, nz = s.z + uz * out;
        if (r) { nx = Math.max(r.x * CELL_SIZE + 0.4, Math.min((r.x + r.w) * CELL_SIZE - 0.4, nx)); nz = Math.max(r.y * CELL_SIZE + 0.4, Math.min((r.y + r.h) * CELL_SIZE - 0.4, nz)); }
        it.x = nx; it.z = nz;
      }
    }
  }

  private placeNotes(pl: MidrunPlacement): void {
    const room = this.room, level = room.level, f = level.features;
    const facts = new Set<NoteFact>();
    if (f) {
      if (f.flood.some((v) => v === 1)) facts.add("flood");
      for (const h of f.hazards) facts.add(h.kind === "cave_in" ? "cave_in" : h.kind);
      if (f.ore.length) facts.add("ore");
      if (f.doors.length) facts.add("locked_door");
      if (f.ambush) facts.add("ambush");
    }
    if (room.world.breaker) facts.add("breaker");
    if (pl.trader) facts.add("trader");
    if (pl.bench) facts.add("bench");
    if (pl.altar) facts.add("altar");
    for (const e of room.enemies.enemies) {
      if (e.removed || e.scope !== "shared") continue;
      if (e.archetype === "spiral_hound") facts.add("hound");
      else if (e.archetype === "static_husk") facts.add("husk");
      else if (e.archetype === "shadow_tall") facts.add("shadow");
      else if (e.archetype === "mimic") facts.add("mimic");
      else if (e.archetype === "grinning_man") facts.add("grinner");
    }
    if (room.floor >= 2) facts.add("whisperer");
    if ((beatData(room.floor).ambientDelta ?? 0) < 0) facts.add("dark");
    const defs = pickNotes(room.runSeed ^ (room.floor * 0x85ebca6b), room.floor, pl.noteCount, facts, this.usedNotes);
    defs.forEach((d, i) => {
      const c = pl.notes[i]; if (!c) return;
      this.usedNotes.add(d.id);
      const id = room.nextId("n");
      const jx = 0.3 + ((i * 37) % 40) / 100, jz = 0.3 + ((i * 53) % 40) / 100;
      room.items.set(id, { id, itemId: d.id, kind: "note", x: (c[0] + jx) * CELL_SIZE, y: 0.9, z: (c[1] + jz) * CELL_SIZE });
      this.noteDefOf.set(id, d.id);
    });
  }

  reset(): void {
    this.stalls = []; this.stock = []; this.traderClosed = false; this.altarSpent = false; this.open.clear(); this.txCount.clear(); this.lastSig.clear();
    this.stormAtTick = -1; this.safeCells = []; this.placement = null; this.readBy.clear(); this.noteDefOf.clear();
  }

  // ───────────── per tick ─────────────
  update(_dt: number): void {
    const room = this.room;
    if (this.stormAtTick >= 0 && room.tick >= this.stormAtTick) { this.stormAtTick = -1; room.director.startStorm(); }
    const trader = this.stalls.find((s) => s.kind === "trader");
    if (trader && !this.traderClosed && room.collapseTotalMs > 0 && room.collapseMsLeft / room.collapseTotalMs < 0.2) {
      this.traderClosed = true;
      room.broadcastNotice("The Lamplighter douses his lantern and slips into the dark.");
      for (const [pid, kind] of [...this.open]) if (kind === "trader") { const p = room.players.get(pid); if (p) this.close(p, "The Lamplighter has gone. The mine is coming down."); else this.open.delete(pid); }
    }
    if (this.open.size === 0) return;
    for (const [pid, kind] of [...this.open]) {
      const p = room.players.get(pid);
      if (!p || p.state !== "alive" || !p.connected) { if (p) this.close(p); else this.open.delete(pid); continue; }
      const st = this.stalls.find((s) => s.kind === kind);
      if (!st || Math.hypot(st.x - p.x, st.z - p.z) > TRADE_WALKAWAY) { this.close(p, "You step away."); continue; }
      if (room.tick % 10 === 0) this.pushState(p, kind, undefined, true);
    }
  }

  // ───────────── world views / interact ─────────────
  views(_viewer: Player, near: (x: number, z: number) => boolean): ItemView[] {
    const out: ItemView[] = [];
    for (const s of this.stalls) {
      if (!near(s.x, s.z)) continue;
      if (s.kind === "trader" && this.traderClosed) continue;
      const state = s.kind === "altar" ? (this.altarSpent ? 1 : 0) : s.kind === "bench" ? (this.room.world.powered ? 1 : 0) : 1;
      out.push({ id: s.id, itemId: s.kind === "trader" ? "lamplighter" : s.kind === "bench" ? "workbench" : "idol_altar", kind: s.kind, pos: [s.x, 0, s.z], state });
    }
    return out;
  }

  /** `reach` 2.0 = standing at the stall (outranks loose pickups); default 3.0 = within sight of it */
  interactFor(p: Player, reach = STALL_REACH): FeatureInteract | null {
    for (const s of this.stalls) {
      if (s.kind === "trader" && this.traderClosed) continue;
      if (Math.hypot(s.x - p.x, s.z - p.z) > reach) continue;
      const room = this.room;
      if (s.kind === "trader") return { prompt: "Trade with the Lamplighter", run: () => this.openPanel(p, s) };
      if (s.kind === "bench") {
        if (!room.world.powered) return { prompt: "Workbench: dead. Restore the breaker for power", run: () => room.notice(p, "The workbench has no power. Seat the breaker fuses first.") };
        return { prompt: "Use the workbench", run: () => this.openPanel(p, s) };
      }
      if (this.altarSpent) return { prompt: "The altar is cold", run: () => room.notice(p, "The altar has taken its offering. It is cold now.") };
      return { prompt: "Kneel at the Idol Altar", run: () => this.openPanel(p, s) };
    }
    return null;
  }

  private openPanel(p: Player, s: Stall): void {
    if (p.state !== "alive") return;
    this.open.set(p.id, s.kind);
    this.pushState(p, s.kind);
  }

  closeFor(p: Player): void { if (this.open.has(p.id)) this.close(p); }
  private close(p: Player, note?: string): void {
    this.open.delete(p.id); this.lastSig.delete(p.id);
    this.room.send(p, { t: "trade_state", open: false, cash: this.cash(p), note });
  }

  // ───────────── cash ─────────────
  /** Spendable run cash. The cursed Chalk Idol is not currency: he sells it at 80% off and refuses it back, so it must not pay for anything either (buy idol, pay with idol, pocket the change). */
  cash(p: Player): number { return p.banked + carriedValue(p) - p.pack.reduce((n, s) => n + (s.itemId === "shrine_idol" ? slotValue(s) : 0), 0); }

  /** Spend `price`: banked first, then carried relics cheapest-first; any overpay comes back as banked. Returns false (nothing changed) when it cannot cover. */
  private pay(p: Player, price: number): boolean {
    if (price <= 0) return true;
    if (this.cash(p) < price) return false;
    let need = price - p.banked;
    if (need <= 0) { p.banked -= price; return true; }
    const order = p.pack.map((s, i) => ({ i, v: s.itemId === "shrine_idol" ? 0 : slotValue(s) })).filter((o) => o.v > 0).sort((a, b) => a.v - b.v);
    const take = new Set<number>();
    let got = 0;
    for (const o of order) { if (got >= need) break; take.add(o.i); got += o.v; }
    if (got < need) return false;
    p.pack = p.pack.filter((_, i) => !take.has(i));
    p.banked = Math.max(0, got - need);
    return true;
  }

  // ───────────── panel state ─────────────
  private lines(p: Player, kind: PanelKind): TradeLine[] {
    const room = this.room, out: TradeLine[] = [];
    if (kind === "trader") {
      for (const s of this.stock) {
        const price = traderPrice(s, room.floor);
        out.push({ id: s.id, op: "buy", itemId: s.itemId, label: s.cursed ? "Chalk Idol (cursed)" : `${itemName(s.itemId)}${s.count > 1 && ITEMS[s.itemId]?.category !== "ranged" && s.itemId !== "gas_mask" ? ` x${s.count}` : ""}`, price, qty: s.left, soldOut: s.left <= 0, desc: (room.players.size === 1 ? s.soloDesc : undefined) ?? s.desc ?? ITEMS[s.itemId]?.desc });
      }
      p.pack.forEach((s, i) => {
        const def = ITEMS[s.itemId];
        if (!def || def.category !== "loot" || s.itemId === "shrine_idol") return;
        if (s.count > 1) {
          out.push({ id: `sell:${i}:${s.itemId}:1`, op: "sell", itemId: s.itemId, label: `${def.name} (1 of ${s.count})`, price: sellPrice(share(slotValue(s), s.count, 1)), desc: `One unit. 60% now, banked and safe.` });
          out.push({ id: `sell:${i}:${s.itemId}`, op: "sell", itemId: s.itemId, label: `${def.name} x${s.count} (all)`, price: sellPrice(slotValue(s)), desc: `Worth ${slotValue(s)} carried. 60% now, banked and safe.` });
        } else out.push({ id: `sell:${i}:${s.itemId}`, op: "sell", itemId: s.itemId, label: def.name, price: sellPrice(slotValue(s)), desc: `Worth ${slotValue(s)} carried. 60% now, banked and safe.` });
      });
    } else if (kind === "bench") {
      for (const r of RECIPES) {
        const miss = r.inputs.filter((i) => this.count(p, i.itemId) < i.n).map((i) => `${i.n - this.count(p, i.itemId)} more ${itemName(i.itemId)}`);
        out.push({ id: r.id, op: "craft", itemId: r.out.itemId, label: r.name, price: 0, soldOut: miss.length > 0, desc: `${r.inputs.map((i) => `${i.n} ${itemName(i.itemId)}`).join(" + ")}. ${miss.length ? "Missing: " + miss.join(", ") : r.desc}` });
      }
      out.push(...modLines(p, this.cash(p)));
      const price = lampRefillPrice(room.floor);
      out.push({ id: "lamp", op: "repair", label: "Refill headlamp cell", price, soldOut: p.lamp > 0.85, desc: p.lamp > 0.85 ? "Your lamp is already bright." : `Lamp at ${Math.round(p.lamp * 100)}%. Back to full.` });
    } else {
      const cash = altarCash(room.floor);
      const spent = this.altarSpent;
      out.push({ id: "offer_cash", op: "buy", label: `Offer $${cash}`, price: cash, soldOut: spent || this.cash(p) < cash, desc: "A Dread Card boon, no downside. The idol takes only money." });
      out.push({ id: "offer_mind", op: "buy", label: "Offer your nerve", price: 0, soldOut: spent || p.lucidity < ALTAR_MIN_LUCIDITY, desc: p.lucidity < ALTAR_MIN_LUCIDITY ? "Too shaken. The idol wants a steadier mind." : "A Dread Card boon for free. Costs 20 Lucidity (down to at least 64%): the mind frays and something tall answers." });
    }
    return out;
  }

  private pushState(p: Player, kind: PanelKind, note?: string, onlyIfChanged = false): void {
    const lines = this.lines(p, kind), cash = this.cash(p);
    const sig = JSON.stringify([kind, cash, lines]);
    if (onlyIfChanged && this.lastSig.get(p.id) === sig) return;
    this.lastSig.set(p.id, sig);
    this.room.send(p, { t: "trade_state", open: true, kind, stock: lines, cash, note });
  }

  /** count of an item across pack (loot) and hotbar (tools) */
  private count(p: Player, itemId: string): number {
    let n = 0;
    // a gun's `count` is its rounds, not units: one gun in the pack is one weapon (same rule as the hotbar below)
    if (ITEMS[itemId]?.category === "ranged") { for (const s of p.pack) if (s.itemId === itemId) n++; } else n += packUnits(p.pack, itemId);
    for (const s of p.hotbar) if (s.itemId === itemId) n += ITEMS[itemId]?.category === "ranged" ? 1 : s.count;
    return n;
  }

  // ───────────── trade ─────────────
  /** Already validated shape + rate limited (6/s per player); checks panel, distance, cash, pack space and caps. */
  handleTrade(p: Player, msg: Extract<ClientMsg, { t: "trade" }>): void {
    const room = this.room;
    if (msg.op === "close") { this.closeFor(p); return; }
    const kind = this.open.get(p.id);
    if (!kind) { room.send(p, { t: "trade_state", open: false, cash: this.cash(p) }); return; }
    const st = this.stalls.find((s) => s.kind === kind);
    if (!st || (kind === "trader" && this.traderClosed)) { this.close(p, "The Lamplighter has gone."); return; }
    if (Math.hypot(st.x - p.x, st.z - p.z) > TRADE_RANGE) { this.close(p, "Too far away."); return; }
    let note: string | undefined;
    if (kind === "trader") note = this.traderOp(p, st, msg);
    else if (kind === "bench") note = this.benchOp(p, st, msg);
    else note = this.altarOp(p, st, msg);
    this.pushState(p, kind, note);
  }

  private canTakeTool(p: Player, itemId: string, count: number): boolean {
    const def = ITEMS[itemId]; if (!def) return false;
    const ex = p.hotbar.find((s) => s.itemId === itemId);
    if (ex) return def.category === "ranged" ? true : !!def.maxStack && def.maxStack - ex.count >= count;
    return p.hotbar.some((s) => !s.itemId);
  }

  private traderOp(p: Player, st: Stall, msg: Extract<ClientMsg, { t: "trade" }>): string | undefined {
    const room = this.room;
    if ((this.txCount.get(p.id) ?? 0) >= TRADER_TX_CAP) return "The Lamplighter has had enough of you for one visit.";
    if (msg.op === "sell") {
      const m = /^sell:(\d{1,3}):([a-z_]{1,32})(?::(\d{1,3}))?$/.exec(msg.id);
      if (!m) return undefined;
      const i = Number(m[1]), s = p.pack[i];
      if (!s || s.itemId !== m[2] || ITEMS[s.itemId]?.category !== "loot" || s.itemId === "shrine_idol") return "He will not buy that.";
      // no suffix = the whole stack; ":n" = n units (60% of their exact share of the slot's value, so a stack sold piecemeal never out-earns the stack)
      const n = m[3] === undefined ? s.count : Number(m[3]);
      if (!(n >= 1) || n > s.count) return "He will not buy that.";
      const sold = packTakeAt(p.pack, i, n);
      const price = sellPrice(sold);
      p.banked += price;
      this.txCount.set(p.id, (this.txCount.get(p.id) ?? 0) + 1);
      room.fx(p, "pickup", [st.x, 1.2, st.z], price, `Sold ${itemName(s.itemId)}${n > 1 ? ` x${n}` : ""}`);
      return `Sold ${itemName(s.itemId)}${n > 1 ? ` x${n}` : ""} for $${price} (banked).`;
    }
    if (msg.op !== "buy") return undefined;
    const s = this.stock.find((x) => x.id === msg.id);
    if (!s) return undefined;
    if (s.left <= 0) return "Sold out.";
    const price = traderPrice(s, room.floor);
    if (this.cash(p) < price) return `Not enough cash ($${price}).`;
    if (!s.cursed && room.mutatorFlags?.singleMelee && ITEMS[s.itemId]?.category === "melee" && hasMeleeWeapon(p)) return "One melee weapon per run.";
    if (!s.cursed && !this.canTakeTool(p, s.itemId, s.count)) return `No room for ${itemName(s.itemId)}.`;
    const snap = { pack: p.pack.map((x) => ({ ...x })), banked: p.banked };
    if (!this.pay(p, price)) return `Not enough cash ($${price}).`;
    if (s.cursed) {
      if (packAdd(p.pack, packCapFor(p, room.mutatorFlags?.packCapDelta ?? 0), s.itemId, 1, ITEMS[s.itemId]!.value).added < 1) { p.pack = snap.pack; p.banked = snap.banked; return "Pack full."; }
      p.stats.cursedBuys++;
      if (this.stormAtTick < 0) this.stormAtTick = room.tick + secToTicks(CURSED_STORM_DELAY_S);
      room.broadcastNotice(`${p.name} took the Lamplighter's cursed idol. The walls are listening.`);
    } else if (addToHotbar(p, s.itemId, s.count) <= 0) { p.pack = snap.pack; p.banked = snap.banked; return `No room for ${itemName(s.itemId)}.`; }
    s.left--;
    this.txCount.set(p.id, (this.txCount.get(p.id) ?? 0) + 1);
    p.stats.spentTrader += price;
    room.fx(p, "pickup", [st.x, 1.2, st.z], price, itemName(s.itemId));
    return `Bought ${itemName(s.itemId)} for $${price}.`;
  }

  private benchOp(p: Player, st: Stall, msg: Extract<ClientMsg, { t: "trade" }>): string | undefined {
    const room = this.room;
    if (!room.world.powered) { return "The bench has lost power."; }
    if (msg.op === "repair" && msg.id === "lamp") {
      if (p.lamp > 0.85) return "Your lamp is already bright.";
      const price = lampRefillPrice(room.floor);
      if (!this.pay(p, price)) return `Not enough cash ($${price}).`;
      p.lamp = 1;
      noteNoise(room, p, 6, "craft");
      return "Lamp cell swapped. The beam is full again.";
    }
    if (msg.op !== "craft") return undefined;
    if (msg.id.startsWith("mod:")) {
      const mod = parseMod(p, msg.id);
      if (!mod) return "That will not fit.";
      if (!this.pay(p, mod.price)) return `Not enough cash ($${mod.price}).`;
      p.mods[mod.itemId] = mod.modId;
      p.stats.crafted++;
      noteNoise(room, p, 8, "craft");
      room.fx(p, "pickup", [st.x, 1.1, st.z], 1, MODS[mod.modId].name);
      return `Fitted ${MODS[mod.modId].name} to the ${itemName(mod.itemId)}.`;
    }
    const r = RECIPES.find((x) => x.id === msg.id);
    if (!r) return undefined;
    if (room.mutatorFlags?.singleMelee && ITEMS[r.out.itemId]?.category === "melee" && hasMeleeWeapon(p)) return "One melee weapon per run.";
    for (const i of r.inputs) if (this.count(p, i.itemId) < i.n) return `Missing ${itemName(i.itemId)}.`;
    // consume on a snapshot so a full hotbar can undo it
    const hot = p.hotbar.map((s) => ({ ...s })), pack = p.pack.map((s) => ({ ...s }));
    let rounds = 0;
    for (const i of r.inputs) {
      let need = i.n;
      if (ITEMS[i.itemId]?.category === "ranged") {
        // consume the WHOLE weapon (and carry its rounds over), never "n rounds" off it
        for (let k = p.pack.length - 1; k >= 0 && need > 0; k--) if (p.pack[k]!.itemId === i.itemId) { rounds = p.pack[k]!.count; p.pack.splice(k, 1); need--; }
      } else need -= packTake(p.pack, i.itemId, need).taken;
      for (const s of p.hotbar) {
        if (need <= 0 || s.itemId !== i.itemId) continue;
        if (ITEMS[i.itemId]?.category === "ranged") { rounds = s.count; s.itemId = ""; s.count = 0; need--; continue; }
        const t = Math.min(need, s.count); s.count -= t; need -= t; if (s.count <= 0) { s.itemId = ""; s.count = 0; }
      }
    }
    const outCount = ITEMS[r.out.itemId]?.category === "ranged" ? Math.max(rounds, 3) : r.out.count;
    const added = addToHotbar(p, r.out.itemId, outCount);
    if (added < outCount) { p.hotbar = hot; p.pack = pack; return `No hotbar room for ${itemName(r.out.itemId)}.`; }
    // Upgrading a ranged weapon (e.g. rivet_gun -> rivet_gun_plus) carries its fitted workbench mod over.
    if (ITEMS[r.out.itemId]?.category === "ranged" && !p.mods[r.out.itemId]) {
      const src = r.inputs.find((i) => ITEMS[i.itemId]?.category === "ranged" && p.mods[i.itemId]);
      if (src) p.mods[r.out.itemId] = p.mods[src.itemId]!;
    }
    p.stats.crafted++;
    noteNoise(room, p, 8, "craft"); // hunters hear the hammering from 8 m
    room.fx(p, "pickup", [st.x, 1.1, st.z], outCount, itemName(r.out.itemId));
    return `Made ${itemName(r.out.itemId)}${outCount > 1 && ITEMS[r.out.itemId]?.category !== "ranged" ? ` x${outCount}` : ""}.`;
  }

  private altarOp(p: Player, st: Stall, msg: Extract<ClientMsg, { t: "trade" }>): string | undefined {
    const room = this.room;
    if (msg.op !== "buy") return undefined;
    if (this.altarSpent) return "The altar is cold.";
    const boons = CARDS.filter((c) => c.boon && !room.cards.includes(c.id));
    if (!boons.length) return "The idol has nothing left to give you.";
    const cash = msg.id === "offer_cash";
    if (!cash && msg.id !== "offer_mind") return undefined;
    if (cash) {
      const price = altarCash(room.floor);
      if (!this.pay(p, price)) return `Not enough cash ($${price}).`;
    } else {
      if (p.lucidity < ALTAR_MIN_LUCIDITY) return "Too shaken. Steady yourself first.";
      room.lucidity.drain(p, Math.max(ALTAR_LUCIDITY, p.lucidity - ALTAR_FRACTURE_AT));
      if (p.scarePref < 2) room.split.spawnPrivate(p, "shadow_tall"); // private to the offerer: never in anyone else's frames; Scares Off skips hallucinations
    }
    // seeded pick from the run so the boon is the same for a replayed seed
    const pick = boons[Math.floor(((room.runSeed ^ (room.floor * 2654435761)) >>> 0) % boons.length)]!;
    room.cards.push(pick.id);
    for (const q of room.players.values()) (q.stats.cards ??= []).push(pick.id);
    this.altarSpent = true;
    p.stats.altarsUsed++;
    room.fxAll("flash", [st.x, 1.4, st.z], 0, "feat:altar");
    room.broadcastNotice(`${p.name} knelt at the altar. Boon taken: ${pick.name}. ${pick.desc}`);
    room.meta.note("card", `${p.name} made an offering at the altar and took "${pick.name}".`, 6);
    return cash ? `The idol accepts. ${pick.name}.` : p.scarePref < 2 ? `The idol takes your nerve. ${pick.name}. Something tall is coming.` : `The idol takes your nerve. ${pick.name}.`;
  }

  // ───────────── notes ─────────────
  hasRead(p: Player, it: WorldItem): boolean { return !!this.readBy.get(it.id)?.has(p.id); }

  /** Pickup of a wall note: stays on the wall for teammates; each reader gets it once. */
  readNote(p: Player, it: WorldItem): boolean {
    const room = this.room;
    const def = NOTE_BY_ID.get(it.itemId);
    if (!def) { room.items.delete(it.id); return true; }
    let by = this.readBy.get(it.id);
    if (!by) this.readBy.set(it.id, (by = new Set()));
    if (by.has(p.id)) { room.notice(p, "You already read this one."); return false; }
    by.add(p.id);
    let seen = this.seenNotes.get(p.id);
    if (!seen) this.seenNotes.set(p.id, (seen = new Set()));
    const first = !seen.has(def.id);
    seen.add(def.id);
    if (first) p.stats.notesRead++;
    room.fx(p, "pickup", [it.x, it.y, it.z], 0, def.title);
    room.send(p, { t: "note_read", id: def.id, first });
    return false;
  }
}
