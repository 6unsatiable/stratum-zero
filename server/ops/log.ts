/** Structured JSON logger (one line per event). LOG_LEVEL=debug|info|warn|error (default info). */
export type Level = "debug" | "info" | "warn" | "error";
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const envLevel = (process.env.LOG_LEVEL ?? "info").toLowerCase() as Level;
let threshold = ORDER[envLevel] ?? ORDER.info;
export const setLogLevel = (l: Level) => { threshold = ORDER[l] ?? threshold; };

function ser(v: unknown): unknown {
  if (v instanceof Error) return { name: v.name, message: v.message, stack: v.stack?.split("\n").slice(0, 8).join("\n") };
  return v;
}

// A parent that exits first (test harness, `| head`, journald restart) closes our pipes; the shutdown log lines then fail with "write EPIPE".
// That is harmless noise, so swallow it instead of letting it become an uncaught 'error' event.
for (const st of [process.stdout, process.stderr]) st.on("error", (e: NodeJS.ErrnoException) => { if (e.code !== "EPIPE") throw e; });

let errorSink: ((msg: string, fields?: Record<string, unknown>) => void) | null = null;
/** errorReport registers here so every level=error line reaches the bug tracker. */
export const setErrorSink = (fn: typeof errorSink) => { errorSink = fn; };

export function log(level: Level, msg: string, fields?: Record<string, unknown>) {
  if (ORDER[level] < threshold) return;
  const rec: Record<string, unknown> = { ts: new Date().toISOString(), level, msg };
  if (fields) for (const [k, v] of Object.entries(fields)) rec[k] = ser(v);
  let line: string;
  try { line = JSON.stringify(rec); } catch { line = JSON.stringify({ ts: rec.ts, level, msg, note: "unserialisable fields" }); }
  (level === "error" || level === "warn" ? process.stderr : process.stdout).write(line + "\n");
  if (level === "error" && errorSink) { try { errorSink(msg, fields); } catch { /* never throw from logging */ } }
}

export const logger = {
  debug: (m: string, f?: Record<string, unknown>) => log("debug", m, f),
  info: (m: string, f?: Record<string, unknown>) => log("info", m, f),
  warn: (m: string, f?: Record<string, unknown>) => log("warn", m, f),
  error: (m: string, f?: Record<string, unknown>) => log("error", m, f),
};

/** Route console.* (used by game code and other modules) through the structured logger. */
export function patchConsole() {
  const fmt = (args: unknown[]): [string, Record<string, unknown> | undefined] => {
    const err = args.find((a) => a instanceof Error);
    const text = args.map((a) => (a instanceof Error ? a.message : typeof a === "string" ? a : JSON.stringify(a))).join(" ");
    return [text, err ? { err } : undefined];
  };
  console.log = (...a: unknown[]) => { const [m, f] = fmt(a); log("info", m, f); };
  console.info = console.log;
  console.debug = (...a: unknown[]) => { const [m, f] = fmt(a); log("debug", m, f); };
  console.warn = (...a: unknown[]) => { const [m, f] = fmt(a); log("warn", m, f); };
  console.error = (...a: unknown[]) => { const [m, f] = fmt(a); log("error", m, f); };
}
