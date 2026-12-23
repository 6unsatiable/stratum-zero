// Pure-logic tests for the pose layer. Run: npx tsx client/src/world/monsterAnim.test.ts (no DOM needed).
import { poseFor, deathPose, canonAnim, defaultDurMs, mutHas, mutationLook, MUT, poseCanvasPlan, isThreatAnim, hitFlash, hitLean, showsFlinch } from "./monsterAnim";
import type { EnemyId } from "@stratum/shared";

let n = 0;
const ok = (c: unknown, m: string) => { n++; if (!c) throw new Error("FAIL: " + m); };
const near = (a: number, b: number, e: number, m: string) => ok(Math.abs(a - b) <= e, `${m} (${a} vs ${b})`);
const ARCHS: EnemyId[] = ["shadow_tall", "eye_cluster", "static_husk", "mimic", "whisperer", "grinning_man", "spiral_hound", "foreman", "occupant"];
const ANIMS = ["idle", "walk", "stalk", "peek", "tell", "attack_tell", "strike", "attack", "lunge", "stagger", "howl", "roar", "emerge", "ceiling", "drop", "retreat", "jolt", "spider", "flee", "rush", "lurk", "stare", "grin", "sniff", "mimic_walk", "skitter", "???", undefined];

// aliases + unknown fallback
ok(canonAnim("attack_tell") === "tell" && canonAnim("lunge") === "strike" && canonAnim("attack") === "strike", "aliases");
ok(canonAnim("bogus") === "walk" && canonAnim(undefined) === "walk" && canonAnim(undefined, true) === "stagger", "fallbacks");
ok(isThreatAnim("tell") && !isThreatAnim("walk"), "threat");

// every anim x arch x time is finite, bounded, deterministic
for (const a of ARCHS) for (const an of ANIMS) for (const t of [0, 16, 80, 200, 450, 900, 5000]) {
  const p = poseFor(an, t, defaultDurMs(canonAnim(an), a), a, 0b1111111111110, 2, { time: 3.3, watched: true, side: -1 });
  for (const [k, v] of Object.entries(p)) if (typeof v === "number") ok(Number.isFinite(v), `finite ${an}/${a}/${t}/${k}`);
  ok(p.sx > 0 && p.sx < 2.2 && p.sy > 0 && p.sy < 2.2, `scale bounds ${an}/${a}/${t}: ${p.sx},${p.sy}`);
  ok(p.alpha >= 0 && p.alpha <= 1 && p.tint >= 0 && p.tint <= 1 && p.flash >= 0 && p.flash <= 1.01, `unit ranges ${an}`);
  ok(Math.abs(p.rz) < 1.2 && Math.abs(p.ox) < 0.7 && p.toCam >= 0 && p.toCam <= 0.8 && Math.abs(p.oy) < 1.6, `offset bounds ${an}`);
  const q = poseFor(an, t, defaultDurMs(canonAnim(an), a), a, 0b1111111111110, 2, { time: 3.3, watched: true, side: -1 });
  ok(JSON.stringify(p) === JSON.stringify(q), "deterministic");
}

// tell: eases in, red wash and glow rise, never below readable height, hound coils tighter than husk
const t0 = poseFor("tell", 0, 500, "static_husk"), t1 = poseFor("tell", 500, 500, "static_husk"), th = poseFor("tell", 260, 260, "spiral_hound");
ok(t0.sy > 0.99 && t1.sy < 0.84 && t1.sx > 1.12 && t1.tint > 0.49 && t1.glow > 0.79 && t1.frameSet === "tell", "husk tell curve");
ok(th.sy < t1.sy, "hound coils lower than husk");
// strike: stretches in the first 80 ms toward the camera then settles
const s40 = poseFor("strike", 80, 200, "static_husk"), s200 = poseFor("strike", 200, 200, "static_husk");
near(s40.sy, 1.28, 0.01, "strike stretch"); near(s40.toCam, 0.45, 0.01, "strike toCam"); ok(s200.sy < 1.06 && s200.toCam < 0.25, "strike settles");
// stagger: oscillation decays, flash fades by 90 ms
ok(poseFor("stagger", 10, 450, "mimic").flash > 0.8 && poseFor("stagger", 100, 450, "mimic").flash === 0, "stagger flash");
let early = 0, late = 0;
for (let t = 0; t < 120; t += 4) early = Math.max(early, Math.abs(poseFor("stagger", t, 450, "mimic").rz));
for (let t = 380; t < 450; t += 4) late = Math.max(late, Math.abs(poseFor("stagger", t, 450, "mimic").rz));
ok(early > 0.1 && late < early * 0.4, "stagger decays");
// emerge: grows from the floor, glints stay dark until 70 %
const e0 = poseFor("emerge", 0, 900, "static_husk"), e1 = poseFor("emerge", 900, 900, "static_husk"), e5 = poseFor("emerge", 450, 900, "static_husk");
ok(e0.sy < 0.1 && e0.oy < -1.3 && e0.glintK === 0 && e5.glintK === 0 && e1.sy > 0.99 && e1.oy > -0.01 && e1.glintK === 1, "emerge curve");
// ceiling / drop
ok(poseFor("ceiling", 0, 1000, "mimic").flipY, "ceiling flips");
ok(poseFor("drop", 0, 350, "mimic").fall === 0 && poseFor("drop", 350, 350, "mimic").fall === 1 && poseFor("drop", 175, 350, "mimic").fall < 0.3, "drop ease-in");
ok(poseFor("walk", 0, 1, "mimic").fall === -1, "no fall when not dropping");
// retreat fades; jolt holds frame 3 then 4 with hit-stop (no jitter) and 1.6x
ok(poseFor("retreat", 0, 1400, "occupant").alpha === 1 && poseFor("retreat", 700, 1400, "occupant").alpha === 0, "retreat fade");
const j0 = poseFor("jolt", 0, 350, "occupant"), j1 = poseFor("jolt", 300, 350, "occupant");
ok(j0.hold === 3 && j0.jit === 0 && j1.hold === 4 && j1.sx > 1.59 && j1.toCam > 0.69, "jolt hit-stop + scale");
// peek: narrow and offset by the side sign
const pk = poseFor("peek", 1000, 1800, "mimic", 0, 0, { side: -1 });
ok(pk.sx === 0.6 && pk.ox < -0.4 && pk.alpha === 0.6, "peek");

// mutations: bitmask helpers + looks
const mu = (1 << MUT.slag) | (1 << MUT.hollow);
ok(mutHas(mu, MUT.slag) && mutHas(mu, MUT.hollow) && !mutHas(mu, MUT.howler) && !mutHas(0, 1) && !mutHas(undefined, 1) && !mutHas(mu, 31), "mutHas");
const slag = mutationLook(1 << MUT.slag, 0), gaunt = mutationLook(1 << MUT.gaunt, 0), ash = mutationLook(1 << MUT.ashen, 0);
ok(slag.ember && slag.tint[0] === 1 && slag.tint[1] === 0.75 && slag.glow >= 0.4, "slag look");
ok(gaunt.sx === 0.8 && ash.tint[0] === 0.55 && ash.ash, "gaunt/ashen look");
ok(mutationLook(0, 1).size === 1.15 && mutationLook(0, 2).size === 1.4, "elite/apex size");
ok(mutationLook(mu, 1) === mutationLook(mu, 1), "look is cached (no per-frame alloc)");
// hollow: frozen mid-step while watched, faster when not
const hw = poseFor("walk", 0, 1000, "grinning_man", 1 << MUT.hollow, 0, { watched: true }), hu = poseFor("walk", 0, 1000, "grinning_man", 1 << MUT.hollow, 0, { watched: false });
ok(hw.fpsK === 0 && hw.jit === 0 && hw.hold >= 0 && hu.fpsK > 1.3 && hu.hold === -1, "hollow freeze");
// patient is silent (low jitter); sniffer puts its nose down
ok(poseFor("walk", 0, 1, "mimic", 1 << MUT.patient).jit < 0.4, "patient silent");
ok(poseFor("sniff", 0, 1, "spiral_hound", 1 << MUT.sniffer).sy < poseFor("sniff", 0, 1, "spiral_hound", 0).sy, "sniffer nose-down");
// death: 4 frames, collapses to 0.15, fades out
const d0 = deathPose(0, 900), d1 = deathPose(450, 900), d2 = deathPose(900, 900);
ok(d0.sy === 1 && d0.alpha === 1 && d0.deathFrame === 0 && d1.deathFrame === 2 && d2.deathFrame === 3 && Math.abs(d2.sy - 0.15) < 1e-9 && d2.alpha === 0 && deathPose(10, 900, -1).rz < 0, "death curve");
// canvas budget: low tier <= 3 extra canvases, full <= 5
ok(poseCanvasPlan(true).length <= 3 && poseCanvasPlan(false).length <= 5 && !poseCanvasPlan(true).includes("strike") && !poseCanvasPlan(true).includes("death"), "pose canvas budget");
// hit flash: 90 ms on, auto-reset, none without a hit (miss)
ok(hitFlash(0) === 1 && hitFlash(89) === 1 && hitFlash(90) === 0 && hitFlash(500) === 0 && hitFlash(-1) === 0 && hitFlash(NaN) === 0, "hit flash 90 ms then reset; none on miss");
ok(hitLean(-1).rz === 0 && hitLean(500).rz === 0 && hitLean(40).rz > 0 && hitLean(40).toCam < 0, "hit lean bounded");
ok(showsFlinch("walk", 0) && !showsFlinch("strike", 0) && !showsFlinch("tell", 50) && !showsFlinch("walk", 400) && !showsFlinch("walk", -1), "a hit convulses a monster, never one mid-attack");
console.log(`monsterAnim: ${n} assertions ok`);
