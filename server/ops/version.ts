import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export interface VersionInfo { version: string; commit: string; branch?: string; deployedAt?: string; source: string }

/** Where auto-update.sh writes the deployed-version file (JSON). */
export const DATA_DIR = process.env.DATA_DIR ?? "/var/lib/stratum";

function pkgVersion(): string {
  // root package.json is the single source of truth (server/package.json is the fallback for server-only images)
  for (const rel of ["../../package.json", "../package.json"]) {
    try { const v = (JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8")) as { version?: string }).version; if (v) return v; } catch { /* next */ }
  }
  return "0.0.0";
}

let cached: VersionInfo | null = null;
let cachedMtime = 0;
export function getVersion(): VersionInfo {
  // deploys that skip the restart (docs/client-only) rewrite deployed-version: pick that up without a process restart
  if (cached?.source === "deployed-version") {
    try { if (statSync(process.env.VERSION_FILE ?? join(DATA_DIR, "deployed-version")).mtimeMs !== cachedMtime) cached = null; } catch { /* keep cached */ }
  }
  if (cached) return cached;
  const version = pkgVersion();
  const env = process.env.GIT_COMMIT || process.env.COMMIT_SHA;
  if (env) return (cached = { version, commit: env.slice(0, 40), source: "env" });
  const file = process.env.VERSION_FILE ?? join(DATA_DIR, "deployed-version");
  try {
    const j = JSON.parse(readFileSync(file, "utf8")) as { commit?: string; branch?: string; deployedAt?: string };
    if (j.commit) return (cachedMtime = statSync(file).mtimeMs, cached = { version, commit: j.commit, branch: j.branch, deployedAt: j.deployedAt, source: "deployed-version" });
  } catch { /* not deployed via auto-update */ }
  try {
    const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: new URL(".", import.meta.url).pathname, stdio: ["ignore", "pipe", "ignore"], timeout: 2000 }).toString().trim();
    return (cached = { version, commit, source: "git" });
  } catch { return (cached = { version, commit: "unknown", source: "none" }); }
}
