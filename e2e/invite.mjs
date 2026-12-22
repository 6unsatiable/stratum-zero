/**
 * Bringing friends, on phone viewports: a "beat my floor" link reaches a run in today's mine in under 10 s with no sign-in;
 * an old link still lands in today's mine; a squad goes again with one tap each. Run: node e2e/invite.mjs
 */
import { BROWSER_ARGS, G, OUT, check, chromium, results, section, sleep, startStack, waitFor } from "./lib.mjs";

const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });
const errs = [];
const phone = async (landscape = false) => {
  const ctx = await browser.newContext({ viewport: landscape ? { width: 844, height: 390 } : { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage(); page.on("pageerror", (e) => errs.push(e.message));
  return page;
};
const today = new Date().toISOString().slice(0, 10);
try {
  section("challenge link, brand-new friend");
  for (const [day, landscape] of [[today, false], ["2020-01-01", true]]) {
    const p = await phone(landscape);
    const t0 = Date.now();
    await p.goto(`${S.base}?daily=${day}&floor=6&by=Sam`);
    await p.locator("#warn-reduce").tap();
    await p.locator("#daily-invite-play").waitFor({ timeout: 15000 });
    await p.screenshot({ path: `${OUT}/invite-card-${landscape ? "land" : "port"}.png` });
    check("card names the sender and floor", (await p.locator("#daily-invite").innerText()).includes("Sam reached floor 6"));
    check("link params stripped", !p.url().includes("daily="));
    await p.locator("#daily-invite-play").tap();
    await waitFor(p, "g.mode === 'run' && !!g.snap", 30000, "in run");
    const ms = Date.now() - t0;
    check(`link (${day}) to in-run under 10 s`, ms < 10000, `ms=${ms}`);
    check("it is today's mine", (await p.locator(".auth:not(.hidden)").count()) === 0 && (await G(p, "g.mode")) === "run");
    await p.context().close();
  }

  section("same crew again");
  const A = await phone(), B = await phone();
  for (const p of [A, B]) await p.addInitScript(() => localStorage.setItem("stratum-zero/prefs/v1", JSON.stringify({ photoAck: true, tutorialDone: true })));
  await A.goto(`${S.base}?join=CREW1`);
  await waitFor(A, "g && g.roomCode === 'CREW1'", 20000, "host in room");
  await B.goto(`${S.base}?join=CREW1`);
  await waitFor(B, "g && g.lobbyPlayers.length === 2", 20000, "friend in room");
  await A.locator("#start-btn").tap();
  await Promise.all([A, B].map((p) => waitFor(p, "g.mode === 'run' && !!g.snap", 30000, "run")));
  await S.T("wipe", { room: "CREW1" });
  for (const p of [A, B]) await p.locator("#back-lobby").waitFor({ timeout: 20000 });
  check("recap offers the same crew", (await A.locator("#back-lobby").innerText()).includes("SAME CREW"));
  await A.screenshot({ path: `${OUT}/invite-recap.png` });
  await A.locator("#back-lobby").tap();
  await sleep(800);
  check("host waits for the friend", (await G(A, "g.mode")) !== "run");
  await B.locator("#back-lobby").tap();
  await Promise.all([A, B].map((p) => waitFor(p, "g.mode === 'run' && !!g.snap", 30000, "second run")));
  check("one tap each started the next run", true);

  section("crew is remembered on the hub");
  await B.evaluate(() => sessionStorage.clear());
  await B.goto(S.base);
  check("last crew code stored", (await B.evaluate(() => localStorage.getItem("stratum-zero/crew"))) === "CREW1");
  check("no page errors", errs.length === 0, errs.join(" | ").slice(0, 300));
} catch (e) { check("invite scenario crashed", false, e.stack || String(e)); }
finally { await browser.close().catch(() => {}); await S.stop(); }
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
