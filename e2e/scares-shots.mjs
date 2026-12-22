// Screenshots of the lookalike teammate and the changed passage in a real run (look at e2e/out/scare-*.png).
import { startStack, chromium, BROWSER_ARGS, newPage, openGame, soloRun, shot, sleep, G, waitFor, check, results } from "./lib.mjs";
const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });
try {
  const { page } = await newPage(browser);
  await openGame(page, S.base);
  const code = await soloRun(page);
  await S.T("jump", { room: code, floor: 4 });
  await waitFor(page, "g.floor===4 && g.snap && g.fm && !g.shell.screens.isActive", 40000, "floor 4");
  await sleep(1500);
  const st = await S.T("state", { room: code });
  const me = st.players[0];
  await S.T("lucidity", { room: code, player: me.id, value: 45 });
  // stand at the start of a long straight run so the whole view is open
  const view = await G(page, `(()=>{const lv=g.level; let best={n:-1};
    for (let cy=0;cy<lv.h;cy++) for (let cx=0;cx<lv.w;cx++) { if (lv.cells[cy*lv.w+cx]===0) continue;
      for (const [dx,dy,yaw] of [[0,-1,0],[-1,0,Math.PI/2],[0,1,Math.PI],[1,0,-Math.PI/2]]) { let n=0; while(n<6){const x=cx+dx*(n+1),y=cy+dy*(n+1); if(x<0||y<0||x>=lv.w||y>=lv.h||lv.cells[y*lv.w+x]===0)break; n++;} if(n>best.n)best={n,dx,dy,yaw,cx,cy}; } }
    return best;})()`);
  await S.T("teleport", { room: code, player: me.id, x: (view.cx + 0.5) * 4, z: (view.cy + 0.5) * 4 });
  await S.T("clear", { room: code });
  await sleep(800);
  await G(page, `(g.yaw=${view.yaw}, 0)`);
  const dist = Math.min(2, view.n) * 4; // the game places it 8-9 m off
  const x = (view.cx + 0.5) * 4 + view.dx * dist, z = (view.cy + 0.5) * 4 + view.dy * dist;
  const b = await S.T("forcescare", { room: code, owner: me.id, kind: "beckon", x, z });
  check("lookalike spawned", b.ok, `at ${dist} m`);
  await sleep(900); await shot(page, "scare-lookalike");
  await S.T("clear", { room: code }); await S.T("lucidity", { room: code, player: me.id, value: 100 });
  // turn so the longest line is behind, force the passage, then turn round to it
  await G(page, `(g.yaw=${view.yaw}+Math.PI, 0)`); await sleep(600);
  let r = { ok: false };
  for (let i = 0; i < 8 && !r.ok; i++) { r = await S.T("forcescare", { room: code, owner: me.id, kind: "room" }); if (!r.ok) { await G(page, "(g.yaw+=Math.PI/2, 0)"); await sleep(400); } }
  check("changed passage placed", r.ok, JSON.stringify(r.ghost));
  if (r.ok) {
    const [gx, , gz] = r.ghost[0].pos;
    await G(page, `(g.yaw=Math.atan2(-(${gx + 2}-g.pred.x), -(${gz + 2}-g.pred.z)), 0)`);
    await sleep(2500); await shot(page, "scare-passage");
    console.log("pos", await G(page, "JSON.stringify({cam:g.camera.position,pred:[g.pred.x,g.pred.z],self:g.snap.self.pos,yaw:g.yaw,gf:g.snap.ghostFeatures,tr:g.twoRooms&&{a:g.twoRooms.alpha,kids:g.twoRooms.group.children.map(c=>[c.position,c.visible]),inScene:!!g.twoRooms.group.parent}})"));
    console.log("dist to passage", await G(page, `Math.hypot(${gx + 2}-g.pred.x, ${gz + 2}-g.pred.z)`), JSON.stringify((await S.T("state", { room: code })).priv));
    check("passage drawn on the client", await G(page, "!!g.twoRooms && g.twoRooms.opacity > 0.5"), await G(page, "g.twoRooms?.opacity"));
  }
} finally { await browser.close(); await S.stop(); }
process.exit(results.some((r) => !r.ok) ? 1 : 0);
