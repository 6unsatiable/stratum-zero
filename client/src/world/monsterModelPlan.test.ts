import { modelIdFor, modelAllowed, pickModelEntities, clipFor, isLoopClip, whisperMarkAt, MODEL_IDS, MAX_MODELS, MODEL_ENTER_M, MODEL_LEAVE_M, WHISPER_MARKS } from "./monsterModelPlan";
import type { AnimKind } from "./monsterAnim";

let n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { console.error("FAIL:", m); process.exit(1); } };
const eq = <T,>(a: T, b: T, m: string) => ok(a === b, `${m}: got ${String(a)}, want ${String(b)}`);

// apex variants map to their own meshes, everything else is the base mesh
eq(modelIdFor("static_husk", 2), "matron_static", "apex husk");
eq(modelIdFor("spiral_hound", 2), "alpha_spiral", "apex hound");
eq(modelIdFor("static_husk", 1), "static_husk", "elite husk");
eq(modelIdFor("foreman", 2), "foreman", "no other apex mesh");
ok(MODEL_IDS.length >= 11 && ["lamp_eater", "hollow_miner"].every((id) => (MODEL_IDS as readonly string[]).includes(id)), "11 base models plus wave 1");

// gate: Scares Off => sprites; Soft / reduce-flicker => no Occupant mesh; low tier => sprites; toggle off => sprites
const g = { enabled: true, lowTier: false, scare: 0, reducedFlicker: false };
ok(modelAllowed(g, "static_husk") && modelAllowed(g, "occupant"), "full scares: all meshes");
ok(!modelAllowed({ ...g, scare: 2 }, "static_husk"), "scares off: sprites");
ok(modelAllowed({ ...g, scare: 1 }, "static_husk") && !modelAllowed({ ...g, scare: 1 }, "occupant"), "soft: occupant sprite only");
ok(!modelAllowed({ ...g, reducedFlicker: true }, "occupant") && modelAllowed({ ...g, reducedFlicker: true }, "foreman"), "reduced flicker: occupant sprite");
ok(!modelAllowed({ ...g, lowTier: true }, "static_husk"), "low tier: sprites");
ok(!modelAllowed({ ...g, enabled: false }, "static_husk"), "toggle off: sprites");

// selection: nearest N inside range, boss first, hysteresis
const cands = Array.from({ length: 10 }, (_, i) => ({ id: "e" + i, dist: 3 + i * 2 }));
let s = pickModelEntities(cands);
eq(s.size, MAX_MODELS, "capped at MAX_MODELS");
ok(s.has("e0") && !s.has("e9"), "nearest win");
s = pickModelEntities([{ id: "far", dist: MODEL_ENTER_M + 1 }, { id: "near", dist: 5 }]);
ok(s.has("near") && !s.has("far"), "beyond enter range stays a sprite");
ok(pickModelEntities([{ id: "x", dist: MODEL_ENTER_M + 1, had: true }]).has("x"), "hysteresis keeps a mesh to leave range");
ok(!pickModelEntities([{ id: "x", dist: MODEL_LEAVE_M + 0.5, had: true }]).has("x"), "past leave range it swaps");
s = pickModelEntities([...cands, { id: "boss", dist: 20, boss: true }]);
ok(s.has("boss"), "boss gets a mesh before nearer grunts");
eq(pickModelEntities([]).size, 0, "empty");

// clip mapping against each file's real clip list (docs/monsters/MODELS.md)
const CLIPS: Record<string, string[]> = {
  static_husk: "idle walk tell strike stagger death emerge howl".split(" "),
  mimic: "idle spider_idle walk tell strike stagger death ceiling drop retreat break".split(" "),
  grinning_man: "idle walk run tell strike stagger death freeze peek retreat".split(" "),
  spiral_hound: "idle walk run tell strike stagger death emerge howl".split(" "),
  shadow_tall: "idle walk tell strike stagger death emerge peek retreat".split(" "),
  eye_cluster: "idle stare emerge death".split(" "),
  foreman: "idle walk run tell strike stagger roar chain".split(" "),
  occupant: "idle folded jolt retreat stagger emerge".split(" "),
};
const KINDS: AnimKind[] = ["idle", "walk", "stalk", "peek", "tell", "strike", "stagger", "howl", "emerge", "ceiling", "drop", "retreat", "jolt", "flee", "rush", "stare", "grin", "sniff", "lurk"];
for (const [id, clips] of Object.entries(CLIPS)) {
  const has = (c: string) => clips.includes(c);
  for (const k of KINDS) { const c = clipFor(k, id as never, has); ok(!!c && has(c.clip), `${id}/${k} resolves to a real clip`); }
}
const h = (id: string) => (c: string) => CLIPS[id]!.includes(c);
eq(clipFor("tell", "static_husk", h("static_husk"))!.clip, "tell", "tell");
eq(clipFor("howl", "foreman", h("foreman"))!.clip, "roar", "foreman howl is roar");
eq(clipFor("rush", "spiral_hound", h("spiral_hound"))!.clip, "run", "hound rush is run");
eq(clipFor("rush", "static_husk", h("static_husk"))!.clip, "walk", "husk has no run");
eq(clipFor("idle", "mimic", h("mimic"))!.clip, "spider_idle", "broken mimic idles as a spider");
eq(clipFor("ceiling", "mimic", h("mimic"))!.clip, "ceiling", "ceiling");
eq(clipFor("drop", "mimic", h("mimic"))!.clip, "drop", "drop");
eq(clipFor("jolt", "occupant", h("occupant"))!.clip, "jolt", "jolt");
eq(clipFor("lurk", "occupant", h("occupant"))!.clip, "folded", "folded");
eq(clipFor("stalk", "static_husk", h("static_husk"))!.rate, 0.65, "stalk slows the walk");
ok(clipFor("idle", "whisperer", () => false) === null, "no clips => null (marks only)");
ok(["idle", "walk", "run", "ceiling", "folded", "chain", "stare", "spider_idle"].every(isLoopClip) && !["tell", "strike", "jolt", "retreat", "death", "drop"].some(isLoopClip), "loop vs one-shot");

// whisperer: one mark at a time, cycles through all three
const seen = new Set<number>(); for (let t = 0; t < 10; t += 0.5) seen.add(whisperMarkAt(t));
eq(seen.size, WHISPER_MARKS.length, "all three marks cycle");
ok(whisperMarkAt(0, 7) < WHISPER_MARKS.length, "seeded index in range");

console.log(`monsterModelPlan ok (${n} checks)`);
