/**
 * Privacy-respecting analytics (self-hosted Umami) + client bug reporting.
 * - Umami host/website id come from the game server at runtime (/api/telemetry); unset = nothing is loaded or sent.
 * - Only coarse, public-to-the-whole-party facts are tracked. NEVER hallucination state: private entities, voices, fakes, lucidity.
 * - Errors are posted to our own server (/api/client-error), which dedupes, scrubs and forwards to GlitchTip.
 */
declare const __APP_VERSION__: string;
declare const __APP_COMMIT__: string;

type Props = Record<string, string | number | boolean>;
interface UmamiApi { track: (name: string, data?: Props) => void }
const w = window as unknown as { umami?: UmamiApi };

const dnt = () => navigator.doNotTrack === "1" || (window as unknown as { doNotTrack?: string }).doNotTrack === "1";
const queue: Array<[string, Props | undefined]> = [];
let umamiOn = false;

export function track(name: string, data?: Props) {
  if (dnt()) return;
  if (w.umami) { try { w.umami.track(name, data); } catch { /* analytics must never break the game */ } }
  else if (umamiOn && queue.length < 50) queue.push([name, data]);
}

async function initUmami() {
  if (dnt()) return;
  try {
    const r = await fetch("/api/telemetry", { cache: "no-store" });
    const cfg = (await r.json()) as { umami?: { host: string; id: string } };
    if (!cfg.umami || navigator.webdriver) return; // test browsers are not players
    umamiOn = true;
    const s = document.createElement("script");
    s.defer = true; s.src = `${cfg.umami.host}/script.js`;
    s.dataset.websiteId = cfg.umami.id; s.dataset.doNotTrack = "true"; s.dataset.excludeSearch = "true"; s.dataset.excludeHash = "true";
    s.onload = () => { for (const [n, d] of queue.splice(0)) track(n, d); };
    document.head.appendChild(s);
  } catch { /* offline / no config: analytics stay off */ }
}

// ---- bug reporting ----
const ctx = { floor: 0, mode: "" };
export const setErrorContext = (floor: number, mode: string) => { ctx.floor = floor; ctx.mode = mode; };
const sent = new Set<string>();
let budget = 10; // per page load

const NOISE = /ResizeObserver loop|^Script error\.?$|Non-Error promise rejection captured|extension:\/\//;

export function reportClientError(kind: string, message: string, stack = "") {
  if (!message || NOISE.test(message) || budget <= 0) return;
  const key = `${kind}|${message}|${stack.split("\n")[1] ?? ""}`;
  if (sent.has(key)) return;
  sent.add(key); budget--;
  const body = JSON.stringify({
    kind, message: message.slice(0, 500), stack: stack.slice(0, 3000), page: location.pathname, version: __APP_VERSION__, commit: __APP_COMMIT__,
    ua: navigator.userAgent.slice(0, 200), floor: ctx.floor, mode: ctx.mode,
  });
  try {
    if (!(navigator.sendBeacon && navigator.sendBeacon("/api/client-error", new Blob([body], { type: "application/json" })))) {
      void fetch("/api/client-error", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => {});
    }
  } catch { /* ignore */ }
}

export function initTelemetry() {
  window.addEventListener("error", (e) => {
    if (e.target && e.target !== window) return; // resource load failures are not code bugs
    reportClientError("error", e.message || String(e.error), (e.error as Error | undefined)?.stack ?? `at ${e.filename}:${e.lineno}:${e.colno}`);
  });
  window.addEventListener("unhandledrejection", (e) => {
    const r = e.reason as unknown;
    reportClientError("unhandledrejection", r instanceof Error ? r.message : String(r), r instanceof Error ? (r.stack ?? "") : "");
  });
  // webglcontextlost does not bubble: capture it at the document to see any canvas (main view, thumbnails)
  document.addEventListener("webglcontextlost", (e) => {
    reportClientError("webgl-context-lost", `WebGL context lost on #${(e.target as HTMLElement | null)?.id || "canvas"}`);
    track("webgl_context_lost");
  }, true);
  void initUmami();
}

/** Coarse death cause for analytics. Hallucinations/private entities collapse to a generic bucket so nothing private is sent. */
const PRIVATE = new Set(["shadow_tall", "eye_cluster", "whisperer"]);
export function deathCauseTag(c: { kind: string; id?: string } | null): string {
  if (!c) return "unknown";
  if (c.kind === "entity") return c.id && !PRIVATE.has(c.id) ? c.id : "unknown";
  if (c.kind === "phantom") return "hallucination";
  return c.kind;
}
