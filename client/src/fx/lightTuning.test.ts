// Run: npx tsx client/src/fx/lightTuning.test.ts
import { getLightTuning, effectiveRange, AMBIENT_BASE, darkGrade } from "./lightTuning";
import { BIOME_RAMPS } from "./biomePalettes";
const ok = (c: unknown, m: string) => { if (!c) throw new Error("FAIL: " + m); };
ok(effectiveRange(26, "seepage", 1) === 26 && effectiveRange(26, "seepage", 0.3) === 26, "full range >=30%");
ok(effectiveRange(26, "seepage", 0.29) < 6.1, "hard falloff under 30%");
const r0 = effectiveRange(26, "seepage", 0), r15 = effectiveRange(26, "seepage", 0.15);
ok(r0 >= 3.5 && r0 <= 4, "dead range 3.5-4m: " + r0);
ok(r0 < r15 && r15 < effectiveRange(14, "x", 0.29) + 0.01, "monotonic");
ok(getLightTuning("seepage", 0.1).angleMul < getLightTuning("seepage", 0.9).angleMul, "cone narrows");
ok(getLightTuning("seepage", 1).flicker === 0 && getLightTuning("seepage", 0.1).flicker > 0.5, "flicker with battery");
ok(Object.values(AMBIENT_BASE).every((v) => v < 5.1), "ambient lowered");
const k = Object.keys(BIOME_RAMPS); ok(k.length === 4 && new Set(k.map((b) => BIOME_RAMPS[b]![2])).size === 4, "distinct palettes");
ok(darkGrade(0.5, true, true).black < darkGrade(0.5, false, true).black, "phones crush less");
ok(darkGrade(1, false, true).black === 0 && darkGrade(1, false, true).expo > 1, "full brightness lifts");
ok(darkGrade(0, false, false).black === 0 && darkGrade(0, false, false).expo === 1, "hub untouched");
console.log("lightTuning ok");
