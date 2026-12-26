import { prefs } from "../game/prefs";

/**
 * Single-slot toast queue for rank-ups, contract completions and similar milestones.
 * One toast visible at a time (no overlap), 1.4 s hold, tap to skip. Pure DOM + CSS transitions, no timers per frame,
 * no allocation after mount. reducedFlicker: no pulse; reducedShake: no slide/scale slam (fade only).
 */
export type ToastKind = "rank" | "contract" | "info";
export interface RankToastOpts {
  title: string; sub?: string; kind?: ToastKind; holdMs?: number;
  /** optional sound hook (e.g. () => audio.playFx("banked")); called when the toast appears */
  sound?: () => void;
}

const CSS = `
.rtoast{position:fixed;left:50%;top:calc(env(safe-area-inset-top,0px) + 96px);z-index:60;transform:translate(-50%,-14px) scale(.96);opacity:0;pointer-events:none;cursor:pointer;touch-action:manipulation;min-width:min(78vw,300px);max-width:92vw;padding:10px 18px;text-align:center;font:700 13px/1.25 monospace;letter-spacing:.12em;text-transform:uppercase;background:rgba(10,9,7,.92);border:2px solid #b8902c;color:#ffe49a;box-shadow:0 0 0 2px #000;transition:opacity .18s linear,transform .18s steps(4)}
.rtoast.on{opacity:1;transform:translate(-50%,0) scale(1);pointer-events:auto}.rtoast.calm{transition:opacity .25s linear;transform:translate(-50%,0)}
.rtoast.contract{border-color:#c0a040}.rtoast.info{border-color:#4a6a86;color:#bcd8ee}
.rtoast b{display:block;font-size:20px;letter-spacing:.18em;color:#fff3c8;text-shadow:2px 2px 0 #000}
.rtoast small{display:block;margin-top:4px;font-size:11px;opacity:.85;letter-spacing:.08em}
.rtoast.pulse.on{animation:rt-pulse .5s steps(2) 2}@keyframes rt-pulse{50%{border-color:#fff3c8}}
`;
let styled = false;
let el: HTMLElement | null = null, titleEl: HTMLElement, subEl: HTMLElement;
const queue: RankToastOpts[] = [];
let showing = false, hideT = 0, nextT = 0;

function mount(): HTMLElement {
  if (!styled) { styled = true; const st = document.createElement("style"); st.textContent = CSS; document.head.append(st); }
  if (!el) {
    el = document.createElement("div"); titleEl = document.createElement("b"); subEl = document.createElement("small");
    el.append(titleEl, subEl); el.addEventListener("pointerdown", skipRankToast);
  }
  if (!el.isConnected) document.body.append(el);
  return el;
}

function next(): void {
  const o = queue.shift();
  if (!o) { showing = false; return; }
  showing = true;
  const node = mount(), calm = prefs.data.reducedShake;
  node.className = `rtoast ${o.kind ?? "rank"}${calm ? " calm" : ""}${prefs.data.reducedFlicker ? "" : " pulse"}`;
  titleEl.textContent = o.title; subEl.textContent = o.sub ?? ""; subEl.style.display = o.sub ? "" : "none";
  void node.offsetWidth; node.classList.add("on");
  try { o.sound?.(); } catch { /* sound is optional */ }
  hideT = window.setTimeout(() => {
    node.classList.remove("on");
    nextT = window.setTimeout(next, 220);
  }, Math.max(600, o.holdMs ?? 1400));
}

/** Queue a toast. Duplicate title+sub already waiting are dropped. */
export function rankToast(o: RankToastOpts): void {
  if (queue.some((q) => q.title === o.title && q.sub === o.sub)) return;
  if (queue.length >= 6) queue.shift();
  queue.push(o);
  if (!showing) next();
}
/** Convenience for the common case. */
export function rankUpToast(rank: number, title: string, sound?: () => void): void {
  rankToast({ title: `RANK ${rank}`, sub: title, kind: "rank", sound });
}
/** Tap / Escape: finish the current toast now and move on. */
export function skipRankToast(): void {
  if (!showing || !el) return;
  clearTimeout(hideT); clearTimeout(nextT);
  el.classList.remove("on");
  nextT = window.setTimeout(next, 120);
}
/** Drop everything (leaving the run / hub). */
export function clearRankToasts(): void {
  queue.length = 0; showing = false; clearTimeout(hideT); clearTimeout(nextT); el?.remove();
}
