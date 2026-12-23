// Phone movement guard: a thumb on the stick must move the miner at full pace on a slow, uneven connection, without being pulled back.
// Drawing is switched off so frames come at a phone's rate (software rendering manages ~15 fps, and 0.13.84's bug, an input step
// restarted every frame so it never finished, only shows when frames are shorter than the 50 ms step).
//   node e2e/touch-move.mjs
import { chromium, BROWSER_ARGS, startStack, check, results, G, openGame, soloRun, sleep } from "./lib.mjs";
const S = await startStack(); const browser = await chromium.launch({ args: BROWSER_ARGS });
const ctx = await browser.newContext({ viewport: { width: 932, height: 420 }, hasTouch: true, isMobile: true });
const page = await ctx.newPage(); const errs = [];
page.on("pageerror", (e) => errs.push(e.message));
await page.routeWebSocket(/\/ws/, (ws) => { // 150 ms round trip with jitter, order kept as TCP keeps it
  const srv = ws.connectToServer(); let up = 0, down = 0;
  const later = (last, send) => { const at = Math.max(last, performance.now() + 75 + Math.random() * 40); setTimeout(send, at - performance.now()); return at; };
  ws.onMessage((m) => { up = later(up, () => srv.send(m)); });
  srv.onMessage((m) => { down = later(down, () => ws.send(m)); });
});
await openGame(page, S.base); const room = await soloRun(page); await sleep(5000);
await S.T("enemies", { room, clear: 1 });
await G(page, "(g.renderer.render = () => {}, 1)");
await sleep(1000);
const f0 = await G(page, "g.frameCount"); await sleep(1000);
const fps = (await G(page, "g.frameCount")) - f0;
check("frames come at a phone's rate", fps >= 40, `${fps} fps`);
const cdp = await ctx.newCDPSession(page);
const touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }] });
await G(page, "(g.__c=[], (()=>{const p=g.pred, r=p.reconcile.bind(p); p.reconcile=(a,s)=>{const x=p.x,z=p.z; r(a,s); g.__c.push(Math.hypot(p.x-x,p.z-z));}})(), 1)");
for (const [name, dy] of [["forward", -60], ["back", 60]]) {
  const a = await G(page, "[g.pred.x,g.pred.z]");
  await touch("touchStart", 180, 300); await touch("touchMove", 180, 300 + dy); await sleep(2000);
  await touch("touchEnd"); await sleep(800);
  const b = await G(page, "[g.pred.x,g.pred.z,g.snap.self.pos[0],g.snap.self.pos[2]]");
  const moved = Math.hypot(b[0] - a[0], b[1] - a[1]);
  check(`stick ${name}: the miner walks`, moved > 4, `${moved.toFixed(1)} m in 2 s`);
  check(`stick ${name}: phone and server agree on where`, Math.hypot(b[0] - b[2], b[1] - b[3]) < 0.2);
}
const c = await G(page, "g.__c");
check("not pulled back while walking", c.filter((v) => v > 0.3).length <= 2, `max ${Math.max(0, ...c).toFixed(2)} m`);
check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
await browser.close(); await S.stop();
process.exit(results.every((r) => r.ok) ? 0 : 1);
