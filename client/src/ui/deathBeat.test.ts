import { beatBlack, beatMode, BEAT_S, LAMP_OUT_AT, lungeAmount, nextGoal } from "./deathBeat";

let fails = 0;
const check = (ok: boolean, m: string) => { if (!ok) { fails++; console.error("FAIL", m); } };

check(beatMode(0) === "full" && beatMode(1) === "plain" && beatMode(2) === "plain", "only Scares Full gets the lunge");
check(BEAT_S.full >= 2 && BEAT_S.full <= 3, "full beat is 2 to 3 s");
check(lungeAmount(0) === 0 && lungeAmount(LAMP_OUT_AT) === 1 && lungeAmount(9) === 1, "the killer arrives as the lamp dies");
check(beatBlack("full", LAMP_OUT_AT) === 0 && beatBlack("full", BEAT_S.full) === 1, "black only after the lunge");
check(beatBlack("plain", BEAT_S.plain) === 1, "plain fade reaches black");
check(nextGoal(3, 5) === "2 floors to your best (floor 5)", "gap to best");
check(nextGoal(4, 5) === "1 floor to your best (floor 5)", "singular");
check(nextGoal(5, 5) === "Floor 5 is your deepest. Reach floor 6.", "at best");
if (fails) throw new Error(`${fails} death beat checks failed`);
console.log("death beat ok");
