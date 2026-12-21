import type { CharacterConfig, ServerMsg } from "@stratum/shared";
import { meta } from "../game/meta";

/** Account API client. Only the opaque session token lives in localStorage; cash/upgrades are server-owned. */
export type Profile = Extract<ServerMsg, { t: "profile" }>;
const KEY = "stratum-zero/account/v1";

export interface AuthOk { username: string; profile: Profile; accountKey?: string }

class AccountClient {
  token = "";
  username = "";

  constructor() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as { token?: string; username?: string } | null;
      if (s && typeof s.token === "string") { this.token = s.token; this.username = String(s.username ?? ""); }
    } catch { /* storage unavailable */ }
  }

  get loggedIn() { return !!this.token; }

  private persist() {
    try { if (this.token) localStorage.setItem(KEY, JSON.stringify({ token: this.token, username: this.username })); else localStorage.removeItem(KEY); } catch { /* ignore */ }
  }
  private drop() { this.token = ""; this.username = ""; this.persist(); }

  private async call(method: "GET" | "POST", path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
    try {
      const r = await fetch(path, {
        method,
        headers: { "content-type": "application/json", ...(this.token ? { authorization: `Bearer ${this.token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: r.status, json: (await r.json().catch(() => ({}))) as Record<string, unknown> };
    } catch { return { status: 0, json: { error: "Cannot reach the server" } }; }
  }

  private async auth(path: string, body: unknown): Promise<AuthOk | { error: string }> {
    const r = await this.call("POST", path, body);
    if (r.status !== 200 || typeof r.json.sessionToken !== "string") return { error: String(r.json.error ?? "Something went wrong") };
    this.token = r.json.sessionToken; this.username = String(r.json.username ?? "");
    this.persist();
    return { username: this.username, profile: r.json.profile as Profile, accountKey: typeof r.json.accountKey === "string" ? r.json.accountKey : undefined };
  }

  /** guestKey (optional): the guest's current websocket join token, so the server can carry guest progress over. */
  register(username: string, password: string, guestKey?: string) {
    return this.auth("/api/register", {
      username,
      password: password || undefined,
      ...(typeof guestKey === "string" && guestKey ? { guestKey } : {}),
    });
  }
  login(username: string, password: string) { return this.auth("/api/login", { username, password }); }
  keyLogin(key: string) { return this.auth("/api/key-login", { key }); }

  /** Validate the stored token. Returns the profile, null if signed out, "offline" if the server is unreachable. */
  async me(): Promise<Profile | null | "offline"> {
    if (!this.token) return null;
    const r = await this.call("GET", "/api/me");
    if (r.status === 200) return { ...(r.json as object), t: "profile" } as Profile;
    if (r.status === 401) { this.drop(); return null; }
    return "offline";
  }

  async logout() { const had = this.token; if (had) await this.call("POST", "/api/logout", {}); this.drop(); }

  async buy(id: string): Promise<Profile | null> {
    if (!this.token) return null;
    const r = await this.call("POST", "/api/buy", { id });
    return r.status === 200 ? { ...(r.json as object), t: "profile" } as Profile : null;
  }
  async setCharacter(character: CharacterConfig): Promise<void> { if (this.token) await this.call("POST", "/api/character", { character }); }
}

export const account = new AccountClient();

/** The name this player goes by in a room: the signed-in username, else the stored random "Guest NNNN". */
export function playerName(): string { return (account.loggedIn ? account.username : meta.data.name || "Guest").slice(0, 16); }
