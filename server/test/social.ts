import { testEnv } from "./seed.js";
/**
 * Social + ops integration test: public room browser, chat (presets, filter, rate limit, mute), ready-up, kick,
 * chat privacy, /health /metrics /api/rooms and the ADMIN_TOKEN endpoints.   npm run test:social -w server
 */
import { spawn, type ChildProcess } from "node:child_process";
import { WebSocket } from "ws";
import type { CharacterConfig, ClientMsg, ServerMsg } from "@stratum/shared";
import { CHAT_MAX_LEN, QUICK_CHAT, filterText } from "../social/chat";

const PORT = 19000 + Math.floor(Math.random() * 900);
const HTTP = `http://127.0.0.1:${PORT}`;
const TOKEN = "test-admin-token";
const CHAR: CharacterConfig = {
  bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc",
  outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic",
};
let server: ChildProcess | null = null;
const fail = (m: string): never => { console.error("FAIL: " + m); server?.kill(); process.exit(1); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ok = (c: unknown, m: string) => { if (!c) fail(m); };
async function waitFor(f: () => boolean, ms: number, what: string) { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) fail("timeout: " + what); await sleep(15); } }

class Bot {
  ws!: WebSocket; id = ""; hostId = ""; chats: Extract<ServerMsg, { t: "chat" }>[] = []; notices: string[] = [];
  lobby: Extract<ServerMsg, { t: "lobby" }> | null = null; closed = 0; floorInit = false;
  constructor(readonly name: string, readonly room: string, readonly isPublic = false) {}
  connect(): Promise<void> {
    return new Promise((res, rej) => {
      this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
      this.ws.on("message", (raw) => {
        const m = JSON.parse(raw.toString()) as ServerMsg;
        if (m.t === "joined") { this.id = m.id; this.hostId = m.hostId; }
        else if (m.t === "lobby") { this.lobby = m; this.hostId = m.hostId; }
        else if (m.t === "chat") this.chats.push(m);
        else if (m.t === "notice") this.notices.push(m.text);
        else if (m.t === "floor_init") this.floorInit = true;
      });
      this.ws.on("close", (c) => { this.closed = c; });
      this.ws.on("error", rej);
      this.ws.on("open", () => {
        this.send({ t: "join", roomCode: this.room, name: this.name, character: CHAR, public: this.isPublic || undefined });
        const t = setInterval(() => { if (this.id) { clearInterval(t); res(); } }, 15);
        setTimeout(() => { clearInterval(t); rej(new Error("join timeout " + this.name)); }, 4000);
      });
    });
  }
  send(m: ClientMsg) { this.ws.send(JSON.stringify(m)); }
}

const get = async (path: string, headers: Record<string, string> = {}) => { const r = await fetch(HTTP + path, { headers }); return { status: r.status, text: await r.text() }; };
const post = async (path: string, body: unknown, token?: string) => {
  const r = await fetch(HTTP + path, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(() => ({})) as Record<string, unknown> };
};

function unit() {
  ok(filterText("hello   world") === "hello world", "whitespace collapse");
  ok(!/fuck/i.test(filterText("what the FUCK")), "profanity masked");
  ok(!/shit/i.test(filterText("sh1t happens")), "leetspeak masked");
  ok(!/fuck/i.test(filterText("f u c k")), "spaced masked");
  ok(filterText("class assassin") === "class assassin", "no Scunthorpe false positive on common words");
  ok(filterText("x".repeat(500)).length <= CHAT_MAX_LEN, "length limited");
  ok(filterText("see https://evil.example/x now") === "see [link] now", "links stripped");
  ok(filterText("a\u0000b\u202ec") === "a b c", "control/bidi stripped");
  ok(QUICK_CHAT.length >= 4 && QUICK_CHAT.every((q) => q.length <= CHAT_MAX_LEN), "presets sane");
}

async function main() {
  unit();
  server = spawn(process.execPath, ["--import", "tsx", "index.ts"], {
    cwd: new URL("..", import.meta.url).pathname, env: { ...process.env, ...testEnv(), PORT: String(PORT), ADMIN_TOKEN: TOKEN, LOG_LEVEL: "warn", DATA_DIR: "/nonexistent" }, stdio: ["ignore", "pipe", "inherit"],
  });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(HTTP + "/health")).ok) break; } catch { /* wait */ } await sleep(100); }

  // ── ops endpoints
  const h = JSON.parse((await get("/health")).text);
  ok(h.status === "ok" && typeof h.version === "string" && typeof h.commit === "string", "/health json with version+commit");
  ok((await get("/metrics")).text.includes("stratum_tick_ms_avg"), "/metrics has tick time");
  ok((await get("/admin/rooms")).status === 404 || (await get("/admin/rooms")).status === 401, "admin requires token");
  ok((await get("/admin/rooms", { authorization: "Bearer nope" })).status === 401, "admin rejects bad token");

  // ── public room browser
  ok(JSON.parse((await get("/api/rooms")).text).rooms.length === 0, "no rooms initially");
  const a = new Bot("Alice", "PUBR1", true); await a.connect();
  const priv = new Bot("Priv", "PRIV1"); await priv.connect();
  await sleep(1100); // /api/rooms is cached 1s
  let list = JSON.parse((await get("/api/rooms")).text).rooms as Array<{ code: string; players: number; host: string }>;
  ok(list.length === 1 && list[0]!.code === "PUBR1" && list[0]!.players === 1 && list[0]!.host === "Alice", "only the public room is listed: " + JSON.stringify(list));
  ok(!JSON.stringify(list).includes("PRIV1"), "private room hidden");
  // joiner from the list
  const b = new Bot("Bob", "PUBR1"); await b.connect();
  const c = new Bot("Cy", "PUBR1"); await c.connect();
  await waitFor(() => (a.lobby?.players.length ?? 0) === 3, 2000, "3 in lobby");
  ok(a.lobby!.public === true, "lobby reports public");
  await sleep(1100);
  list = JSON.parse((await get("/api/rooms")).text).rooms;
  ok(list[0]?.players === 3, "player count updated");

  // ── chat: presets, text, filter
  a.send({ t: "chat", preset: 0 });
  await waitFor(() => b.chats.length === 1 && c.chats.length === 1, 2000, "preset delivered");
  ok(b.chats[0]!.text === QUICK_CHAT[0] && b.chats[0]!.from === a.id && b.chats[0]!.name === "Alice", "preset text+sender");
  await sleep(1600);
  b.send({ t: "chat", text: "what the fuck is that" });
  await waitFor(() => a.chats.length === 2, 2000, "text delivered");
  ok(!/fuck/i.test(a.chats[1]!.text) && a.chats[1]!.text.startsWith("what the"), "filtered text: " + a.chats[1]!.text);
  // schema: chat messages carry only these keys (no game state can ride along)
  for (const m of [...a.chats, ...b.chats]) ok(Object.keys(m).every((k) => ["t", "from", "name", "text", "preset", "ts"].includes(k)), "chat schema: " + Object.keys(m));
  // oversized & invalid
  c.send({ t: "chat", text: "y".repeat(5000) });
  await waitFor(() => a.chats.length === 3, 2000, "long text delivered truncated");
  ok(a.chats[2]!.text.length <= CHAT_MAX_LEN, "server truncates");
  c.ws.send(JSON.stringify({ t: "chat", preset: 9999 })); // out-of-range preset
  c.ws.send(JSON.stringify({ t: "chat" }));
  await sleep(200);
  ok(a.chats.length === 3, "invalid chat ignored");

  // ── rate limit
  const before = b.chats.length;
  for (let i = 0; i < 20; i++) a.send({ t: "chat", text: "spam " + i });
  await sleep(500);
  const got = b.chats.length - before;
  ok(got >= 1 && got <= 5, `rate limit: bob got ${got} of 20`);
  ok(a.notices.some((n) => /too fast/i.test(n)), "sender told to slow down");

  // ── mute (per listener)
  await sleep(6500); // refill
  b.send({ t: "mute", id: a.id, muted: true });
  await sleep(100);
  const bN = b.chats.length, cN = c.chats.length;
  a.send({ t: "chat", text: "muted-probe" });
  await waitFor(() => c.chats.length === cN + 1, 2000, "cy still hears alice");
  await sleep(200);
  ok(b.chats.length === bN, "bob muted alice");
  b.send({ t: "mute", id: a.id, muted: false });

  // ── ready-up
  ok(!c.lobby!.players.find((p) => p.id === c.id)?.ready, "not ready initially");
  c.send({ t: "ready", ready: true });
  await waitFor(() => a.lobby!.players.find((p) => p.id === c.id)?.ready === true, 2000, "ready broadcast");

  // ── kick: only host, and kicked IP can't instantly return
  b.send({ t: "kick", id: c.id });
  await sleep(200);
  ok(a.lobby!.players.length === 3, "non-host cannot kick");
  a.send({ t: "kick", id: c.id });
  await waitFor(() => c.closed === 1008, 2000, "kicked socket closed");
  await waitFor(() => a.lobby!.players.length === 2, 2000, "kicked player removed");
  const c2 = new Bot("Cy2", "PUBR1");
  await c2.connect().then(() => fail("kicked ip should be refused"), () => {});

  // ── host can make room private; listing disappears
  a.send({ t: "room_opts", public: false });
  await sleep(1200);
  ok(JSON.parse((await get("/api/rooms")).text).rooms.length === 0, "room delisted when private");

  // ── chat during a run: still works, and snapshots/other messages unaffected
  a.send({ t: "start" });
  await waitFor(() => a.floorInit && b.floorInit, 4000, "run started");
  const n0 = b.chats.length;
  a.send({ t: "chat", preset: 3 });
  await waitFor(() => b.chats.length === n0 + 1, 2000, "chat in run");
  ok(b.chats.at(-1)!.text === QUICK_CHAT[3], "run chat text");

  // ── admin API
  const rooms = await get("/admin/rooms", { authorization: `Bearer ${TOKEN}` });
  const rj = JSON.parse(rooms.text) as { rooms: Array<{ code: string; players: unknown[] }> };
  ok(rooms.status === 200 && rj.rooms.some((r) => r.code === "PUBR1" && r.players.length === 2), "admin lists rooms");
  const nb = a.notices.length;
  ok((await post("/admin/notice", { text: "Maintenance soon" }, TOKEN)).status === 200, "admin notice");
  await waitFor(() => a.notices.length > nb && a.notices.at(-1) === "Maintenance soon", 2000, "notice delivered");
  ok((await post("/admin/notice", { text: "x" })).status === 401, "admin notice needs token");
  ok((await post("/admin/kick", { room: "PUBR1", player: "Bob", reason: "test" }, TOKEN)).status === 200, "admin kick");
  await waitFor(() => b.closed === 1008, 2000, "admin kick closed socket");
  const metrics = (await get("/metrics")).text;
  ok(/stratum_rooms \d+/.test(metrics) && /stratum_snapshot_bytes_total [1-9]/.test(metrics), "metrics reflect traffic");

  console.log("PASS social+ops");
  for (const x of [a, b, c, priv]) try { x.ws.close(); } catch { /* ignore */ }
  server.kill(); process.exit(0);
}
main().catch((e) => fail(String(e?.stack ?? e)));
