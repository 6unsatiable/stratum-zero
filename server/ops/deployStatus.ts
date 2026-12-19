import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** Public, non-sensitive summary of the last deploy, written by deploy/auto-update.sh to $DATA_DIR/deploy-status.json. */
export interface DeployStatus { commit: string; time: string; ok: boolean; checks: Record<string, boolean>; lastError: string | null }

let cache: { at: number; mtime: number; value: DeployStatus | null } | null = null;

export function readDeployStatus(): DeployStatus | null {
  const now = Date.now();
  if (cache && now - cache.at < 5000) return cache.value;
  const file = process.env.DEPLOY_STATUS_FILE ?? join(process.env.DATA_DIR ?? "/var/lib/stratum", "deploy-status.json");
  let value: DeployStatus | null = null;
  try {
    if (statSync(file).size < 8192) {
      const j = JSON.parse(readFileSync(file, "utf8")) as Partial<DeployStatus>;
      const checks: Record<string, boolean> = {};
      if (j.checks && typeof j.checks === "object") for (const [k, v] of Object.entries(j.checks).slice(0, 20)) checks[String(k).slice(0, 40)] = v === true;
      // Whitelist fields and cap lengths so nothing unexpected (e.g. a webhook URL in an error line) is ever exposed.
      value = {
        commit: String(j.commit ?? "").slice(0, 40), time: String(j.time ?? "").slice(0, 40), ok: j.ok === true, checks,
        lastError: j.lastError ? String(j.lastError).replace(/https?:\/\/\S+/g, "[url]").slice(0, 200) : null,
      };
    }
  } catch { /* no deploy recorded yet */ }
  cache = { at: now, value };
  return value;
}
