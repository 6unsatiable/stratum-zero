import { defineConfig } from "vite";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const rootPkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
function buildCommit(): string {
  const env = process.env.GIT_COMMIT || process.env.COMMIT_SHA || process.env.GITHUB_SHA;
  if (env) return env.slice(0, 7);
  try { return execFileSync("git", ["rev-parse", "--short=7", "HEAD"], { stdio: ["ignore", "pipe", "ignore"], timeout: 2000 }).toString().trim() || "dev"; } catch { return "dev"; }
}
/** Writes `<model>.glb.gz` next to every built monster model (see fetchModel in world/monsterModels.ts). */
function gzipModels() {
  let dir = "";
  return {
    name: "gzip-models",
    apply: "build" as const,
    configResolved(c: { root: string; build: { outDir: string } }) { dir = resolve(c.root, c.build.outDir, "models", "monsters"); },
    closeBundle() {
      if (!existsSync(dir)) return;
      for (const f of readdirSync(dir)) if (f.endsWith(".glb")) writeFileSync(join(dir, `${f}.gz`), gzipSync(readFileSync(join(dir, f)), { level: 9 }));
    },
  };
}
export default defineConfig({
  plugins: [gzipModels()],
  define: { __APP_VERSION__: JSON.stringify(rootPkg.version), __APP_COMMIT__: JSON.stringify(buildCommit()) },
  server: { proxy: { "/ws": { target: "ws://127.0.0.1:8080", ws: true }, "/api": { target: "http://127.0.0.1:8080" } } },
  build: {
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      input: { main: fileURLToPath(new URL("index.html", import.meta.url)), soundlab: fileURLToPath(new URL("soundlab.html", import.meta.url)) },
      output: {
        // Vendor chunk: three.js is cached independently of game code, so game updates don't re-download it.
        manualChunks: (id) => (id.includes("node_modules/three/") ? "three" : undefined),
      },
    },
  },
});
