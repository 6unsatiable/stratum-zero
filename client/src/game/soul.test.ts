import assert from "node:assert/strict";
import type { BarkLine, SoulEvent } from "@stratum/shared";
import { SoulDispatcher, SOUL_DEFAULTS, type SoulBase, type SoulQuietBase, type SoulShown } from "./soul";

/** The client soul dispatcher: data-driven line selection, Scares filter, quiet gates, cooldowns, exempt events, raw handlers. */
let t = 1000;
const mk = () => {
  const d = new SoulDispatcher();
  d.now = () => t; d.rng = () => 0;
  const base: SoulBase = { lucidity: 90, scare: 0, floor: 3, theme: "", soloOrParty: "solo", nearbyTeammates: 0 };
  const q: SoulQuietBase = { hp: 100, maxHp: 100, down: false, lucidity: 90, foremanActive: false, collapseFrac: 1, huntingEnemyM: Infinity };
  d.configure(() => base, () => q);
  const shown: SoulShown[] = []; d.setSink((s) => shown.push(s));
  return { d, base, q, shown };
};
const L = (id: string, on: BarkLine["on"], extra: Partial<BarkLine> = {}): BarkLine => ({ id, text: id + " {by}", reg: "wren", on, ...extra });

// a matching line reaches the sink with placeholders filled
{
  const { d, shown } = mk(); d.setTables([[L("w1", "paused", { ms: 1800 })]]);
  d.emit({ k: "paused", by: "Sam", self: false });
  assert.equal(shown.length, 1); assert.equal(shown[0]!.text, "w1 Sam"); assert.equal(shown[0]!.ms, 1800);
  assert.equal(d.emit({ k: "kill" }), null, "no line for an unwritten event");
}
// per-line cooldown and the global gap
{
  const { d, shown } = mk(); d.setTables([[L("a", "kill", { cooldownMs: 10_000 }), L("b", "kill", { cooldownMs: 10_000 })]]);
  d.emit({ k: "kill" }); assert.equal(shown.length, 1);
  t += 1000; d.emit({ k: "kill" }); assert.equal(shown.length, 1, "global gap blocks a second line");
  t += SOUL_DEFAULTS.gapMs; d.emit({ k: "kill" }); assert.equal(shown.length, 2); assert.notEqual(shown[0]!.line.id, shown[1]!.line.id, "the cooled-down line is skipped");
  t += SOUL_DEFAULTS.gapMs; d.emit({ k: "kill" }); assert.equal(shown.length, 2, "both lines are cooling down");
  t += 10_000; d.emit({ k: "kill" }); assert.equal(shown.length, 3, "a line returns after its cooldown");
}
// Scares setting
for (const scare of [0, 1, 2] as const) {
  const { d, base } = mk(); base.scare = scare; d.setTables([[L("w", "kill"), L("i", "kill", { reg: "intrusive", weight: 100 })]]);
  d.rng = () => 0.999; // would pick the heavy intrusive line when allowed
  t += 100_000; const s = d.emit({ k: "kill" });
  assert.equal(s?.line.id, scare === 0 ? "i" : "w", `scare ${scare} picks ${scare === 0 ? "i" : "w"}`);
}
// quiet gates: damage blocks everything for 8 s; intrusive also blocked by lucidity < 20
{
  const { d, q, shown } = mk(); d.setTables([[L("w", "kill", { cooldownMs: 0 }), L("i", "teammate_down", { reg: "intrusive", cooldownMs: 0 })]]);
  t += 100_000; d.noteDamage();
  assert.equal(d.emit({ k: "kill" }), null, "damage within 8 s: quiet() blocks the line");
  t += 8000; d.emit({ k: "kill" }); assert.equal(shown.length, 1, "8 s after damage the line shows");
  t += 10_000; q.lucidity = 10; assert.equal(d.emit({ k: "teammate_down", name: "x" }), null, "lucidity < 20 drops intrusive lines");
  q.lucidity = 90; q.huntingEnemyM = 12; assert.equal(d.emit({ k: "kill" }), null, "a hunter within 20 m blocks");
  q.huntingEnemyM = Infinity; q.foremanActive = true; assert.equal(d.emit({ k: "kill" }), null, "the Foreman blocks");
  q.foremanActive = false; d.emit({ k: "foreman_roar" }); assert.equal(d.emit({ k: "kill" }), null, "20 s after a roar is not yet quiet");
  t += 20_000; assert.ok(d.emit({ k: "kill" }), "quiet again 20 s after the roar");
}
// exempt events ignore the gates; raw handlers always fire (even when no line or when not quiet)
{
  const { d, q, shown } = mk(); d.setTables([[L("p", ["paused", "resumed"]), L("k", "kill")]]);
  const seen: string[] = []; const off = d.on((ev: SoulEvent, ctx) => seen.push(ev.k + (ctx.quiet ? ":q" : ":x")));
  t += 100_000; q.down = true;
  d.emit({ k: "paused", by: "A", self: true }); assert.equal(shown.length, 1, "paused is exempt from quiet");
  t += 10_000; assert.equal(d.emit({ k: "kill" }), null); assert.deepEqual(seen, ["paused:q", "kill:x"], "handlers see events with the quiet flag");
  off(); d.emit({ k: "kill" }); assert.equal(seen.length, 2, "unsubscribed");
}
// outside a run nothing happens
{
  const d = new SoulDispatcher(); d.configure(() => null, () => null);
  assert.equal(d.emit({ k: "floor_start" }), null);
}
// the shipped stub tables are used by default
{
  const d = new SoulDispatcher(); d.now = () => t += 100_000; d.rng = () => 0;
  d.configure(() => ({ lucidity: 90, scare: 0, floor: 1, theme: "", soloOrParty: "solo", nearbyTeammates: 0 }), () => ({ hp: 100, maxHp: 100, down: false, lucidity: 90, foremanActive: false, collapseFrac: 1, huntingEnemyM: Infinity }));
  assert.equal(d.emit({ k: "floor_start" })?.line.id, "bark_floor_start_count");
  assert.equal(d.emit({ k: "radio", id: "floor_open" })?.line.reg, "radio");
}
console.log("soul dispatcher tests passed");
