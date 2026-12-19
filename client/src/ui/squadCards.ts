export interface RosterEntry {
  id: string;
  name: string;
  state: "alive" | "down" | "dead";
  fakeHp?: number;
  connected: boolean;
  held?: string;
  bleedMs?: number;
  reviveFrac?: number;
  claspReady?: boolean;
}

export function formatPromptText(p: string): { text: string; kind: "clasp" | "revive" | "default" } {
  if (p.startsWith("Clasp hands with ")) return { text: `${p} (steady nerve)`, kind: "clasp" };
  if (/^(Stabilise |Stabilising)/.test(p)) return { text: p, kind: "revive" };
  return { text: p, kind: "default" };
}

export const SQUAD_CARDS_CSS = `
.rm{flex-wrap:wrap;gap:.38em .45em;min-width:7.5em;max-width:14em;position:relative}
.rm .rm-held{display:inline-flex;align-items:center;justify-content:center;width:1.35em;height:1.35em;border:1px solid #4a4437;background:rgba(14,12,9,.85)}
.rm .rm-held svg{width:1em;height:1em;display:block}
.rm .rm-clasp{font-size:.72em;letter-spacing:.08em;color:#e8c77b;border:1px solid rgba(232,199,123,.45);padding:0 .3em}
.rm .rm-rev{flex-basis:100%;height:3px;background:#1a1612;border:1px solid #000;overflow:hidden}
.rm .rm-rev i{display:block;height:100%;background:#7cd68a}
.prompt.clasp{border-color:#d89b32;box-shadow:0 0 12px rgba(216,155,50,.22)}
.prompt.clasp .pk{background:#d89b32;color:#14110d}
.prompt.revive{border-color:#7cd68a}
.clasp-tip{margin-top:.35em;font-size:.78em;color:#d8c79a;opacity:.88}`;
