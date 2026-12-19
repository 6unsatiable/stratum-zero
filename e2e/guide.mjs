#!/usr/bin/env node
// Guide-arrow e2e: the rim arrow follows the walkable route around walls (not the straight line), shows a "NAME n m" label,
// appears on demand (hold T). Desktop 1280x720 and phone 390x844.   node e2e/guide.mjs
import { chromium, BROWSER_ARGS, startStack, check, results, section, newPage, G, shot as rawShot, waitFor, openGame, sleep } from "./lib.mjs";
const shot = (page, name) => rawShot(page, name).catch(() => console.log(`    (screenshot ${name} skipped)`));

const S = await startStack();
const browser = await chromium.launch({ args: BROWSER_ARGS });
async function slowSolo(page) {
  await page.click("text=Solo Descent");
  await waitFor(page, "g.mode==='run' && g.snap && g.fm", 90000, "solo run start");
  await waitFor(page, "!g.shell.screens.isActive", 150000, "loading screen to clear");
  await waitFor(page, "g.level && g.objective", 60000, "level");
  await waitFor(page, "g.roomCode", 30000, "room code");
  await sleep(300);
  return G(page, "g.roomCode");
}
// in-page: candidate spots where the walking route to the exit is much longer than the straight line, and the first leg points away from it
const PICK = `(()=>{const L=g.level,w=L.w,h=L.h;const walk=(x,y)=>x>=0&&y>=0&&x<w&&y<h&&L.cells[y*w+x]!==0;
 const secret=new Set();for(const s of (L.features?.secrets??[])){secret.add(s.cy*w+s.cx);const r=L.rooms[s.room];for(let y=r.y;y<r.y+r.h;y++)for(let x=r.x;x<r.x+r.w;x++)secret.add(y*w+x);}
 const door=new Set((L.features?.doors??[]).map(d=>d.cy*w+d.cx));
 const D4=[[1,0],[-1,0],[0,1],[0,-1]];
 const flood=(srcs)=>{const dist=new Int32Array(w*h).fill(-1);const q=[];for(const s of srcs){dist[s]=0;q.push(s);}
  for(let i=0;i<q.length;i++){const c=q[i],cx=c%w,cy=(c/w)|0;for(const[dx,dy]of D4){const nx=cx+dx,ny=cy+dy,ni=ny*w+nx;if(!walk(nx,ny)||dist[ni]>=0||secret.has(ni)||door.has(ni))continue;dist[ni]=dist[c]+1;q.push(ni);}}return dist;};
 const fromSpawn=flood([L.spawn.y*w+L.spawn.x]);
 const T=(g.needsBreaker?L.features.fuses.map(f=>[f.cx,f.cy]):[[L.exit.x,L.exit.y]]).filter(t=>fromSpawn[t[1]*w+t[0]]>=0);
 const dist=flood(T.map(t=>t[1]*w+t[0]));
 const out=[];for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;if(dist[i]<0||fromSpawn[i]<0||secret.has(i)||door.has(i))continue;
  let st=1e9,tx=0,ty=0;for(const t of T){const d=Math.hypot(x-t[0],y-t[1]);if(d<st){st=d;tx=t[0];ty=t[1];}}if(st<3)continue;
  let b=null;for(const[dx,dy]of D4){const nx=x+dx,ny=y+dy;if(walk(nx,ny)&&dist[ny*w+nx]===dist[i]-1){b=[dx,dy];break;}}
  if(!b)continue;const dot=(b[0]*(tx-x)+b[1]*(ty-y))/st;
  if(dist[i]>=st*1.4)out.push({x,y,ratio:dist[i]/st,dot});}
 out.sort((a,b)=>a.dot-b.dot||b.ratio-a.ratio);return out.slice(0,6);})()`;
async function run(name, ctxOpts, mobile) {
  section(name);
  const { page } = await newPage(browser, ctxOpts);
  const t0 = Date.now(); page.on("crash", () => console.log(`    PAGE CRASH at +${Date.now() - t0}ms`));
  await openGame(page, S.base, mobile ? "?mobile=1" : "");
  const room = await slowSolo(page);
  const id = await G(page, "g.selfId");
  await S.T("lucidity", { room, player: id, value: 100, pin: 1 });
  await S.T("enemies", { room, clear: 1 });
  const spots = await page.evaluate(`(()=>{const g=window.__game;return ${PICK}})()`);
  check("found spots where the route differs from the straight line", spots.length > 0, `n=${spots.length}`);
  let good = 0, tried = 0, last = null;
  for (const sp of spots.slice(0, 4)) {
    if (good) break; // one verified spot per viewport is enough (the box is slow)
    try {
    const x = (sp.x + 0.5) * 4, z = (sp.y + 0.5) * 4; tried++;
    await S.T("teleport", { room, player: id, x, z, yaw: 0 });
    await waitFor(page, `Math.hypot(g.pred.x-${x}, g.pred.z-${z})<0.5`, 8000, "teleport sync");
    if (mobile) await page.evaluate("window.__game.objective.peek(6)"); else await page.keyboard.down("KeyT");
    try { await waitFor(page, "g.objective.debug && g.objective.debug.shown && !document.querySelector('.ob-arrow').classList.contains('hidden')", 5000, "arrow shown"); } catch { /* checked below */ }
    await sleep(250);
    const r = await page.evaluate(`(()=>{const g=window.__game,o=g.objective,d=o.debug,L=g.level;if(!d)return null;
      const px=g.pred.x,pz=g.pred.z;const ang=(a,b)=>Math.atan2(b-pz,a-px);
      const dev=Math.abs(Math.atan2(Math.sin(ang(d.wx,d.wz)-ang(d.tx,d.tz)),Math.cos(ang(d.wx,d.wz)-ang(d.tx,d.tz))));
      let los=true;const n=Math.ceil(Math.hypot(d.wx-px,d.wz-pz)/1);for(let i=1;i<n;i++){const t=i/n,cx=Math.floor((px+(d.wx-px)*t)/4),cy=Math.floor((pz+(d.wz-pz)*t)/4);if(L.cells[cy*L.w+cx]===0)los=false;}
      const aEl=document.querySelector('.ob-arrow'),lEl=document.querySelector('.ob-lbl');
      return {dev,los,routed:d.routed,label:lEl.textContent,hidden:aEl.classList.contains('hidden'),aVar:aEl.style.getPropertyValue('--a'),wd:Math.hypot(d.wx-px,d.wz-pz)};})()`);
    if (!mobile) await page.keyboard.up("KeyT");
    last = r;
    if (r && r.routed && r.dev > 0.6 && r.los && /^[A-Z ]+ \d+ m$/.test(r.label) && !r.hidden) good++;
    console.log(`    spot ${sp.x},${sp.y} ratio ${sp.ratio.toFixed(1)}: ${JSON.stringify(r)}`);
    } catch (e) { console.log(`    spot ${sp.x},${sp.y} skipped: ${String(e.message).slice(0, 80)}`); }
  }
  check("arrow aims at a waypoint off the straight line, in line of sight, with a 'NAME n m' label", good >= 1, `good=${good}/${tried}`);
  if (last) await shot(page, name.replace(/\W+/g, "-"));
  // released key hides it again (no auto-reveal this early on a fresh floor)
  await waitFor(page, "g.floorT > g.objective.peekUntil + 0.5", 120000, "tap-peek to expire").catch(() => {});
  await sleep(500);
  check("arrow hidden again without the key", await page.evaluate("document.querySelector('.ob-arrow').classList.contains('hidden')"));
  check("no page errors", page.errs.length === 0, page.errs.slice(0, 3).join(" | "));
  await page.context().close();
}
try {
  if (process.env.GUIDE_ONLY !== "phone") await run("desktop 1280x720", {}, false);
  if (process.env.GUIDE_ONLY !== "desktop") await run("phone 390x844", { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, true);
} finally {
  await browser.close(); await S.stop();
}
const bad = results.filter((r) => !r.ok);
console.log(bad.length ? `\n${bad.length} FAILED` : "\nALL PASSED");
process.exit(bad.length ? 1 : 0);
