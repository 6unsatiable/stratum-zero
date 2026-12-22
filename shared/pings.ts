/**
 * B18 typed pings. The pinger's client says what it is looking at (it may be something only they can see, which is the
 * point: the squad has to work out whether it is real). The server trusts nothing but the kind and a shortened distance.
 */
export type PingKind = "here" | "danger" | "loot" | "door";
const KINDS: readonly PingKind[] = ["here", "danger", "loot", "door"];

export const encodePingHint = (kind: PingKind, dist: number): string => `${kind}@${dist.toFixed(1)}`;

export function parsePingHint(hint: string | undefined): { kind: PingKind; dist: number } {
  const [k, d] = (hint ?? "").split("@");
  const kind = KINDS.find((x) => x === k) ?? "here";
  const dist = Number(d);
  return { kind, dist: kind !== "here" && Number.isFinite(dist) && dist > 0 ? dist : Infinity };
}
