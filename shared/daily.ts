/** Daily seeded run: everyone who picks "Daily" on the same UTC date descends the same mine. */
export function dailyId(d: Date = new Date()): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** FNV-1a over "stratum-daily:<YYYY-MM-DD>" -> uint32 run seed. */
export function dailySeed(id: string = dailyId()): number {
  let h = 0x811c9dc5;
  const s = `stratum-daily:${id}`;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
