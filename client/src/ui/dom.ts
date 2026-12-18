type Child = Node | string | number | null | undefined | false;
type Props = Record<string, unknown> & { class?: string; style?: Partial<CSSStyleDeclaration> | string; on?: Record<string, (e: Event & { target: HTMLElement }) => void> };

/** Tiny hyperscript helper. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props | null = null, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === "class") el.className = v as string;
      else if (k === "style") { if (typeof v === "string") el.setAttribute("style", v); else Object.assign(el.style, v); }
      else if (k === "on") for (const [ev, fn] of Object.entries(v as Record<string, EventListener>)) el.addEventListener(ev, fn);
      else if (k in el && k !== "list") (el as unknown as Record<string, unknown>)[k] = v;
      else el.setAttribute(k, v === true ? "" : String(v));
    }
  }
  add(el, kids);
  return el;
}
export function add(el: Element, kids: Child[]) {
  for (const k of kids) { if (k === null || k === undefined || k === false) continue; el.append(typeof k === "object" ? k : String(k)); }
}
export function clear(el: Element) { while (el.firstChild) el.removeChild(el.firstChild); }
export const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
