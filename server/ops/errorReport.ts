/**
 * Bug tracking: forwards server exceptions and client-reported errors to a self-hosted GlitchTip / Sentry-compatible tracker.
 * Configure GLITCHTIP_DSN_SERVER (server exceptions) and GLITCHTIP_DSN_CLIENT (browser errors), e.g. https://<key>@glitch.example.com/1. Unset = errors only go to the JSON log (no network).
 * Dependency-free: posts the Sentry "store" JSON directly. Events are deduped by fingerprint (one send per window, repeats counted),
 * globally rate-limited, and scrubbed (no URL query/hash, no player names, nothing from private hallucination state).
 */
import { createHash } from "node:crypto";
import { logger, setErrorSink } from "./log";
import { counters } from "./metrics";
import { getVersion } from "./version";

const DEDUPE_MS = Number(process.env.ERROR_DEDUPE_MS ?? 10 * 60_000);
const MAX_PER_MIN = Number(process.env.ERROR_MAX_PER_MIN ?? 30);

export interface Dsn { endpoint: string; auth: string }
export function parseDsn(dsn: string | undefined): Dsn | null {
  if (!dsn) return null;
  try {
    const u = new URL(dsn);
    const projectId = u.pathname.split("/").filter(Boolean).pop();
    if (!u.username || !projectId) return null;
    const base = u.pathname.replace(/\/[^/]*\/?$/, "");
    return { endpoint: `${u.protocol}//${u.host}${base}/api/${projectId}/store/`, auth: `Sentry sentry_version=7, sentry_client=stratum-zero/1, sentry_key=${u.username}` };
  } catch { return null; }
}

const dsns: Record<"server" | "client", Dsn | null> = { server: parseDsn(process.env.GLITCHTIP_DSN_SERVER ?? process.env.GLITCHTIP_DSN), client: parseDsn(process.env.GLITCHTIP_DSN_CLIENT) };
export const trackerEnabled = () => !!(dsns.server || dsns.client);
export const _setDsnForTest = (src: "server" | "client", d: string | undefined) => { dsns[src] = parseDsn(d); };

const seen = new Map<string, { at: number; repeats: number }>();
let minuteStart = 0, minuteCount = 0;
export const _resetForTest = () => { seen.clear(); minuteStart = 0; minuteCount = 0; };

export type Source = "server" | "client";
export interface Report { source: Source; type: string; message: string; stack?: string; extra?: Record<string, unknown> }

export const fingerprint = (r: Pick<Report, "source" | "type" | "message" | "stack">): string => {
  const frame = (r.stack ?? "").split("\n").map((s) => s.trim()).find((s) => /^at |@/.test(s)) ?? "";
  // numbers/hex ids in messages (room codes, ticks) would split one bug into many groups
  const msg = r.message.replace(/0x[0-9a-f]+|\b\d+\b|\b[A-Z0-9]{4,6}\b/g, "#").slice(0, 200);
  return createHash("sha1").update(`${r.source}|${r.type}|${msg}|${frame.replace(/:\d+:\d+\)?$/, "")}`).digest("hex").slice(0, 16);
};

/** Returns "send" (first of its group, or its window expired), or "drop" (duplicate / rate limited). */
export function admit(fp: string, now = Date.now()): { verdict: "send" | "drop"; repeats: number } {
  const s = seen.get(fp);
  if (s && now - s.at < DEDUPE_MS) { s.repeats++; return { verdict: "drop", repeats: 0 }; }
  if (now - minuteStart > 60_000) { minuteStart = now; minuteCount = 0; }
  if (minuteCount >= MAX_PER_MIN) return { verdict: "drop", repeats: 0 };
  minuteCount++;
  const repeats = s?.repeats ?? 0;
  seen.set(fp, { at: now, repeats: 0 });
  if (seen.size > 500) for (const [k, v] of seen) if (now - v.at > DEDUPE_MS) seen.delete(k);
  return { verdict: "send", repeats };
}

export function scrubUrl(u: unknown): string { try { const x = new URL(String(u), "http://x"); return x.pathname; } catch { return ""; } }

export function reportError(r: Report): void {
  try {
    if (r.source === "client") counters.clientErrors++;
    const fp = fingerprint(r);
    const a = admit(fp);
    if (a.verdict === "drop") return;
    const dsn = dsns[r.source];
    if (!dsn) return;
    const v = getVersion();
    const frames = (r.stack ?? "").split("\n").slice(0, 12).join("\n");
    const event = {
      event_id: createHash("sha1").update(fp + Date.now() + Math.random()).digest("hex").slice(0, 32),
      timestamp: Date.now() / 1000, platform: "javascript", level: "error", logger: r.source,
      release: `stratum-zero@${v.version}`, environment: process.env.NODE_ENV ?? "production", server_name: undefined,
      fingerprint: [fp],
      exception: { values: [{ type: r.type, value: r.message.slice(0, 500), stacktrace: undefined }] },
      message: r.message.slice(0, 500),
      tags: { source: r.source, commit: v.commit ?? "?" },
      extra: { ...r.extra, stack: frames, repeatsSinceLast: a.repeats || undefined },
    };
    void fetch(dsn.endpoint, { method: "POST", headers: { "content-type": "application/json", "x-sentry-auth": dsn.auth }, body: JSON.stringify(event), signal: AbortSignal.timeout(5000) })
      .then((res) => { if (!res.ok) logger.warn("error tracker rejected event", { status: res.status }); })
      .catch((e) => logger.warn("error tracker unreachable", { err: String(e?.message ?? e) }));
  } catch { /* the reporter must never throw */ }
}

/** Called by the structured logger for every level=error line (covers tick errors, handler errors, uncaught exceptions, console.error). */
export function reportFromLog(msg: string, fields?: Record<string, unknown>): void {
  const err = fields && typeof fields.err === "object" && fields.err ? (fields.err as { name?: string; message?: string; stack?: string }) : null;
  const { err: _e, ...rest } = fields ?? {};
  reportError({ source: "server", type: err?.name ?? "Error", message: err?.message ? `${msg}: ${err.message}` : msg, stack: err?.stack, extra: rest });
}

setErrorSink(reportFromLog);
