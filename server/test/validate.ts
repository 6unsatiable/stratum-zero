// Pure test of server/rooms/validate.ts for the P0 contract messages (no server process).
import { parseClientMsg } from "../rooms/validate";

let fails = 0;
const check = (c: unknown, m: string) => { if (!c) { fails++; console.error("FAIL " + m); } };
const CH = { bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc", outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic" };

// prefs
check(JSON.stringify(parseClientMsg({ t: "prefs", scare: 1 })) === '{"t":"prefs","scare":1}', "prefs scare 1");
check((parseClientMsg({ t: "prefs", scare: 9 }) as { scare: number }).scare === 2, "prefs clamps high to 2");
check((parseClientMsg({ t: "prefs", scare: -3 }) as { scare: number }).scare === 0, "prefs clamps low to 0");
check((parseClientMsg({ t: "prefs", scare: "x" }) as { scare: number }).scare === 0, "prefs garbage -> 0");
check((parseClientMsg({ t: "prefs", scare: 1.9 }) as { scare: number }).scare === 1, "prefs floors fractions");

// join.scare
const j = parseClientMsg({ t: "join", roomCode: "ABC", name: "x", character: CH, scare: 2 }) as { scare?: number };
check(j.scare === 2, "join carries scare");
check((parseClientMsg({ t: "join", roomCode: "ABC", name: "x", character: CH }) as { scare?: number }).scare === undefined, "join without scare stays undefined");
check((parseClientMsg({ t: "join", roomCode: "ABC", name: "x", character: CH, scare: 77 }) as { scare?: number }).scare === 2, "join scare clamped");

// start.mutators / weekly
const s1 = parseClientMsg({ t: "start", mode: "normal", mutators: ["glass_lamp", "glass_lamp", "pay_day", "one_pick", "hunted", "BAD ID", 5, "a;b"] }) as { mutators?: string[] };
check(JSON.stringify(s1.mutators) === '["glass_lamp","pay_day","one_pick"]', "start.mutators dedupes, filters, caps at 3: " + JSON.stringify(s1.mutators));
check((parseClientMsg({ t: "start" }) as { mutators?: string[] }).mutators === undefined, "start without mutators");
check((parseClientMsg({ t: "start", mutators: "glass_lamp" }) as { mutators?: string[] }).mutators === undefined, "start non-array mutators ignored");
check((parseClientMsg({ t: "start", mode: "daily", weekly: true }) as { weekly?: boolean }).weekly === true, "weekly with daily");
check((parseClientMsg({ t: "start", mode: "normal", weekly: true }) as { weekly?: boolean }).weekly === undefined, "weekly ignored outside daily");
check((parseClientMsg({ t: "start", tier: 99 }) as { tier: number }).tier === 3, "tier still clamps");

// trade
check(JSON.stringify(parseClientMsg({ t: "trade", op: "buy", id: "med_kit" })) === '{"t":"trade","op":"buy","id":"med_kit"}', "trade buy");
check(parseClientMsg({ t: "trade", op: "steal", id: "x" }) === null, "trade unknown op rejected");
check(parseClientMsg({ t: "trade", op: "buy", id: "../etc" }) === null, "trade bad id rejected");
check(parseClientMsg({ t: "trade", op: "buy" }) === null, "trade buy needs an id");
check(parseClientMsg({ t: "trade", op: "close" }) !== null, "trade close needs no id");
check(parseClientMsg({ t: "trade", op: "sell", id: "x".repeat(60) }) === null, "trade id length bounded");

// set_loadout
const l = parseClientMsg({ t: "set_loadout", perks: ["second_wind", "packrat", "haggler", "echo_ward"], startItem: "med_kit" }) as { perks: string[]; startItem: string | null };
check(l.perks.length === 3 && l.startItem === "med_kit", "loadout caps perks at 3");
check((parseClientMsg({ t: "set_loadout", perks: "no", startItem: 5 }) as { perks: string[]; startItem: string | null }).startItem === null, "loadout garbage -> empty");

// existing messages untouched
check(parseClientMsg({ t: "drop", slot: 2, from: "pack" }) !== null, "drop still parses");
check(parseClientMsg({ t: "nope" }) === null, "unknown still null");

if (fails) { console.error(`${fails} validate check(s) failed`); process.exit(1); }
console.log("validate ok");
