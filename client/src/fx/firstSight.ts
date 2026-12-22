/** The first time a miner ever meets a kind of monster: the lamp dips, it is heard, and its name goes in the field guide.
 *  Name only, docked high: the card must not cover the creature or explain the scare away (the rule is in the guide). */
const CSS = `.sz-first{position:fixed;left:50%;top:calc(100px + env(safe-area-inset-top,0px));transform:translateX(-50%);z-index:12;box-sizing:border-box;pointer-events:none;width:max-content;max-width:86vw;
display:flex;align-items:baseline;gap:8px;padding:4px 10px;background:rgba(10,8,6,.8);border:1px solid #6b5a2c;color:#d9cfb8;font-family:inherit;animation:szfirst 4.6s ease both}
.sz-first small{font-size:10px;letter-spacing:.18em;color:#c9a45c}.sz-first b{font-size:14px;letter-spacing:.06em}
@media (orientation:portrait){.sz-first{top:calc(150px + env(safe-area-inset-top,0px))}}
@keyframes szfirst{0%{opacity:0;margin-top:-8px}8%,85%{opacity:1;margin-top:0}100%{opacity:0}}`;
export const FIRST_SIGHT_MS = 4600;

export function firstSightCard(name: string): HTMLElement {
  const el = document.createElement("div");
  el.className = "sz-first";
  el.innerHTML = `<style>${CSS}</style><small>NEW IN FIELD GUIDE</small><b></b>`;
  el.querySelector("b")!.textContent = name;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), FIRST_SIGHT_MS);
  return el;
}
