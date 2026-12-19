const CSS_ID = "sz-bank-ceremony-css";

export const BANK_CEREMONY_CSS = `
.elev-cash { position: relative; }
.elev-cash .banked.rolling { color: #7cd68a; text-shadow: 0 0 8px rgba(124,214,138,.45); }
.bank-ceremony-badge {
  position: absolute;
  right: .4em;
  top: -.95em;
  padding: .12em .45em;
  font-size: .68em;
  letter-spacing: .1em;
  font-weight: 700;
  color: #14110d;
  background: #7cd68a;
  border: 1px solid #c9f5cf;
  box-shadow: 0 2px 8px rgba(0,0,0,.6);
  animation: bankPop 1.4s ease-out forwards;
  pointer-events: none;
}
.ebtn.bank.just-banked {
  border-color: #7cd68a;
  background: rgba(124,214,138,.12);
}
@keyframes bankPop {
  0% { opacity: 0; transform: translateY(6px) scale(.92); }
  18% { opacity: 1; transform: translateY(0) scale(1); }
  75% { opacity: 1; transform: translateY(-2px); }
  100% { opacity: 0; transform: translateY(-6px); }
}`;

export function ensureBankCeremonyCss() {
  if (typeof document === "undefined" || document.getElementById(CSS_ID)) return;
  const st = document.createElement("style");
  st.id = CSS_ID;
  st.textContent = BANK_CEREMONY_CSS;
  document.head.append(st);
}

/** Returns the positive banked delta when a deposit completes while the lift panel is open, or 0 otherwise. */
export function bankDeltaCeremony(prevBanked: number | null, nextBanked: number): number {
  if (prevBanked === null || nextBanked <= prevBanked) return 0;
  return Math.round(nextBanked - prevBanked);
}
