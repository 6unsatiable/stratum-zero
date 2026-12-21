/**
 * Salute verb ("Raise lamp") and revive reward (plan v3 P1c #13). Pure rules so the server, UI copy and tests agree.
 * A salute is a quick-chat preset the server also reads. Two miners who raise lamps near each other within a short
 * window both steady a little; it is deliberately smaller than a clasp (+6) and works at range. Nothing here changes
 * power: the reward is a bit of Lucidity and banked cash, and it is the same for the whole squad.
 */
export const SALUTE_RANGE = 10;
export const SALUTE_WINDOW_MS = 5_000;
export const SALUTE_SELF_COOLDOWN_MS = 2_500;
export const SALUTE_PAIR_COOLDOWN_MS = 20_000;
export const SALUTE_LUCIDITY = 3;
/** Wording of the quick-chat preset; keep in step with shared/chatPresets.ts (append-only list). */
export const SALUTE_PRESET_TEXT = "Raise lamp";

export const REVIVE_REWARD_LUCIDITY = 10;
export const REVIVE_REWARD_CASH = 25;
export const REVIVE_PAIR_COOLDOWN_MS = 30_000;
/** The revived miner's welcome back: the first salute from the rescuer shortly after the revive pays the same as a salute. */
export const REVIVE_THANKS_WINDOW_MS = 15_000;

export interface SaluteState { lastBy: Map<string, number>; pairAt: Map<string, number>; reviveAt: Map<string, number> }
export const newSaluteState = (): SaluteState => ({ lastBy: new Map(), pairAt: new Map(), reviveAt: new Map() });
const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export interface SaluteOutcome {
  /** the salute was accepted (not on cooldown) */
  accepted: boolean;
  /** ids who earned the steadying bonus (both ends of a mutual salute) */
  steadied: string[];
}

/**
 * Register `id` raising a lamp at `nowMs`. `near` = ids of other living miners within SALUTE_RANGE.
 * A mutual pair (the mate saluted within the window, pair off cooldown) steadies both.
 */
export function registerSalute(st: SaluteState, id: string, near: readonly string[], nowMs: number): SaluteOutcome {
  const prev = st.lastBy.get(id);
  if (prev !== undefined && nowMs - prev < SALUTE_SELF_COOLDOWN_MS) return { accepted: false, steadied: [] };
  st.lastBy.set(id, nowMs);
  const steadied: string[] = [];
  for (const o of near) {
    const theirs = st.lastBy.get(o);
    if (theirs === undefined || nowMs - theirs > SALUTE_WINDOW_MS) continue;
    const k = pairKey(id, o);
    if (nowMs - (st.pairAt.get(k) ?? -1e12) < SALUTE_PAIR_COOLDOWN_MS) continue;
    st.pairAt.set(k, nowMs);
    steadied.push(id, o);
    break;
  }
  return { accepted: true, steadied };
}

/** Pays the rescuer, at most once per pair per REVIVE_PAIR_COOLDOWN_MS so a downed friend cannot be farmed. */
export function reviveReward(st: SaluteState, rescuer: string, revived: string, nowMs: number): { lucidity: number; cash: number } | null {
  const k = `${rescuer}>${revived}`;
  if (nowMs - (st.reviveAt.get(k) ?? -1e12) < REVIVE_PAIR_COOLDOWN_MS) return null;
  st.reviveAt.set(k, nowMs);
  return { lucidity: REVIVE_REWARD_LUCIDITY, cash: REVIVE_REWARD_CASH };
}
