import { ITEMS, canHotbar, isLootId, lootVerbText, stackMax, type InvPos, type InventorySlot } from "@stratum/shared";
import { h, clear, money } from "./dom";
import { itemIcon } from "./icons";

const CSS = `
.invp{position:fixed;z-index:55;inset:0;pointer-events:none;display:flex;align-items:center;justify-content:center;font-size:max(12px,1.5vmin);touch-action:none}
.invp.hidden{display:none}
.invb{box-sizing:border-box;pointer-events:auto;background:#0e0c09;padding:.7em .8em;display:flex;flex-direction:column;gap:.5em;width:min(30em,94vw);max-height:94vh;overflow:auto;overscroll-behavior:contain;color:var(--bone)}
.inv-h{display:flex;justify-content:space-between;align-items:center;gap:.6em;border-bottom:2px solid var(--line);padding-bottom:.35em}
.inv-h b{color:var(--amber);letter-spacing:.08em}
.inv-h .inv-cap{color:var(--dim);font-size:.85em;flex:1;text-align:right}
.inv-x{flex:none;min-width:44px;min-height:44px;padding:0 .6em;font:inherit;font-weight:bold;cursor:pointer;pointer-events:auto}
.inv-sec{color:var(--dim);font-size:max(10px,.78em);letter-spacing:.12em;text-transform:uppercase;margin-top:.1em}
.inv-grid{display:grid;grid-template-columns:repeat(5,minmax(44px,1fr));gap:.3em}
.inv-grid.ihot{grid-template-columns:repeat(4,minmax(44px,1fr))}
.ivc{position:relative;aspect-ratio:1/1;min-width:44px;min-height:44px;display:grid;place-items:center;padding:0;background:#14110d;border:2px solid #2f2b22;color:var(--bone);font:inherit;cursor:pointer;touch-action:manipulation;user-select:none;-webkit-user-select:none}
.ivc.full{background:#1e1a12;border-color:#6a6450}
.ivc.sel{border-color:var(--amber);background:#2a2210;box-shadow:0 0 0 2px #000,0 0 0 4px var(--amber)}
.ivc.held{border-color:#9fd8a6}
.ivc.tgt{outline:2px dashed #9fd8a6;outline-offset:-4px}
.ivc.over{background:#2a2210}
.ivc:focus-visible{outline:2px solid #fff}
.ivc .ico{width:70%;height:70%;image-rendering:pixelated;pointer-events:none}
.ivc .n{position:absolute;right:.2em;bottom:.05em;color:#e8d070;font-weight:bold;font-size:.95em;text-shadow:1px 1px 0 #000;pointer-events:none}
.ivc .k{position:absolute;left:.25em;top:.05em;color:#7d7a6c;font-size:max(10px,.78em);font-style:normal;pointer-events:none}
.inv-info{min-height:2.7em;font-size:.88em;line-height:1.35;color:var(--bone)}
.inv-info b{color:var(--amber)}.inv-info i{font-style:normal;color:var(--dim)}
.inv-note{min-height:1.2em;font-size:.82em;color:#ffb8a8}
.inv-bar{display:flex;flex-wrap:wrap;gap:.35em}
.inv-bar .btn{flex:1 1 auto;min-height:44px;min-width:44px;padding:0 .7em;font:inherit;cursor:pointer;pointer-events:auto}
.inv-help{color:var(--dim);font-size:max(10px,.78em)}
@media (pointer:coarse){.inv-help{display:none}}
@media (max-width:620px) and (orientation:portrait){.invp{align-items:flex-start;padding-top:calc(env(safe-area-inset-top,0px) + 44px)}.invb{width:96vw;font-size:13px;max-height:calc(100vh - 150px)}}
@media (max-height:520px) and (orientation:landscape){
 .invp{align-items:flex-start;justify-content:flex-end;padding:calc(env(safe-area-inset-top,0px) + 4px) calc(env(safe-area-inset-right,0px) + 6px) 0 0}
 .invb{width:min(38em,64vw);max-height:calc(100vh - 12px);font-size:11px;padding:.45em .6em;display:grid;grid-template-columns:1fr auto;column-gap:.7em;row-gap:.3em;align-content:start}
 .inv-h{grid-column:1 / -1}.inv-left{display:flex;flex-direction:column;gap:.3em}.inv-right{display:flex;flex-direction:column;gap:.3em;width:11.5em}
 .inv-help{display:none}.inv-info{min-height:0}
}
`;

export interface InvSnap { hotbar: InventorySlot[]; pack: InventorySlot[]; packCap: number; carried: number; sel: number }
type Sel = InvPos | null;

/**
 * The I-key inventory screen. Purely a view + intent sender: every change is a validated server message (inv_move / inv_split /
 * inv_sort / drop) and the next snapshot redraws it, so it can never show a state the server does not have. The panel itself
 * is the only pointer-active area, so movement keys (and the touch thumbstick) keep working while it is open.
 */
export class InventoryPanel {
  readonly el = h("div", { class: "invp hidden", id: "inv-panel", role: "dialog", "aria-modal": "true", "aria-label": "Inventory" });
  onMove: (from: InvPos, to: InvPos, count?: number, item?: string) => void = () => {};
  onSplit: (from: InvPos, count?: number, item?: string) => void = () => {};
  onSort: () => void = () => {};
  onDrop: (pos: InvPos, count?: number) => void = () => {};
  /** the panel asked to close (X button) */
  onClose: () => void = () => {};
  private static styled = false;
  private sel: Sel = null;
  private selItem = "";
  private last: InvSnap | null = null;
  private key = "";
  private note = "";
  private noteT = 0;
  private drag: InvPos | null = null;

  constructor() {
    if (!InventoryPanel.styled) { InventoryPanel.styled = true; const st = document.createElement("style"); st.textContent = CSS; document.head.append(st); }
    this.el.addEventListener("keydown", (e) => {
      if (e.repeat && (e.key === "Enter" || e.key === " ")) e.preventDefault();
    });
  }

  get isOpen() { return !this.el.classList.contains("hidden"); }
  open(s: InvSnap | null) { this.el.classList.remove("hidden"); document.body.classList.add("inv-open"); this.key = ""; if (s) this.update(s); }
  close() { this.el.classList.add("hidden"); document.body.classList.remove("inv-open"); this.sel = null; this.selItem = ""; this.drag = null; this.key = ""; }
  toggle(s: InvSnap | null) { if (this.isOpen) this.close(); else this.open(s); }
  /** Selected slot (for the Z / Delete shortcut). */
  get selected(): Sel { return this.sel; }
  /** Server notice text (refusals) shown inside the panel as well as in the toast. */
  setNote(t: string) { this.note = t; this.noteT = performance.now(); const n = this.el.querySelector(".inv-note"); if (n) n.textContent = t; }

  private slotAt(p: InvPos): InventorySlot | undefined { const s = this.last; return s ? (p.z === "hotbar" ? s.hotbar[p.i] : s.pack[p.i]) : undefined; }

  update(s: InvSnap) {
    this.last = s;
    if (!this.isOpen) return;
    // forget a selection whose slot changed under it (moved, sold, dropped, picked up elsewhere)
    if (this.sel) { const cur = this.slotAt(this.sel); if (!cur?.itemId || cur.itemId !== this.selItem) { this.sel = null; this.selItem = ""; } }
    if (this.note && performance.now() - this.noteT > 2800) this.note = "";
    const key = JSON.stringify([s.hotbar, s.pack, s.packCap, Math.round(s.carried), s.sel, this.sel, this.note]);
    if (key === this.key) return;
    this.key = key;
    this.render(s);
  }

  private tap(p: InvPos, shift: boolean) {
    const cur = this.slotAt(p);
    if (this.sel) {
      if (this.sel.z === p.z && this.sel.i === p.i) { this.sel = null; this.selItem = ""; this.rerender(); return; }
      const from = this.sel, item = this.selItem;
      this.sel = null; this.selItem = "";
      this.onMove(from, this.targetFor(p), undefined, item);
      this.rerender(); return;
    }
    if (!cur?.itemId) return;
    if (shift && stackMax(cur.itemId) > 1 && cur.count > 1) { this.onSplit(p, undefined, cur.itemId); return; }
    this.sel = p; this.selItem = cur.itemId;
    this.rerender();
  }
  /** An empty pack cell means "the first free slot": the server keeps the pack compact. */
  private targetFor(p: InvPos): InvPos { return p.z === "pack" && this.last ? { z: "pack", i: Math.min(p.i, this.last.pack.length) } : p; }
  private rerender() { this.key = ""; if (this.last) this.update(this.last); }

  private cell(z: "hotbar" | "pack", i: number, s: InvSnap): HTMLElement {
    const sl = z === "hotbar" ? s.hotbar[i] : s.pack[i];
    const id = sl?.itemId ?? "";
    const def = id ? ITEMS[id] : undefined;
    const sel = !!this.sel && this.sel.z === z && this.sel.i === i;
    const ranged = def?.category === "ranged" || def?.passive;
    const badge = id && sl ? (stackMax(id) > 1 ? (sl.count > 1 ? `x${sl.count}` : "") : ranged ? String(sl.count) : "") : "";
    const c = h("button", {
      class: `ivc${id ? " full" : ""}${sel ? " sel" : ""}${z === "hotbar" && i === s.sel ? " held" : ""}`, type: "button", "data-z": z, "data-i": String(i),
      "aria-label": id ? `${def?.name ?? id}${sl && sl.count > 1 ? ` x${sl.count}` : ""} (${z} ${i + 1})` : `empty ${z} slot ${i + 1}`, "aria-pressed": sel ? "true" : "false", draggable: !!id,
      title: def?.name ?? "empty",
      on: {
        click: (e: Event) => this.tap({ z, i }, (e as MouseEvent).shiftKey),
        dragstart: (e: Event) => { if (!id) { e.preventDefault(); return; } this.drag = { z, i }; (e as DragEvent).dataTransfer?.setData("text/plain", `${z}:${i}`); (e as DragEvent).dataTransfer?.setDragImage?.(c, 20, 20); },
        dragover: (e: Event) => { if (this.drag) { e.preventDefault(); c.classList.add("over"); } },
        dragleave: () => c.classList.remove("over"),
        dragend: () => { this.drag = null; },
        drop: (e: Event) => {
          e.preventDefault(); c.classList.remove("over");
          const from = this.drag; this.drag = null;
          if (!from || (from.z === z && from.i === i)) return;
          const src = this.slotAt(from);
          this.sel = null; this.selItem = "";
          this.onMove(from, this.targetFor({ z, i }), undefined, src?.itemId);
        },
      },
    });
    if (z === "hotbar") c.append(h("i", { class: "k" }, String(i + 1)));
    if (id) c.append(itemIcon(id));
    if (badge) c.append(h("b", { class: "n" }, badge));
    return c;
  }

  private render(s: InvSnap) {
    const sel = this.sel ? this.slotAt(this.sel) : undefined;
    const selDef = sel?.itemId ? ITEMS[sel.itemId] : undefined;
    const hot = h("div", { class: "inv-grid ihot" }), pack = h("div", { class: "inv-grid ipack" });
    for (let i = 0; i < s.hotbar.length; i++) hot.append(this.cell("hotbar", i, s));
    for (let i = 0; i < s.packCap; i++) pack.append(this.cell("pack", i, s));
    // while a pack item is picked up, hotbar slots it may go to are hinted; loot never fits there
    if (this.sel && selDef && !canHotbar(selDef.id)) hot.querySelectorAll(".ivc").forEach((e) => (e as HTMLElement).style.opacity = ".5");
    let info: Array<Node | string>;
    if (sel && selDef && this.sel) {
      const max = stackMax(selDef.id);
      const worth = isLootId(selDef.id) ? `  Worth ~${money((selDef.value ?? 0) * sel.count)}` : "";
      info = [h("b", null, selDef.name), sel.count > 1 && max > 1 ? ` x${sel.count}` : "", h("i", null, worth), h("br"), lootVerbText(selDef.id) ? h("i", null, `${lootVerbText(selDef.id)} `) : "", h("i", null, selDef.desc ?? (isLootId(selDef.id) ? (max > 1 ? `Stacks up to ${max} per slot.` : "Relic. One per slot.") : selDef.category))];
    } else info = [h("i", null, "Tap an item, then tap where it goes. Tap another item to swap. Loot stays in the pack; tools can go on the hotbar.")];
    const canSplit = !!sel && !!selDef && stackMax(selDef.id) > 1 && sel.count > 1;
    const btn = (label: string, id: string, fn: () => void, disabled = false, title = "") => h("button", { class: "btn", type: "button", id, disabled, title, on: { click: fn } }, label);
    const act = h("div", { class: "inv-bar" },
      btn("Split", "inv-split", () => { if (this.sel && sel) this.onSplit(this.sel, undefined, sel.itemId); }, !canSplit, "Split the stack in half (Shift-click)"),
      btn(canSplit ? "Drop 1" : "Drop", "inv-drop1", () => { if (this.sel && sel) this.onDrop(this.sel, canSplit ? 1 : undefined); }, !sel, "Drop one (Z)"),
      btn("Drop all", "inv-dropall", () => { if (this.sel && sel) this.onDrop(this.sel); }, !canSplit, "Drop the whole stack (Shift+Z)"),
      btn("Sort", "inv-sort", () => this.onSort(), false, "Merge stacks and group by type"));
    const active = typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    const focusKey = active && this.el.contains(active)
      ? (active.getAttribute("data-z") ? `${active.getAttribute("data-z")}:${active.getAttribute("data-i")}` : active.id ? `#${active.id}` : null)
      : null;
    clear(this.el);
    const left = h("div", { class: "inv-left" }, h("div", { class: "inv-sec" }, "Hotbar"), hot, h("div", { class: "inv-sec" }, `Pack  ${s.pack.length}/${s.packCap} slots`), pack);
    const right = h("div", { class: "inv-right" }, h("div", { class: "inv-info" }, ...info), h("div", { class: "inv-note" }, this.note), act, h("div", { class: "inv-help" }, "I / Esc close  -  Z drop  -  Shift-click split  -  drag to move"));
    this.el.append(h("div", { class: "px invb" },
      h("div", { class: "inv-h" }, h("b", null, "INVENTORY"), h("span", { class: "inv-cap" }, `carried ${money(s.carried)}`),
        h("button", { class: "btn inv-x", type: "button", id: "inv-close", "aria-label": "Close inventory", on: { click: () => this.onClose() } }, matchMedia("(pointer:coarse)").matches ? "X" : "X  (I)")),
      left, right));
    if (focusKey) {
      const target = focusKey.startsWith("#")
        ? this.el.querySelector(focusKey)
        : (() => { const [z, i] = focusKey.split(":"); return this.el.querySelector(`[data-z="${z}"][data-i="${i}"]`); })();
      const next = target && !(target as HTMLButtonElement).disabled
        ? target
        : (this.el.querySelector('[data-z="hotbar"][data-i="0"]') ?? this.el.querySelector("#inv-sort"));
      (next as HTMLElement | null)?.focus();
    }
  }
}
