# Analytics (Umami) and bug tracking (GlitchTip) — setup

Both are optional and env-configured on the **game server** (systemd `Environment=` lines, see DEPLOY_LXC.md). Unset = off.

| Env var | Value |
|---|---|
| `UMAMI_HOST` | Base URL of your Umami, e.g. `https://umami.example.com` (no trailing slash) |
| `UMAMI_WEBSITE_ID` | Website ID (UUID) from Umami → Settings → Websites |
| `GLITCHTIP_DSN_SERVER` | DSN of the GlitchTip project `stratum-server` |
| `GLITCHTIP_DSN_CLIENT` | DSN of the GlitchTip project `stratum-client` |
| `ERROR_DEDUPE_MS` / `ERROR_MAX_PER_MIN` | optional; default 10 min dedupe, 30 events/min cap |

## Umami
1. Add a website named Stratum Zero with the game's domain.
2. Set the two env vars and restart the server. The client reads them from `/api/telemetry` at runtime (no rebuild).
3. Respects browser Do-Not-Track. Pageviews are auto-tracked; custom events:
   `run_start {floor, party}`, `floor_reached {floor, party}`, `run_extract` / `run_wipe {floor, party, carried, banked}`,
   `player_death {floor, party, cause}`, `webgl_context_lost`. `party` = co-op party size.
   Death cause is a real enemy id or `bleed`/`collapse`/`hallucination`/`unknown`; private enemies and hallucination details are never sent.

## GlitchTip (Sentry-compatible)
1. Create an organization with two projects: `stratum-server` (Node) and `stratum-client` (JavaScript).
2. Copy each project's DSN into the env vars above.
3. Server: every `level=error` log line (tick errors, handler errors, uncaught exceptions, `console.error`) is reported.
4. Browser: `window.onerror`, `unhandledrejection` and WebGL context loss POST to `/api/client-error` on the game server, which rate-limits per IP (30/min),
   dedupes, scrubs (path only, no query/hash), and forwards to the client project. The client DSN never reaches the browser. nginx already proxies `/api/` (body limit 8k).
5. Events are grouped by a fingerprint (message with ids/numbers stripped + top stack frame); a repeat inside the dedupe window is counted, not resent.
6. Metric: `stratum_client_errors_total` on `/metrics`.

## Run stats (on the game server, no setup)
`server/ops/runStats.ts` writes one anonymous line per miner per run to `$DATA_DIR/run-stats.jsonl`: US Eastern date, version, how it ended (extract, wipe, quit, closed page, lost connection, left the lobby), floor, cause, squad size, mode, phone/desktop, minutes, and for return counts: which run of the visit, first run of the day, played on an earlier day, came by link (the browser keeps its own count in `client/src/ops/visit.ts`; no id). No names, ids, room codes or IPs. Not recorded under `STRATUM_TEST`, or for any run containing an automated browser.
View at `/api/stats` with the owner's key (`/api/stats#key=...`); only the key's SHA-256 is in the code (`STATS_KEY_SHA256` overrides).
