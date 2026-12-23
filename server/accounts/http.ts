import type { IncomingMessage, ServerResponse } from "node:http";
import { dailyId, dailyMutators, weeklyId, weeklyMutators } from "@stratum/shared";
import { accounts, type AccountService } from "./service";

/** JSON account API under /api/*. Mount from index.ts with `if (handleAccountsRequest(req, res)) return;`. */

const MAX_BODY = 4 * 1024;

export interface Limits { authMax: number; authWindowMs: number; registerMax: number; registerWindowMs: number; apiMax: number; apiWindowMs: number; /** password attempts per username across all IPs (slows distributed brute force) */ userMax?: number; userWindowMs?: number }
export const DEFAULT_LIMITS: Limits = { authMax: 10, authWindowMs: 60_000, registerMax: 5, registerWindowMs: 3600_000, apiMax: 120, apiWindowMs: 60_000, userMax: 20, userWindowMs: 900_000 };

class RateLimiter {
  private hits = new Map<string, number[]>();
  private sweep = Date.now();
  allow(key: string, max: number, windowMs: number): boolean {
    const now = Date.now();
    if (now - this.sweep > 60_000) { this.sweep = now; for (const [k, v] of this.hits) if (!v.length || now - v[v.length - 1]! > 3600_000) this.hits.delete(k); }
    const arr = (this.hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (arr.length >= max) { this.hits.set(key, arr); return false; }
    arr.push(now); this.hits.set(key, arr);
    return true;
  }
}

export function clientIp(req: IncomingMessage): string {
  if (process.env.TRUST_PROXY === "1") {
    const xr = req.headers["x-real-ip"];
    if (typeof xr === "string" && xr) return xr.trim().slice(0, 64);
    const xf = req.headers["x-forwarded-for"];
    if (typeof xf === "string" && xf) return xf.split(",").pop()!.trim().slice(0, 64);
  }
  return req.socket.remoteAddress ?? "?";
}

function readBody(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    let size = 0; const chunks: Buffer[] = []; let done = false;
    const finish = (v: Record<string, unknown> | null) => { if (!done) { done = true; resolve(v); } };
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) { finish(null); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => {
      try {
        const j = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
        finish(j && typeof j === "object" && !Array.isArray(j) ? (j as Record<string, unknown>) : null);
      } catch { finish(null); }
    });
    req.on("error", () => finish(null));
  });
}

function send(res: ServerResponse, status: number, body: unknown) {
  if (res.headersSent) return;
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" });
  res.end(JSON.stringify(body));
}

export function createAccountsHandler(svc: () => AccountService, limits: Limits = DEFAULT_LIMITS) {
  const rl = new RateLimiter();
  return function handle(req: IncomingMessage, res: ServerResponse): boolean {
    const path = req.url?.split("?")[0] ?? "";
    if (!path.startsWith("/api/")) return false;
    void route(path, req, res).catch((err) => { console.error("[accounts] handler error", err); send(res, 500, { error: "Server error" }); });
    return true;
  };

  async function route(path: string, req: IncomingMessage, res: ServerResponse) {
    const ip = clientIp(req);
    if (!rl.allow(`api:${ip}`, limits.apiMax, limits.apiWindowMs)) return send(res, 429, { error: "Too many requests" });
    const s = svc();
    const bearer = (): string => { const m = /^Bearer ([A-Za-z0-9_-]{20,128})$/.exec(String(req.headers.authorization ?? "")); return m ? m[1]! : ""; };
    const isGet = req.method === "GET", isPost = req.method === "POST";

    if (path === "/api/me" && isGet) {
      const a = s.accountFor(bearer());
      return a ? send(res, 200, s.profile(a)) : send(res, 401, { error: "Not signed in" });
    }
    if (path === "/api/today" && isGet) { // public, deterministic: the UTC day's forced mutator + the ISO week's contract mutators
      const dayId = dailyId(), weekId = weeklyId();
      return send(res, 200, { dayId, mutators: dailyMutators(dayId), weekId, weeklyMutators: weeklyMutators(weekId) });
    }
    if (path === "/api/daily/board" && isGet) return send(res, 200, { dayId: dailyId(), rows: s.dailyBoard(dailyId()) }); // public: names and depth only
    if (!isPost) return send(res, 404, { error: "Not found" });
    const body = await readBody(req);
    if (!body) return send(res, 400, { error: "Bad request" });

    switch (path) {
      case "/api/register": {
        if (!rl.allow(`reg:${ip}`, limits.registerMax, limits.registerWindowMs)) return send(res, 429, { error: "Too many attempts, try later" });
        const r = typeof body.guestKey === "string" || typeof body.guestId === "string" ? await s.registerFromGuest(body.username, body.password, body.guestKey, body.guestId) : await s.register(body.username, body.password);
        return r.ok ? send(res, 200, out(r)) : send(res, r.status, { error: r.error });
      }
      case "/api/login": case "/api/key-login": {
        if (!rl.allow(`auth:${ip}`, limits.authMax, limits.authWindowMs)) return send(res, 429, { error: "Too many attempts, try later" });
        if (path === "/api/login" && typeof body.username === "string" && !rl.allow(`user:${body.username.toLowerCase().slice(0, 32)}`, limits.userMax ?? 20, limits.userWindowMs ?? 900_000)) return send(res, 429, { error: "Too many attempts, try later" });
        const r = path === "/api/login" ? await s.login(body.username, body.password) : s.keyLogin(body.key);
        return r.ok ? send(res, 200, out(r)) : send(res, r.status, { error: r.error });
      }
      case "/api/logout": {
        const t = bearer(); if (t) s.store.destroySession(t);
        return send(res, 200, { ok: true });
      }
      case "/api/guest": {
        const w = s.guestWallet(body.guestId);
        return w ? send(res, 200, s.profileOf(w, undefined)) : send(res, 400, { error: "Bad request" });
      }
      case "/api/buy": case "/api/character": {
        const w = path === "/api/buy" && !bearer() ? s.guestWallet(body.guestId) : undefined;
        if (w) {
          const r = s.buyUpgrade(w, typeof body.id === "string" ? body.id.slice(0, 32) : "");
          return r === "ok" ? send(res, 200, s.profileOf(w, undefined)) : send(res, 400, { error: r === "poor" ? "Not enough cash" : r === "maxed" ? "Already maxed" : "Unknown upgrade" });
        }
        const a = s.accountFor(bearer());
        if (!a) return send(res, 401, { error: "Not signed in" });
        if (path === "/api/buy") {
          const r = s.buyUpgrade(a.meta, typeof body.id === "string" ? body.id.slice(0, 32) : "");
          if (r !== "ok") return send(res, 400, { error: r === "poor" ? "Not enough cash" : r === "maxed" ? "Already maxed" : "Unknown upgrade" });
        } else s.setCharacter(a.meta, body.character);
        return send(res, 200, s.profile(a));
      }
      default: return send(res, 404, { error: "Not found" });
    }
  }
}

function out(r: { sessionToken: string; accountKey?: string; username: string; profile: unknown }) {
  return { sessionToken: r.sessionToken, accountKey: r.accountKey, username: r.username, profile: r.profile };
}

export const handleAccountsRequest = createAccountsHandler(accounts);
