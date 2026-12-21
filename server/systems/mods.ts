import { ITEMS, MODS, MOD_IDS, acceptedMods, canInstall, modCritBonus, modMult, scrapCost, type ModId, type TradeLine } from "@stratum/shared";
import type { Player } from "../rooms/state";

/** Depth C3: one workbench mod per weapon (shared/weaponMods.ts), bought with cash, kept for the run. */

/** steady_grip narrows a spread no weapon has yet, and only the revolver has a crit zone to widen: neither is sold as a dud. */
const offered = (itemId: string): ModId[] => acceptedMods(itemId).filter((m) => m !== "steady_grip" && (m !== "lucky_edge" || itemId === "rusty_revolver"));

export const modStats = (p: Player, itemId: string) => modMult(itemId, p.mods?.[itemId] ?? "");
export const critBonus = (p: Player, itemId: string) => modCritBonus(itemId, p.mods?.[itemId] ?? "");

/** Bench lines for the weapon in the player's hand. */
export function modLines(p: Player, cash: number): TradeLine[] {
  const itemId = p.hotbar[p.sel]?.itemId ?? "";
  const installed = p.mods[itemId];
  return offered(itemId).map((id) => {
    const price = scrapCost(id, 1), name = ITEMS[itemId]!.name;
    const state = installed === id ? "Fitted." : installed ? `${name} already carries a mod.` : MODS[id].desc;
    return { id: `mod:${itemId}:${id}`, op: "craft" as const, itemId, label: `${MODS[id].name} (${name})`, price, soldOut: !!installed || cash < price, desc: state };
  });
}

/** Parses a `mod:<itemId>:<modId>` craft id; null when it is not a mod that can go on the held weapon now. */
export function parseMod(p: Player, id: string): { itemId: string; modId: ModId; price: number } | null {
  const [tag, itemId = "", modId = ""] = id.split(":");
  if (tag !== "mod" || p.hotbar[p.sel]?.itemId !== itemId || !(MOD_IDS as readonly string[]).includes(modId)) return null;
  const have = p.mods[itemId];
  if (!offered(itemId).includes(modId as ModId) || !canInstall(itemId, modId, have ? [have] : [])) return null;
  return { itemId, modId: modId as ModId, price: scrapCost(modId, 1) };
}

/** Saved runs: keep only mods that are still legal. */
export function sanitizeMods(raw: unknown): Record<string, ModId> {
  const out: Record<string, ModId> = {};
  if (raw && typeof raw === "object") {
    for (const [item, mod] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof mod === "string" && offered(item).includes(mod as ModId)) out[item] = mod as ModId;
    }
  }
  return out;
}
