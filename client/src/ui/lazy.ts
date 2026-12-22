import { h } from "./dom";

/**
 * A panel whose code is fetched the first time it is opened, so it is not part of the first load. Once loaded it renders at once;
 * until then a placeholder stands in and is swapped for the real element. `ready` runs after a late swap (menu focus).
 */
export function lazyPanel<M>(load: () => Promise<M>): (render: (m: M) => HTMLElement, ready?: () => void) => HTMLElement {
  let mod: M | null = null;
  return (render, ready) => {
    if (mod) return render(mod);
    const hold = h("div", { class: "lazy-panel" });
    load().then((m) => { mod = m; hold.replaceWith(render(m)); ready?.(); })
      .catch(() => hold.append(h("p", { class: "dim" }, "Could not load this screen. Reload the page and try again.")));
    return hold;
  };
}
