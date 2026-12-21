import { testEnv } from "./seed.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
/**
 * Progression systems: Dread Card draft (offer/vote/majority/timeout), contracts, themes, clasp, Testimony at run_end.
 *   npx tsx server/test/progression.ts      (npm run test:progression -w server)
 */
import { spawn, type ChildProcess } from "node:child_process";
import { WebSocket } from "ws";
import type { CharacterConfig, ClientMsg, ServerMsg } from "@stratum/shared";

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const PORT = 21000 + Math.floor(Math.random() * 900);
const ROOM = "PROGTEST";
const CHAR: CharacterConfig = { bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc", outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic" };
let server: ChildProcess | null = null;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fail = (m: string): never => { console.error("FAIL: " + m); server?.kill(); process.exit(1); };
const check = (c: unknown, m: string) => { if (!c) fail(m); else console.log("  ok  " + m); };
const api = async (cmd: string, params: Record<string, string | number> = {}): Promise<Json> =>
  (await fetch(`http://127.0.0.1:${PORT}/__test/${cmd}?${new URLSearchParams({ room: ROOM, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) })}`)).json();
async function waitFor(c: () => boolean, ms: number, what: string) { const end = Date.now() + ms; while (Date.now() < end) { if (c()) return; await sleep(25); } fail("timeout waiting for " + what); }

class Bot {
  ws!: WebSocket; id = ""; msgs: ServerMsg[] = []; seq = 0;
  connect(name: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
      this.ws.on("message", (d) => { const m = JSON.parse(d.toString()) as ServerMsg; this.msgs.push(m); if (m.t === "joined") this.id = m.id; });
      this.ws.on("error", reject);
      this.ws.on("open", () => { this.send({ t: "join", roomCode: ROOM, name, character: CHAR }); const t = setInterval(() => { if (this.id) { clearInterval(t); resolve(); } }, 20); });
    });
  }
  send(m: ClientMsg) { this.ws.send(JSON.stringify(m)); }
  idle() { this.send({ t: "input", seq: ++this.seq, dt: 0.05, move: [0, 0], yaw: 0, pitch: 0, headlamp: true, crouch: false, sprint: false }); }
  of<T extends ServerMsg["t"]>(t: T): Array<Extract<ServerMsg, { t: T }>> { return this.msgs.filter((m) => m.t === t) as never; }
}

async function main() {
  server = spawn(process.execPath, ["--import", "tsx", "index.ts"], {
    cwd: new URL("..", import.meta.url).pathname, env: { ...process.env, PORT: String(PORT), ...testEnv(), DATA_DIR: mkdtempSync(join(tmpdir(), "sz-prog-")) }, stdio: ["ignore", "pipe", "inherit"],
  });
  let up = false;
  server.stdout!.on("data", (d) => { if (String(d).includes("server on")) up = true; });
  await waitFor(() => up, 15000, "server start");

  const a = new Bot(), b = new Bot();
  await a.connect("Alpha"); await b.connect("Bravo");
  const keep = setInterval(() => { a.idle(); b.idle(); }, 50);
  a.send({ t: "start", mode: "normal", tier: 3 });
  await waitFor(() => a.of("floor_init").length > 0 && b.of("floor_init").length > 0, 4000, "run start");
  const fi = a.of("floor_init")[0]!;
  check(!!fi.theme && !!fi.title, `floor_init carries theme (${fi.theme}) and title`);
  check((fi.contracts?.length ?? 0) === 2, "floor_init carries two contracts");
  check(!fi.tier, "guest tier request is clamped to Standard");
  check((await api("progress")).tier === 0, "server tier is 0 for a fresh guest");

  // ── draft: both vote the second offer -> that card applies on floor 2
  await api("advance");
  await waitFor(() => a.of("cards_offer").length > 0 && b.of("cards_offer").length > 0, 2000, "cards_offer to both");
  const offer = a.of("cards_offer")[0]!;
  check(offer.offers.length === 3 && new Set(offer.offers.map((o) => o.id)).size === 3, "three distinct card offers");
  check(JSON.stringify(offer.offers) === JSON.stringify(b.of("cards_offer")[0]!.offers), "both miners see the same offers");
  a.send({ t: "card_vote", id: "not_a_card" });
  b.send({ t: "card_vote", id: offer.offers[1]!.id });
  await sleep(150);
  check((await api("progress")).draft?.votes === 1, "invalid vote ignored, valid vote counted");
  a.send({ t: "card_vote", id: offer.offers[1]!.id });
  await waitFor(() => a.of("floor_init").length >= 2, 3000, "floor 2 after unanimous vote");
  const fi2 = a.of("floor_init")[1]!;
  check(fi2.floor === 2 && JSON.stringify(fi2.cards) === JSON.stringify([offer.offers[1]!.id]), "elected card is active on floor 2");
  check(a.of("cards_offer").at(-1)!.picked === offer.offers[1]!.id, "final cards_offer names the pick");

  // ── draft: tie goes to the host (Alpha); timeouts are covered by the shared tests
  await api("advance");
  await waitFor(() => a.of("cards_offer").length >= 4, 2000, "second offer");
  const o2 = a.of("cards_offer").at(-1)!;
  check(!o2.offers.some((o) => o.id === offer.offers[1]!.id), "taken cards are never re-offered");
  a.send({ t: "card_vote", id: o2.offers[0]!.id });
  b.send({ t: "card_vote", id: o2.offers[2]!.id });
  // leaving floor 2 also opens the shaft vote (depth C1)
  await waitFor(() => a.of("shaft_offer").length > 0, 2000, "shaft offer");
  a.send({ t: "shaft_vote", id: "deep" }); b.send({ t: "shaft_vote", id: "deep" });
  await waitFor(() => a.of("floor_init").length >= 3, 3000, "floor 3 after tie");
  check(a.of("floor_init")[2]!.cards!.at(-1) === o2.offers[0]!.id, "host breaks a tied vote");
  check(a.of("floor_init")[2]!.shaft === "deep", "the voted shaft leads to floor 3");

  // ── contracts + clasp + testimony
  await api("wipe", { reason: "extract" });
  await waitFor(() => a.of("run_end").length > 0, 3000, "run_end");
  const end = a.of("run_end")[0]!;
  check(Array.isArray(end.testimony) && end.testimony.length > 0, "run_end carries Testimony");
  check(end.testimony!.every((e, i, arr) => i === 0 || arr[i - 1]!.tMs <= e.tMs), "Testimony is chronological");
  check(end.cards?.length === 2, "run_end lists the cards taken");
  check(end.stats?.cards?.length === 2, "stats record the cards");
  check(Array.isArray(end.superlatives), "run_end carries superlatives");
  clearInterval(keep);
  a.ws.close(); b.ws.close();
  console.log("progression OK");
  server.kill();
  process.exit(0);
}
main().catch((e) => fail(String(e?.stack ?? e)));
