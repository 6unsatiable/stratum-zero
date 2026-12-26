import { NOTE_BY_ID, type ServerMsg, type TradeLine } from "@stratum/shared";
import { h, clear, money } from "./dom";

type TradeState = Extract<ServerMsg, { t: "trade_state" }>;

const CSS = `
.trade{position:fixed;z-index:26;right:2vmin;top:50%;transform:translateY(-50%);width:min(27em,44vw);max-height:84vh;pointer-events:none;font-size:max(12px,1.5vmin)}
.trade.hidden{display:none}
.trade-box{pointer-events:auto;background:#0e0c09;padding:.8em;display:flex;flex-direction:column;gap:.5em;max-height:84vh}
.trade-h{display:flex;justify-content:space-between;align-items:baseline;border-bottom:2px solid var(--line);padding-bottom:.4em}
.trade-h b{color:var(--amber);letter-spacing:.08em}
.trade-sub{color:var(--dim);font-weight:normal;font-size:.85em;line-height:1.35}
.trade-cash{display:flex;gap:1.2em;align-items:baseline}.trade-cash b{font-size:1.25em;color:var(--amber)}.trade-cash span{color:var(--dim);font-size:.8em}
.trade-list{display:flex;flex-direction:column;gap:.35em;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;min-height:0}
.trade-sec{color:var(--dim);font-size:.75em;letter-spacing:.14em;text-transform:uppercase;margin-top:.3em}
.tline{flex:none;pointer-events:auto;cursor:pointer;display:flex;gap:.6em;align-items:center;text-align:left;background:#14110d;border:2px solid #3a362c;padding:.45em .55em;color:var(--bone);min-height:44px;font:inherit}
.tline:hover:not(:disabled),.tline:focus-visible{border-color:var(--amber);background:#1f1a10}
.tline:disabled{opacity:.42;cursor:not-allowed}
.tline .tl-k{flex:none;width:1.6em;height:1.6em;display:grid;place-items:center;border:2px solid var(--line);color:var(--amber);font-size:.85em}
.tline .tl-t{flex:1;display:flex;flex-direction:column;gap:.15em;min-width:0}.tline .tl-t b{font-weight:bold}.tline .tl-t i{font-style:normal;color:var(--dim);font-weight:normal;font-size:.8em;line-height:1.3}
.tline .tl-p{flex:none;color:var(--amber);font-weight:bold}.tline.sell .tl-p{color:#9fd8a6}.tline.cursed{border-color:#7a3a8a}.tline.cursed .tl-p{color:#d79cff}
.tline .tl-q{color:var(--dim);font-size:.75em;font-weight:normal}
.trade-note{min-height:1.3em;color:#bfe8c8;font-weight:normal;font-size:.9em}.trade-note.bad{color:#ffb8a8}
.trade-close{pointer-events:auto;min-width:44px;min-height:44px}
.notecard{position:fixed;z-index:27;left:50%;bottom:calc(env(safe-area-inset-bottom,0px) + 18vh);transform:translateX(-50%);width:min(30em,90vw);background:#d8cfb4;color:#1c1710;border:3px solid #000;box-shadow:4px 4px 0 #000;padding:.65em .85em .9em 1.05em;font-family:"Courier New",monospace;font-weight:normal;line-height:1.5;text-shadow:none;cursor:pointer;pointer-events:auto}
.notecard.hidden{display:none}.notecard .nc-head{display:flex;align-items:center;justify-content:space-between;gap:.6em;margin-bottom:.2em}.notecard .nt{font-weight:bold;letter-spacing:.08em;text-transform:uppercase}.notecard .nb{font-size:.78em;color:#5a5444;margin-bottom:.4em}.notecard .nf{font-size:.72em;color:#7a3a1a;margin-top:.4em}
.notecard .nc-close,#ui .notecard .nc-close{flex:none;min-width:44px;min-height:44px;padding:0;display:grid;place-items:center;background:#1c1710;color:#f3ebd2;border:2px solid #000;font:bold 24px/1 "Courier New",monospace;cursor:pointer;pointer-events:auto;margin:-.25em -.3em 0 0;text-shadow:none}
.notecard .nc-close:hover,.notecard .nc-close:focus-visible,#ui .notecard .nc-close:hover,#ui .notecard .nc-close:focus-visible{background:#5a1f16;color:#fff}
@media (pointer:coarse){.tline .tl-k{display:none}}
@media (max-width:620px) and (orientation:portrait){.trade{right:50%;top:calc(env(safe-area-inset-top,0px) + 60px);transform:translateX(50%);width:94vw;max-height:calc(100vh - 150px);font-size:13px}.trade-box{max-height:calc(100vh - 150px)}.notecard{bottom:34vh}}
@media (max-height:520px) and (orientation:landscape){.trade{width:min(26em,52vw);top:calc(env(safe-area-inset-top,0px) + 58px);transform:none;max-height:calc(100vh - 66px);font-size:13px}.tline .tl-t i{font-size:.9em}.trade-box{max-height:calc(100vh - 66px);padding:.5em}.tline{min-height:44px}.trade-sub{display:none}}
`;

/** Lamplighter trader / repair bench / Idol Altar panel. Mounted on `el`, shown only while the server says it is open. */
export class TradePanel {
  readonly el = h("div", { class: "trade hidden", id: "trade-panel", role: "dialog", "aria-modal": "true", "aria-label": "Trade" });
  readonly noteEl = h("div", { class: "notecard hidden", id: "note-card", role: "dialog", "aria-label": "Wall note" });
  /** buy / sell / craft / repair / close -> ws */
  onOp: (op: TradeLine["op"] | "close", id: string) => void = () => {};
  private key = "";
  private noteTimer = 0;
  private static styled = false;
  /** carried / banked from the snapshot, for the cash header */
  private wallet = { banked: 0, carried: 0 };
  private last: TradeState | null = null;

  private noteOpenedAt = 0;
  constructor() {
    if (!TradePanel.styled) { TradePanel.styled = true; const st = document.createElement("style"); st.textContent = CSS; document.head.append(st); }
    this.el.addEventListener("keydown", (e) => {
      if (e.repeat && (e.key === "Enter" || e.key === " ")) e.preventDefault();
    });
    this.noteEl.addEventListener("click", () => this.hideNote());
    window.addEventListener("pointerdown", (e) => {
      if (!this.noteOpen || performance.now() - this.noteOpenedAt < 250) return;
      if (!this.noteEl.contains(e.target as Node)) this.hideNote();
    });
  }

  get isOpen() { return !this.el.classList.contains("hidden"); }
  get noteOpen() { return !this.noteEl.classList.contains("hidden"); }
  setWallet(banked: number, carried: number) {
    if (banked === this.wallet.banked && carried === this.wallet.carried) return;
    this.wallet = { banked, carried };
    if (this.isOpen && this.last) { this.key = ""; this.render(this.last); }
  }

  update(m: TradeState) {
    this.last = m;
    if (!m.open) { this.el.classList.add("hidden"); this.key = ""; if (m.note) this.setNote(m.note, true); return; }
    this.render(m);
  }
  /** Floor swap / run end / death: forget everything */
  hide() { this.el.classList.add("hidden"); this.key = ""; this.last = null; this.hideNote(); }

  private setNote(text: string, bad = false) {
    const n = this.el.querySelector(".trade-note");
    if (n) { n.textContent = text; n.classList.toggle("bad", bad || /not enough|no room|full|refuse|will not|missing|far|already|cold|shaken|gone/i.test(text)); }
  }

  private render(m: TradeState) {
    const key = JSON.stringify([m.kind, m.cash, m.stock, this.wallet]);
    const noteChanged = !!m.note;
    if (key === this.key && !noteChanged) return;
    this.key = key;
    const wasOpen = this.isOpen;
    this.el.classList.remove("hidden");
    const kind = m.kind ?? "trader";
    const title = kind === "trader" ? "THE LAMPLIGHTER" : kind === "bench" ? "WORKBENCH" : "IDOL ALTAR";
    const sub = kind === "trader" ? "Spends banked cash first, then your carried relics. Buys relics at 60%, paid straight into your bank. He leaves when the roof starts to go."
      : kind === "bench" ? "Craft from what you carry, or buy one mod for the weapon in your hand. Hammering is heard 8 m away." : "One offering per altar. It gives a Dread Card boon and always takes something.";
    const lines = m.stock ?? [];
    const keys = "123456789";
    let n = 0;
    const row = (l: TradeLine) => {
      const hot = n < keys.length ? keys[n++]! : "";
      const price = l.id.startsWith("mod:") && l.desc === "Fitted." ? "" : l.op === "craft" && !l.id.startsWith("mod:") ? (l.soldOut ? "" : "free") : l.op === "sell" ? `+${money(l.price)}` : l.price > 0 ? money(l.price) : "free";
      const cls = `tline ${l.op === "sell" ? "sell" : ""} ${l.id === "cursed_idol" ? "cursed" : ""}`;
      return h("button", { class: cls, type: "button", disabled: !!l.soldOut, "data-line": l.id, on: { click: () => this.onOp(l.op, l.id) } },
        h("span", { class: "tl-k" }, hot),
        h("span", { class: "tl-t" }, h("b", null, l.label, l.qty !== undefined && !l.soldOut ? h("span", { class: "tl-q" }, `  x${l.qty} left`) : l.soldOut && l.op === "buy" && l.qty === 0 ? h("span", { class: "tl-q" }, "  sold out") : null), l.desc ? h("i", null, l.desc) : null),
        h("span", { class: "tl-p" }, price));
    };
    this.keyMap = [];
    const buys = lines.filter((l) => l.op !== "sell"), sells = lines.filter((l) => l.op === "sell");
    const list = h("div", { class: "trade-list" });
    if (buys.length) list.append(h("div", { class: "trade-sec" }, kind === "trader" ? "For sale" : kind === "bench" ? "Recipes and service" : "Offerings"), ...buys.map((l) => { this.keyMap.push(l); return row(l); }));
    if (sells.length) list.append(h("div", { class: "trade-sec" }, "Sell relics"), ...sells.map((l) => { this.keyMap.push(l); return row(l); }));
    const prevNote = wasOpen && this.lastKind === kind ? this.el.querySelector(".trade-note")?.textContent ?? "" : "";
    const prevScroll = wasOpen && this.lastKind === kind ? (this.el.querySelector(".trade-list")?.scrollTop ?? 0) : 0;
    const active = typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    const focusLine = wasOpen && active && this.el.contains(active) ? (active.getAttribute("data-line") ?? (active.id === "trade-close" ? "#trade-close" : null)) : null;
    this.lastKind = kind;
    clear(this.el);
    this.el.append(h("div", { class: "px trade-box" },
      h("div", { class: "trade-h" }, h("b", null, title), h("button", { class: "btn trade-close", type: "button", id: "trade-close", "aria-label": "Close", on: { click: () => this.onOp("close", "") } }, matchMedia("(pointer:coarse)").matches ? "× Close" : "× Close (E / Esc)")),
      h("div", { class: "trade-sub" }, sub),
      h("div", { class: "trade-cash" }, h("b", null, money(m.cash)), h("span", null, `banked ${money(this.wallet.banked)} + carried ${money(this.wallet.carried)}`)),
      list,
      h("div", { class: "trade-note" }, m.note ?? prevNote)));
    if (prevScroll > 0) list.scrollTop = prevScroll;
    if (focusLine) {
      const esc = typeof globalThis.CSS?.escape === "function" ? globalThis.CSS.escape(focusLine) : focusLine.replace(/"/g, '\\"');
      const target = focusLine === "#trade-close" ? this.el.querySelector("#trade-close") : this.el.querySelector(`[data-line="${esc}"]`);
      const next = target && !(target as HTMLButtonElement).disabled
        ? target
        : (Array.from(list.children).find((c) => c.classList?.contains("tline") && !(c as HTMLButtonElement).disabled) ?? this.el.querySelector("#trade-close"));
      (next as HTMLElement | null)?.focus();
    }
    if (m.note) this.setNote(m.note);
  }

  private keyMap: TradeLine[] = [];
  private lastKind = "";
  /** Desktop shortcut: digit 1-9 buys / crafts that line. Returns true when consumed. */
  key1to9(code: string): boolean {
    if (!this.isOpen || !/^(Digit|Numpad)[1-9]$/.test(code)) return false;
    const l = this.keyMap[Number(code.slice(-1)) - 1];
    if (l && !l.soldOut) this.onOp(l.op, l.id);
    return true;
  }

  // ── wall note card ──
  showNote(id: string, first: boolean) {
    const n = NOTE_BY_ID.get(id);
    if (!n) return;
    clear(this.noteEl);
    const closeBtn = h("button", {
      class: "nc-close", id: "note-close", type: "button", "aria-label": "Close note", title: "Close (E / Esc)",
      on: { click: (e: Event) => { e.stopPropagation(); this.hideNote(); } },
    }, "×");
    this.noteEl.append(
      h("div", { class: "nc-head" }, h("div", { class: "nt" }, n.title), closeBtn),
      h("div", { class: "nb" }, n.by),
      h("div", null, n.text));
    if (first) this.noteEl.append(h("div", { class: "nf" }, "Added to your journal."));
    this.noteOpenedAt = performance.now();
    this.noteEl.classList.remove("hidden");
    clearTimeout(this.noteTimer);
    this.noteTimer = window.setTimeout(() => this.hideNote(), 11000);
  }
  hideNote() { clearTimeout(this.noteTimer); this.noteEl.classList.add("hidden"); }
}
