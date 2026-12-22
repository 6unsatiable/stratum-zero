/**
 * "Beat my floor" links into today's mine. The link carries only the sender's UTC day, the floor and the name they chose to share:
 * ?daily=YYYY-MM-DD&floor=N&by=Name. Room invites stay ?join=CODE.
 */
export interface DailyLink { day: string; floor?: number; by?: string }

/** Letters, digits, space, _ . - only (same set as the server's player names); placeholder names are not worth sending. */
export function cleanShareName(v: string | null | undefined): string | undefined {
  const s = (v ?? "").replace(/[^\p{L}\p{N} _.\-]/gu, "").trim().slice(0, 16);
  return s && s !== "Guest" && s !== "Miner" ? s : undefined;
}

export function dailyLinkQuery(l: DailyLink): string {
  const q = new URLSearchParams({ daily: l.day });
  if (l.floor) q.set("floor", String(l.floor));
  const by = cleanShareName(l.by);
  if (by) q.set("by", by);
  return q.toString();
}

export function parseDailyLink(search: string): DailyLink | null {
  const q = new URLSearchParams(search);
  const day = q.get("daily");
  if (day === null) return null;
  const floor = Number(q.get("floor"));
  return {
    day: /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : "",
    floor: Number.isInteger(floor) && floor >= 1 && floor <= 99 ? floor : undefined,
    by: cleanShareName(q.get("by")),
  };
}

/** What the friend reads on arrival; a link from another day still leads to today's mine. */
export function dailyInviteCopy(l: DailyLink, today: string): { title: string; body: string } {
  const who = l.by ?? "A friend";
  const fresh = l.day === today;
  const where = fresh ? "today's mine" : "an earlier day's mine";
  return {
    title: l.floor ? `${who} reached floor ${l.floor} in ${where}.` : `${who} went down ${where}.`,
    body: fresh ? (l.floor ? "Same tunnels for both of you. Get deeper." : "Same tunnels for both of you.")
      : "That mine has shifted since. Today's is new: set a floor for them to beat.",
  };
}

/** The line on the share card and in the shared text. */
export const challengeLine = (floor: number): string => `Beat my floor ${Math.max(1, Math.round(floor))} in today's mine.`;
