/** Anonymous run stats: what gets counted, what never does, and that the numbers need the key. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";

const dir = mkdtempSync(join(tmpdir(), "sz-runstats-"));
process.env.DATA_DIR = dir;
process.env.STATS_KEY_SHA256 = createHash("sha256").update("k").digest("hex");
const { GameRoom } = await import("../rooms/GameRoom");
const { handleStatsRequest, initRunStats, runRows, runStats } = await import("../ops/runStats");
const file = join(dir, "run-stats.jsonl");
initRunStats(file);

const sock = () => ({ readyState: 1, OPEN: 1, bufferedAmount: 0, send() {}, close() {} }) as never;
let n = 0;
function room(players: { device?: "phone" | "desktop"; auto?: boolean; visit?: { back: boolean; ranToday: boolean; runs: number }; via?: "invite" }[], start = true) {
  const r = new GameRoom(`ST${++n}`);
  r.dispose(); // no tick loop: the test drives it
  const ps = players.map((o, i) => r.join(sock(), { roomCode: r.code, name: `Secretname${i}`, character: {} as never, ...o })!);
  if (start) r.handleMessage(ps[0]!, { t: "start" } as never);
  return { r, ps };
}

// a squad: one presses leave, one closes the page, the last is downed by a named hazard and wipes
{
  const { r, ps: [a, b, c] } = room([{ device: "phone" }, { device: "desktop" }, {}]);
  r.handleLeave(a!, a!.ws!);
  runStats.dropped(b!, 1001);
  r.handleDisconnect(b!, b!.ws!);
  r.removePlayer(b!); // grace expired
  c!.secondWindUsedFloor = r.floor;
  r.damagePlayer(c!, 9999, c!.x, c!.z, 0, "gas");
  r.testEnd("wipe");
  r.removePlayer(c!);
  assert.deepEqual(runRows().map((x) => [x.end, x.device, x.squad, x.cause]), [["quit", "phone", 3, undefined], ["closed", "desktop", 3, undefined], ["wipe", "unknown", 3, "gas"]]);
}
// lost connection, a clean extract, and someone who never pressed start
{
  const { r, ps: [a] } = room([{}]);
  r.handleDisconnect(a!, a!.ws!); r.removePlayer(a!);
  const two = room([{}]);
  two.r.testEnd("extract");
  const three = room([{ device: "phone" }], false);
  three.r.handleLeave(three.ps[0]!, three.ps[0]!.ws!);
  assert.deepEqual(runRows().slice(3).map((x) => x.end), ["lost", "extract", "lobby"]);
}
// coming back: the second run of a visit is numbered, not counted as another person, and the link counts once
{
  const before = runRows().length;
  const { r, ps: [a] } = room([{ visit: { back: true, ranToday: false, runs: 0 }, via: "invite" }]);
  r.testEnd("extract"); r.handleMessage(a!, { t: "return_hub" } as never); r.tick += 1000; r.handleMessage(a!, { t: "start", mode: "daily" } as never); r.testEnd("wipe");
  assert.deepEqual(runRows().slice(before).map((x) => [x.nth, x.firstToday, x.back, x.via, x.mode]), [[1, true, true, "invite", "normal"], [2, false, true, undefined, "daily"]]);
}
// automated browsers: neither their rows nor the rest of their squad's run
{
  const before = runRows().length;
  const { r, ps: [a] } = room([{ auto: true }, {}]);
  r.testEnd("extract"); r.handleLeave(a!, a!.ws!);
  assert.equal(runRows().length, before);
}
// nothing identifying on disk, and the file reloads
const saved = readFileSync(file, "utf8");
assert.doesNotMatch(saved, /Secretname|ST\d|"id"|token/);
const count = runRows().length;
initRunStats(file);
assert.equal(runRows().length, count);

const get = (url: string, key?: string) => {
  let code = 0, body = "";
  const res = { writeHead: (c: number) => { code = c; }, end: (b?: string) => { body = b ?? ""; } } as unknown as ServerResponse;
  handleStatsRequest({ url, method: "GET", headers: key ? { authorization: `Bearer ${key}` } : {} } as unknown as IncomingMessage, res);
  return { code, body };
};
assert.equal(get("/api/stats/data").code, 401);
assert.equal(get("/api/stats/data", "wrong").code, 401);
assert.match(get("/api/stats/data?days=1", "k").body, /What put people down[\s\S]*gas/);
assert.match(get("/api/stats/data", "k").body, /earlier day<\/td><td>1 \(100%\)[\s\S]*Runs per visit<\/td><td>2\.0[\s\S]*invite link<\/td><td>1</);
assert.doesNotMatch(get("/api/stats").body, /gas/);
console.log("runStats ok");
process.exit(0);
