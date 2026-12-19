import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { GameRoom } from "../rooms/GameRoom";
import { DATA_DIR } from "./version";

/**
 * Gentle deploys: deploy/auto-update.sh writes a one-line message to `$DATA_DIR/update-pending` while it waits for rooms to
 * empty before restarting. While that file exists we repeat it to every room through the existing `notice` message (no
 * protocol change). The file is removed by the updater once the restart is done.
 */
export function startUpdateNotice(rooms: () => Iterable<GameRoom>, file = process.env.UPDATE_PENDING_FILE ?? join(DATA_DIR, "update-pending"), everyMs = 45_000): () => void {
  let last = "";
  let lastAt = 0;
  const t = setInterval(() => {
    try {
      const st = existsSync(file) ? statSync(file) : null;
      if (!st || st.size > 1024 || Date.now() - st.mtimeMs > 30 * 60_000) { last = ""; return; } // stale file from a killed updater: ignore
      const text = (readFileSync(file, "utf8").split("\n")[0] ?? "").slice(0, 160).trim();
      if (!text) return;
      const now = Date.now();
      if (text === last && now - lastAt < everyMs) return; // new text goes out at once, the same text repeats every `everyMs`
      last = text; lastAt = now;
      for (const r of rooms()) { try { r.broadcastNotice(text); } catch { /* ignore */ } }
    } catch { /* never let a notice break the server */ }
  }, 2000);
  t.unref();
  return () => clearInterval(t);
}
