// CI gate: a push that touches game code must bump the root package.json version and add a CHANGELOG.md entry.
// Usage: node scripts/check-changelog.mjs [baseRef]  (default: BASE_SHA env, else HEAD~1)
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const git = (...a) => execFileSync("git", a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const ZERO = /^0+$/;
let base = process.argv[2] || process.env.BASE_SHA || "";
if (!base || ZERO.test(base)) { try { base = git("rev-parse", "HEAD~1"); } catch { console.log("check-changelog: no base commit, skipping"); process.exit(0); } }
try { git("cat-file", "-e", base + "^{commit}"); } catch { console.log(`check-changelog: base ${base} not available (shallow clone?), skipping`); process.exit(0); }

const files = git("diff", "--name-only", `${base}...HEAD`).split("\n").filter(Boolean);
const GAME = /^(client\/(src|index\.html|vite\.config)|server\/|shared\/)/;
const IGNORE = /(\.test\.ts$|^server\/test\/|^client\/test\/|^client\/src\/changelog\.ts$)/;
const touched = files.filter((f) => GAME.test(f) && !IGNORE.test(f));
if (!touched.length) { console.log("check-changelog: no game code touched, ok"); process.exit(0); }

const ver = (s) => { try { return JSON.parse(s).version; } catch { return ""; } };
const before = ver(git("show", `${base}:package.json`));
const after = ver(readFileSync("package.json", "utf8"));
const errors = [];
if (before === after) errors.push(`root package.json version is still ${after}: bump it`);
if (!files.includes("CHANGELOG.md")) errors.push("CHANGELOG.md was not updated");
else if (!new RegExp(`^## \\[${after.replace(/\./g, "\\.")}\\]`, "m").test(readFileSync("CHANGELOG.md", "utf8"))) errors.push(`CHANGELOG.md has no "## [${after}]" entry`);
if (errors.length) {
  console.error(`check-changelog FAILED (game code touched: ${touched.slice(0, 5).join(", ")}${touched.length > 5 ? ", ..." : ""})`);
  for (const e of errors) console.error(" - " + e);
  process.exit(1);
}
console.log(`check-changelog: ok (${before} -> ${after})`);
