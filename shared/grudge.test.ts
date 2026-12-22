import { GRUDGE_MAX_RANK, GRUDGE_PACK_CAP, grudgePack, grudgeBounty, nextGrudge, sanitizeGrudge, type Grudge } from "./grudge";

const check = (c: unknown, m: string) => { if (!c) { console.error("FAIL: " + m); process.exit(1); } console.log("  ok  " + m); };

let g: Grudge | undefined = nextGrudge(undefined, "spiral_hound", 1, 3);
check(g?.rank === 1 && g.floor === 2, "a first death starts a grudge, never on floor 1");
g = nextGrudge(g, "static_husk", 6, 0);
check(g?.arch === "spiral_hound", "another monster does not steal the grudge");
for (let i = 0; i < 5; i++) g = nextGrudge(g, "spiral_hound", 4, 9);
check(g?.rank === GRUDGE_MAX_RANK && g.floor === 4, "the same kind grows, capped");
check(nextGrudge(undefined, "foreman", 5, 0) === undefined && nextGrudge(undefined, "hollow_miner", 5, 0) === undefined, "the Foreman and squad-only kinds hold no grudge");
check(sanitizeGrudge({ arch: "nope", name: "x" }) === undefined && sanitizeGrudge({ arch: "mimic", name: "x", floor: -4, rank: 99 })?.rank === GRUDGE_MAX_RANK, "damaged saves are dropped or clamped");
check(grudgeBounty(3, 1) > 0 && grudgeBounty(999, 3) === 600, "bounty is capped");
check(grudgePack(undefined, 300) === 150 && grudgePack(900, 5000) === GRUDGE_PACK_CAP && sanitizeGrudge({ arch: "mimic", name: "x", pack: 80 })?.pack === 80, "lost loot is halved, capped and saved");
