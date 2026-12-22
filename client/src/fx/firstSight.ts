/** The first time a miner ever meets a kind of monster: the lamp dips, it is heard, and the field guide opens on it. */
const CSS = `.sz-first{position:fixed;left:50%;top:22%;transform:translateX(-50%);z-index:12;box-sizing:border-box;pointer-events:none;width:max-content;max-width:min(86vw,440px);text-align:center;
padding:10px 20px;background:rgba(10,8,6,.86);border:1px solid #6b5a2c;border-top-width:3px;color:#d9cfb8;font-family:inherit;animation:szfirst 4.6s ease both}
.sz-first small{display:block;font-size:10px;letter-spacing:.24em;color:#c9a45c}.sz-first b{display:block;font-size:22px;margin:4px 0;letter-spacing:.06em}.sz-first span{font-size:12px;line-height:1.4;display:block}
@media (orientation:portrait){.sz-first{top:27%}}
@keyframes szfirst{0%{opacity:0;margin-top:-8px}8%,85%{opacity:1;margin-top:0}100%{opacity:0}}`;
export const FIRST_SIGHT_MS = 4600;

export function firstSightCard(name: string, tip: string): HTMLElement {
  const el = document.createElement("div");
  el.className = "sz-first";
  el.innerHTML = `<style>${CSS}</style><small>NEW IN YOUR FIELD GUIDE</small><b></b><span></span>`;
  el.querySelector("b")!.textContent = name;
  el.querySelector("span")!.textContent = tip;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), FIRST_SIGHT_MS);
  return el;
}
