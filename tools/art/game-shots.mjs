// Real-game screenshots (hub, creator, shop, HUD at low lucidity, Freight Elevator panel, mobile).
// Needs: STRATUM_TEST=1 server on :8080 and the Vite client on :5173 (npm run dev with STRATUM_TEST=1).
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../docs/art");
const B = "http://localhost:5173", S = "http://localhost:8080";
const SW = ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--no-sandbox", "--ignore-gpu-blocklist"];
const browser = await chromium.launch({ args: SW });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hook = (cmd, q) => fetch(`${S}/__test/${cmd}?${new URLSearchParams(q)}`).then((r) => r.json());
const shot = async (page, name) => { await page.screenshot({ path: `${out}/${name}.png` }); console.log("shot", name); };

async function newPage(vp, mobile = false) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("[err]", e.message));
  await page.goto(B + (mobile ? "/?mobile=1" : "/")); await page.waitForTimeout(3000);
  return page;
}
async function startRun(page) {
  await page.click("text=Create Room"); await page.waitForTimeout(1500);
  const code = (await page.evaluate("document.body.innerText")).match(/\b([A-Z0-9]{4,8})\b(?=\s*\n?\s*(?:COPY|Share|INVITE))/)?.[1];
  await page.click("#start-btn"); await page.waitForTimeout(7000);
  return code;
}
const roomCode = async () => { /* single room at a time: ask the server */ return null; };
void roomCode;

// ── hub / creator / shop (desktop) ──
{
  const page = await newPage({ width: 1280, height: 720 });
  await shot(page, "hub");
  await page.click(".tab:has-text('Character')"); await page.waitForTimeout(1500); await shot(page, "character-creator");
  await page.click(".tab:has-text('Shop')"); await page.waitForTimeout(800); await shot(page, "hub-shop");
  await page.context().close();
}
// ── HUD at low lucidity + Freight Elevator ──
const fwd = (me, d) => [me.x - Math.sin(me.yaw) * d, me.z - Math.cos(me.yaw) * d];
async function run(vp, mobile, tag, fn) {
  const page = await newPage(vp, mobile);
  await page.click(".tab:has-text('Descend')").catch(() => {});
  await page.click("text=Create Room"); await page.waitForTimeout(1500);
  const code = (await page.textContent("#room-code")).trim();
  await page.click("#start-btn"); await page.waitForTimeout(7000);
  const me = (await hook("state", { room: code })).players[0];
  await fn(page, code, me);
  await page.context().close();
}
await run({ width: 1280, height: 720 }, false, "d", async (page, code, me) => {
  await hook("lucidity", { room: code, player: me.id, value: 22, pin: 1 });
  const [x, z] = fwd(me, 4);
  await hook("spawn", { room: code, owner: me.id, arch: "shadow_tall", x, z, inert: 1 });
  await page.waitForTimeout(3500); await shot(page, "hud-low-lucidity");
  // freight elevator panel: ride the descend lift to floor 2, then power the lift
  const goExit = async () => {
    const r = await page.evaluate("(() => { const r = window.__game.level.rooms.find((r) => r.kind === 'exit'); return [(r.x + r.w / 2) * 4, (r.y + r.h / 2) * 4]; })()");
    await hook("teleport", { room: code, player: me.id, x: r[0], z: r[1], yaw: 0 }); await page.waitForTimeout(1500);
    await page.keyboard.press("e"); await page.waitForTimeout(3500);
  };
  await hook("lucidity", { room: code, player: me.id, value: 100 });
  await goExit(); await goExit();
  await shot(page, "freight-elevator-panel");
});
for (const [tag, vp] of [["portrait", { width: 390, height: 844 }], ["landscape", { width: 844, height: 390 }]]) {
  const page = await newPage(vp, true);
  await shot(page, `mobile-${tag}-hub`);
  await page.context().close();
  await run(vp, true, tag, async (page, code, me) => {
    await hook("lucidity", { room: code, player: me.id, value: 45, pin: 1 });
    const [x, z] = fwd(me, 4);
    await hook("spawn", { room: code, owner: me.id, arch: "shadow_tall", x, z, inert: 1 });
    await page.waitForTimeout(3000); await shot(page, `mobile-${tag}-hud`);
  });
}
await browser.close();
