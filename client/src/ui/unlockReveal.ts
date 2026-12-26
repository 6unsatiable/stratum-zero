import { UNLOCK_BY_ID, type UnlockDef } from "@stratum/shared";
import { prefs } from "../game/prefs";

/**
 * Recap unlock reveal: each new unlock is "stamped" onto a card for ~1.2 s (glyph + name + one-line description), one after another.
 * Tap / click / key skips the current stamp; a second tap while the last is up closes it. DOM + CSS only, no 3D, no timers per frame.
 * reducedShake: fade instead of slam; reducedFlicker: no flash frame.
 */
export interface UnlockRevealOpts {
  /** mount point (default document.body) */
  parent?: HTMLElement;
  /** called per stamp (e.g. () => audio.playFx("banked")) */
  sound?: (u: UnlockDef | null) => void;
  onDone?: () => void;
  stampMs?: number;
}
export interface UnlockRevealHandle { skip(): void; close(): void; readonly done: boolean }

const KIND_GLYPH: Record<string, string> = { mutator: "M", startgear: "+", item: "*", cosmetic: "C", trait: "T", perk_slot: "S", tier: "D", card: "K" };
const CSS = `
.urv{position:fixed;inset:0;z-index:70;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.72);touch-action:manipulation;cursor:pointer}
.urv-card{position:relative;width:min(84vw,320px);padding:18px 16px 16px;text-align:center;background:#0d0c09;border:3px solid #b8902c;box-shadow:0 0 0 3px #000;font:700 12px/1.3 monospace;color:#d8d0b8;letter-spacing:.06em}
.urv-close{position:absolute;top:0;right:0;min-width:44px;min-height:44px;background:transparent;border:0;color:#d8d0b8;font:bold 22px/1 monospace;cursor:pointer;display:grid;place-items:center}
.urv-close:hover,.urv-close:focus-visible{color:#fff3c8}
.urv-card h4{margin:0 0 10px;font-size:11px;letter-spacing:.25em;color:#b8902c}
.urv-ico{width:64px;height:64px;margin:0 auto 10px;display:flex;align-items:center;justify-content:center;border:3px solid #ffe49a;color:#ffe49a;font-size:32px}
.urv-card b{display:block;font-size:16px;color:#fff3c8;letter-spacing:.1em;text-transform:uppercase}.urv-card p{margin:6px 0 0;opacity:.85;font-weight:400}
.urv-card small{display:block;margin-top:12px;opacity:.5;font-size:10px}
.urv-card.stamp{animation:urv-stamp .28s steps(5) both}.urv-card.calm{animation:urv-fade .3s linear both}
@keyframes urv-stamp{0%{transform:scale(1.7) rotate(-5deg);opacity:0}60%{transform:scale(.96) rotate(0)}100%{transform:scale(1);opacity:1}}
@keyframes urv-fade{from{opacity:0}to{opacity:1}}
`;
let styled = false;

/** Reveal `ids` (unknown ids are skipped). Returns a handle; with nothing to show it finishes immediately. */
export function revealUnlocks(ids: readonly string[], o: UnlockRevealOpts = {}): UnlockRevealHandle {
  const list: UnlockDef[] = [];
  for (const id of ids) { const u = UNLOCK_BY_ID.get(id); if (u) list.push(u); }
  const prevFocus = typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null;
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true; clearTimeout(t); root.remove(); document.removeEventListener("keydown", onKey, true);
    if (prevFocus && prevFocus.isConnected) prevFocus.focus();
    o.onDone?.();
  };
  const root = document.createElement("div"); root.className = "urv";
  root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "Unlocked");
  let t = 0;
  const hnd: UnlockRevealHandle = { skip: () => advance(), close: finish, get done() { return finished; } };
  if (!list.length) { finished = true; queueMicrotask(() => o.onDone?.()); return hnd; }
  if (!styled) { styled = true; const st = document.createElement("style"); st.textContent = CSS; document.head.append(st); }

  const card = document.createElement("div"), closeBtn = document.createElement("button"), head = document.createElement("h4"), ico = document.createElement("div"), name = document.createElement("b"), desc = document.createElement("p"), hint = document.createElement("small");
  closeBtn.type = "button"; closeBtn.className = "urv-close"; closeBtn.textContent = "×"; closeBtn.setAttribute("aria-label", "Close"); closeBtn.setAttribute("data-autofocus", "1");
  closeBtn.addEventListener("pointerdown", (e) => { e.stopPropagation(); e.preventDefault(); finish(); });
  closeBtn.addEventListener("click", (e) => { e.stopPropagation(); finish(); });
  ico.className = "urv-ico"; head.textContent = "UNLOCKED"; hint.textContent = "tap to continue";
  card.append(closeBtn, head, ico, name, desc, hint); root.append(card);
  (o.parent ?? document.body).append(root);
  closeBtn.focus();
  let i = -1;
  const stampMs = o.stampMs ?? 1200;
  function advance() {
    clearTimeout(t);
    if (++i >= list.length) { finish(); return; }
    const u = list[i]!;
    ico.textContent = KIND_GLYPH[u.kind] ?? "?"; name.textContent = u.name; desc.textContent = u.desc;
    hint.textContent = i === list.length - 1 ? "tap to close" : `${i + 1} / ${list.length}  tap to continue`;
    card.className = `urv-card ${prefs.data.reducedShake ? "calm" : "stamp"}`;
    void card.offsetWidth;
    try { o.sound?.(u); } catch { /* optional */ }
    t = window.setTimeout(advance, stampMs + 600);
  }
  const onKey = (e: KeyboardEvent) => {
    // A held key must do nothing, including the browser's own "click the focused close button" on each repeat.
    if (e.repeat) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); } return; }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); advance(); }
  };
  root.addEventListener("pointerdown", (e) => { e.preventDefault(); advance(); });
  document.addEventListener("keydown", onKey, true);
  advance();
  return hnd;
}
