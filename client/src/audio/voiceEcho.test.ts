import { ECHO_MIN_AGE_MS, echoDelay, echoSpot, pickClip, type Clip } from "./voiceEcho";

const check = (c: unknown, m: string) => { if (!c) { console.error("FAIL: " + m); process.exit(1); } console.log("  ok  " + m); };

check(echoDelay(2, 0.5) === null, "Scares off: a voice is never borrowed");
check(echoDelay(1, 0)! === echoDelay(0, 0)! * 2 && echoDelay(0, 0)! >= 60_000, "soft comes half as often, never more than about once a minute");
const me = { x: 10, z: 10, yaw: 0 };
const s = echoSpot(me, { x: 5, z: 10 }, 0.5);
check(s.x > me.x + 8 && Math.abs(s.z - me.z) < 0.01, "it comes from the side the speaker is not on");
const b = echoSpot(me, undefined, 0);
check(b.z > me.z + 8, "your own voice comes from behind you");
const clips = [{ from: "a", buf: {} as AudioBuffer, at: 1000 }] as Clip[];
check(!pickClip(clips, 1000 + ECHO_MIN_AGE_MS - 1, 0) && pickClip(clips, 1000 + ECHO_MIN_AGE_MS, 0.99) === clips[0], "only old enough words come back");
