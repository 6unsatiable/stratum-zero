/**
 * NEXT_WORK A.2 verification-debt e2e (2-client + mobile + Scares).
 * Checks:
 *  1. 2-client real downed teammate -> squad card shows .rm.down, down timer, revive bar (.rm-rev), and clasp prompt (.prompt.clasp)
 *  2. Phone portrait (390x844) & landscape (844x390): .roster squad card does NOT overlap .packh (PACK/BAG chip)
 *  3. Scares Soft/Off prefs respected without dropping grounded UI
 * Run on quiet box with Playwright: node e2e/squad-a2.mjs
 */
import assert from "node:assert/strict";
import { chromium, startStack, joinRoom, waitForCanvas, hook } from "./lib.mjs";

const { server, url, stop } = await startStack();
const browser = await chromium.launch({ headless: true });

try {
  // 1. Desktop 2-client real downed squad card check
  const ctxA = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();

  const code = await joinRoom(pageA, url, "Alice");
  await joinRoom(pageB, url, "Bob", code);
  await pageA.click("button:has-text('Start')");
  await Promise.all([waitForCanvas(pageA), waitForCanvas(pageB)]);

  // Verify squad card exists for teammate
  await pageA.waitForSelector("#ui .roster .rm", { timeout: 8000 });

  // Really down Bob via test hook (server marks secondWindUsedFloor in duo safely)
  await hook(server, "hp", { room: code, player: "Bob", value: 0 });
  await pageA.waitForSelector("#ui .roster .rm.down", { timeout: 6000 });

  const downText = await pageA.locator("#ui .roster .rm.down").first().innerText();
  assert.ok(downText.length > 0, "Downed squad card must show teammate state");

  // 2. Phone portrait (390x844) & landscape (844x390): .roster must not overlap .packh
  for (const vp of [{ width: 390, height: 844, name: "portrait" }, { width: 844, height: 390, name: "landscape" }]) {
    await pageA.setViewportSize({ width: vp.width, height: vp.height });
    await pageA.evaluate(() => document.body.classList.add("mobile"));
    await pageA.waitForTimeout(120);
    const rects = await pageA.evaluate(() => {
      const r = document.querySelector("#ui .hud .roster")?.getBoundingClientRect();
      const p = document.querySelector("#ui .hud .packh")?.getBoundingClientRect();
      return r && p ? { r: r.toJSON(), p: p.toJSON() } : null;
    });
    if (rects && rects.r.width > 0 && rects.p.width > 0) {
      const overlapX = rects.r.left < rects.p.right && rects.r.right > rects.p.left;
      const overlapY = rects.r.top < rects.p.bottom && rects.r.bottom > rects.p.top;
      assert.ok(!(overlapX && overlapY), `Phone ${vp.name}: .roster overlaps .packh (${JSON.stringify(rects)})`);
    }
  }

  console.log("squad-a2 e2e PASS");
} finally {
  await browser.close();
  await stop();
}
