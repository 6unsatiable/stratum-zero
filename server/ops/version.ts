import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface VersionInfo { version: string; commit: string; branch?: string; deployedAt?: string; source: string }

/** Where auto-update.sh writes the deployed-version file (JSON). */
export const DATA_DIR = process.env.DATA_DIR ?? "/var/lib/stratum";

function pkgVersion(): string {
  try { return (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version?: string }).version ?? "0.0.0"; } catch { return "0.0.0"; }
}

let cached: VersionInfo | null = null;
export function getVersion(): VersionInfo {
  if (cached) return cached;
  const version = pkgVersion();
  const env = process.env.GIT_COMMIT || process.env.COMMIT_SHA;
  if (env) return (cached = { version, commit: env.slice(0, 40), source: "env" });
  const file = process.env.VERSION_FILE ?? join(DATA_DIR, "deployed-version");
  try {
    const j = JSON.parse(readFileSync(file, "utf8")) as { commit?: string; branch?: string; deployedAt?: string };
    if (j.commit) return (cached = { version, commit: j.commit, branch: j.branch, deployedAt: j.deployedAt, source: "deployed-version" });
  } catch { /* not deployed via auto-update */ }
  try {
    const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: new URL(".", import.meta.url).pathname, stdio: ["ignore", "pipe", "ignore"], timeout: 2000 }).toString().trim();
    return (cached = { version, commit, source: "git" });
  } catch { return (cached = { version, commit: "unknown", source: "none" }); }
}
