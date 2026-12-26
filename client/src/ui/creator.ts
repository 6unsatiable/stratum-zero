import {
  ACCENT_COLORS, CATALOG, COAT_COLORS, HAIR_COLORS, LAMP_TINTS, PANTS_COLORS, SKIN_TONES, TRAIT_IDS, DEFAULT_CHARACTER,
  accentOf, cosmeticDef, cosmeticLocked, cosmeticUnlockHint, hairColorOf, pantsColorOf, sanitizeCharacterConfig, topColorOf, type CharacterConfig, type CosmeticField,
} from "@stratum/shared";
import { journal } from "../game/journal";
import { meta, OUTFIT_SLOTS } from "../game/meta";
import { traitHint, traitLocked } from "../game/traitProgress";
import type { HubScene, StageFocus } from "../game/hubScene";
import { h, clear } from "./dom";
import { thumbs, type ThumbView } from "./creatorThumbs";
import { playerName } from "../net/account";
import { ColorPicker } from "./colorPicker";

export const TRAITS: Array<{ id: CharacterConfig["trait"]; name: string; pro: string; con: string; blurb: string }> = [
  { id: "hypervigilant", name: "Hypervigilant", pro: "+25% headlamp cone. Auto-pings nearby real crates.", con: "+15% Lucidity drain.", blurb: "You see more, and it costs you. Best when you trust your eyes less than your squad." },
  { id: "skeptic", name: "Skeptic", pro: "Hallucinations take 50% longer to form.", con: "Revives teammates 20% slower.", blurb: "Hard to fool. Slow to believe a downed friend is really down." },
  { id: "hauler", name: "Hauler", pro: "+2 backpack slots.", con: "-8% sprint speed.", blurb: "Carry the extra crate. Do not expect to outrun anything." },
  { id: "quiet_step", name: "Quiet Step", pro: "-35% footstep noise radius.", con: "-10 max HP.", blurb: "Soft boots, thin skin. Let the dark walk past you." },
];

type Target = "skinTone" | "hc" | "coatColor" | "tc" | "pc" | "ac" | "lampTint";
const TARGETS: Record<Target, { label: string; palette: readonly string[]; auto: boolean; get: (c: CharacterConfig) => string }> = {
  skinTone: { label: "Skin", palette: SKIN_TONES, auto: false, get: (c) => c.skinTone },
  hc: { label: "Hair", palette: HAIR_COLORS, auto: true, get: hairColorOf },
  coatColor: { label: "Jacket", palette: COAT_COLORS, auto: false, get: (c) => c.coatColor },
  tc: { label: "Top", palette: COAT_COLORS, auto: true, get: topColorOf },
  pc: { label: "Pants", palette: PANTS_COLORS, auto: true, get: pantsColorOf },
  ac: { label: "Accent", palette: ACCENT_COLORS, auto: true, get: accentOf },
  lampTint: { label: "Lamp", palette: LAMP_TINTS, auto: false, get: (c) => c.lampTint },
};

type Sec =
  | { k: "grid"; field: CosmeticField; label: string; view: ThumbView }
  | { k: "color"; t: Target }
  | { k: "sliders" };
interface TabDef { id: string; label: string; focus: StageFocus; flip?: boolean; secs: Sec[] }
const TABS: TabDef[] = [
  { id: "head", label: "Head", focus: "head", secs: [{ k: "grid", field: "headStyle", label: "Head shape", view: "head" }, { k: "color", t: "skinTone" }, { k: "grid", field: "bodyBuild", label: "Build", view: "full" }, { k: "sliders" }] },
  { id: "face", label: "Face", focus: "head", secs: [{ k: "grid", field: "ey", label: "Eyes", view: "face" }, { k: "grid", field: "sc", label: "Scars", view: "face" }, { k: "grid", field: "tt", label: "Tattoos", view: "face" }, { k: "grid", field: "bd", label: "Beard", view: "face" }] },
  { id: "hair", label: "Hair", focus: "head", secs: [{ k: "grid", field: "hairStyle", label: "Style", view: "head" }, { k: "color", t: "hc" }] },
  { id: "hat", label: "Hat", focus: "head", secs: [{ k: "grid", field: "helmet", label: "Hats & helmets", view: "head" }, { k: "grid", field: "mk", label: "Masks", view: "face" }, { k: "color", t: "ac" }] },
  { id: "top", label: "Top", focus: "torso", secs: [{ k: "grid", field: "tp", label: "Undershirt", view: "torso" }, { k: "color", t: "tc" }] },
  { id: "outer", label: "Jacket", focus: "torso", secs: [{ k: "grid", field: "outerwear", label: "Outerwear", view: "torso" }, { k: "color", t: "coatColor" }] },
  { id: "pants", label: "Pants", focus: "legs", secs: [{ k: "grid", field: "pn", label: "Pants", view: "legs" }, { k: "color", t: "pc" }] },
  { id: "boots", label: "Boots", focus: "feet", secs: [{ k: "grid", field: "bt", label: "Boots", view: "feet" }] },
  { id: "gloves", label: "Gloves", focus: "torso", secs: [{ k: "grid", field: "gloveStyle", label: "Gloves", view: "hands" }] },
  { id: "back", label: "Back", focus: "torso", flip: true, secs: [{ k: "grid", field: "bk", label: "Pack & gear", view: "back" }] },
  { id: "acc", label: "Gear", focus: "torso", secs: [{ k: "grid", field: "nk", label: "Neck", view: "torso" }, { k: "grid", field: "sh", label: "Shoulder", view: "torso" }, { k: "grid", field: "pa", label: "Patch", view: "torso" }, { k: "grid", field: "charm", label: "Charm", view: "hips" }, { k: "grid", field: "lp", label: "Lamp style", view: "head" }, { k: "color", t: "lampTint" }, { k: "color", t: "ac" }] },
  { id: "colors", label: "Colors", focus: "full", secs: [] },
  { id: "trait", label: "Trait", focus: "full", secs: [] },
];
const HOLDS: Array<string | null> = [null, "pickaxe", "shovel", "flare_gun", "rusty_revolver"];
const HOLD_NAMES: Record<string, string> = { pickaxe: "Pickaxe", shovel: "Shovel", flare_gun: "Flare gun", rusty_revolver: "Revolver" };
let lastTab = "head";

const cfgHas = (c: CharacterConfig, f: CosmeticField) => ((c as unknown as Record<string, number | undefined>)[f] ?? 0);
const same = (a: CharacterConfig, b: CharacterConfig) => JSON.stringify(a) === JSON.stringify(b);

/** Character creator: category tabs + thumbnail grids + colour picker + saved outfits. The live 3D preview is the hub stage (see HubScene.setCreatorMode). */
export class Creator {
  readonly el = h("div", { class: "creator cr" });
  /** buttons that sit on top of the 3D stage (rotate / zoom / pose) */
  readonly stageControls = h("div", { class: "cr-stage" });
  private cfg: CharacterConfig;
  private locked = false;
  private lockMsg = "";
  private toast = h("div", { class: "creator-toast" });
  private tab = lastTab;
  private target: Target = "coatColor";
  private history: CharacterConfig[] = [];
  private hub: HubScene | null = null;
  private picker: ColorPicker;
  private saving = false;
  private nameIn = h("div", { class: "cr-name" }, playerName());
  private scroll = 0;
  private flipped = false;

  constructor(cfg: CharacterConfig, private upgrades: () => Record<string, number>, private onChange: (c: CharacterConfig) => void, private onNeedShop?: () => void) {
    this.cfg = sanitizeCharacterConfig(cfg, null);
    this.picker = new ColorPicker((hx) => this.setColor(this.target, hx));
    this.render();
  }

  get config() { return this.cfg; }
  attachHub(hub: HubScene) { this.hub = hub; this.applyFocus(); }
  setConfig(c: CharacterConfig) { this.cfg = sanitizeCharacterConfig(c, null); this.history = []; this.render(); }
  setLocked(locked: boolean, msg = "") { if (locked === this.locked && msg === this.lockMsg) return; this.locked = locked; this.lockMsg = msg; if (locked) this.saving = false; this.render(); }
  refresh() { this.cfg = sanitizeCharacterConfig(this.cfg, this.upgrades(), this.achievements()); this.nameIn.textContent = playerName(); this.render(); }
  /** called when the creator tab becomes visible/hidden */
  setActive(on: boolean) { if (!this.hub) return; this.hub.setCreatorMode(on && !this.locked); if (on) this.applyFocus(); else thumbs.cancel(); }

  // ───────── state changes ─────────
  private commit(next: CharacterConfig, record = true) {
    next = sanitizeCharacterConfig(next, null);
    if (same(next, this.cfg)) return;
    if (record) { this.history.push(this.cfg); if (this.history.length > 40) this.history.shift(); }
    this.cfg = next; this.onChange(next); this.render();
  }
  private setField(k: string, v: number | string | undefined) {
    if (this.locked) return;
    if (k === "trait" && traitLocked(v as CharacterConfig["trait"])) return;
    const n = { ...this.cfg } as unknown as Record<string, unknown>; if (v === undefined) delete n[k]; else n[k] = v;
    this.commit(n as unknown as CharacterConfig);
  }
  private setColor(t: Target, hx: string | undefined) {
    if (this.locked) return;
    const n = { ...this.cfg } as unknown as Record<string, unknown>; if (hx === undefined) delete n[t]; else n[t] = hx;
    // dragging the picker emits a stream: merge into one undo step
    this.commitColorStream(n as unknown as CharacterConfig);
  }
  private lastColorAt = 0;
  private commitColorStream(next: CharacterConfig) {
    const now = performance.now(), rec = now - this.lastColorAt > 700; this.lastColorAt = now;
    next = sanitizeCharacterConfig(next, null); if (same(next, this.cfg)) return;
    if (rec) { this.history.push(this.cfg); if (this.history.length > 40) this.history.shift(); }
    this.cfg = next; this.onChange(next); this.renderSoft();
  }
  undo() { const p = this.history.pop(); if (!p || this.locked) return; this.cfg = p; this.onChange(p); this.render(); }
  reset() { if (this.locked) return; this.commit({ ...DEFAULT_CHARACTER, trait: this.cfg.trait }); }
  randomize() {
    if (this.locked) return;
    const up = this.upgrades(), R = Math.random;
    const pick = <T,>(a: readonly T[]) => a[Math.floor(R() * a.length)]!;
    const free = (f: CosmeticField) => pick(CATALOG[f].filter((d) => !cosmeticLocked(f, d.v, up, this.achievements()))).v;
    const n: Record<string, unknown> = {
      bodyBuild: free("bodyBuild"), headStyle: free("headStyle"), hairStyle: free("hairStyle"), skinTone: pick(SKIN_TONES), helmet: free("helmet"), lampTint: pick(LAMP_TINTS),
      outerwear: free("outerwear"), coatColor: pick(COAT_COLORS), gloveStyle: free("gloveStyle"), charm: free("charm"), trait: pick(TRAIT_IDS.filter((t) => !traitLocked(t))),
      hc: pick(HAIR_COLORS), tc: pick(COAT_COLORS), pc: pick(PANTS_COLORS), ac: pick(ACCENT_COLORS), ht: 1 + Math.floor(R() * 3), wd: 1 + Math.floor(R() * 3),
    };
    for (const f of ["ey", "bd", "tp", "pn", "bt", "lp"] as const) n[f] = free(f);
    for (const f of ["sc", "tt", "mk", "bk", "nk", "sh", "pa"] as const) n[f] = R() < 0.55 ? free(f) : 0;
    this.commit(n as unknown as CharacterConfig);
  }

  // ───────── saved outfits ─────────
  private slotClick(i: number) {
    if (this.locked) return;
    const cur = meta.data.outfits[i] ?? null;
    if (this.saving || !cur) { meta.setOutfit(i, this.cfg); this.saving = false; this.flash(`Saved to slot ${i + 1}`); this.render(); return; }
    this.commit(sanitizeCharacterConfig(cur, this.upgrades(), this.achievements()));
    if (!same(sanitizeCharacterConfig(cur, null), this.cfg)) this.flash("Locked pieces were swapped out");
  }

  private flash(msg: string) {
    this.toast.textContent = msg; this.toast.classList.add("show");
    clearTimeout((this.toast as unknown as { _t?: number })._t);
    (this.toast as unknown as { _t?: number })._t = window.setTimeout(() => this.toast.classList.remove("show"), 2200);
  }

  // ───────── stage controls ─────────
  private applyFocus() {
    if (!this.hub) return;
    const t = TABS.find((x) => x.id === this.tab);
    this.hub.focus = t?.focus ?? "full";
    if (t?.flip && !this.flipped) { this.hub.setSpin(Math.PI + 0.3); this.flipped = true; }
    else if (!t?.flip && this.flipped) { this.hub.setSpin(0); this.hub.autoSpin = true; this.flipped = false; }
  }
  private renderStageControls() {
    clear(this.stageControls);
    const hub = this.hub; if (!hub) return;
    const P = hub.pose;
    const btn = (label: string, title: string, fn: () => void, on = false, cls = "") => h("button", { class: `cr-sb${on ? " on" : ""} ${cls}`, type: "button", title, "aria-label": title, on: { click: (e) => { e.stopPropagation(); fn(); this.renderStageControls(); } } }, label);
    const holdIdx = HOLDS.indexOf(P.hold);
    this.stageControls.append(
      h("div", { class: "cr-sb-row" },
        btn("\u21B6", "Rotate left", () => hub.setSpin(hub.spin - 0.6)), btn("\u21B7", "Rotate right", () => hub.setSpin(hub.spin + 0.6)),
        btn("\u2194", "Flip to back", () => hub.setSpin(hub.spin + Math.PI)), btn("\u25CC", "Auto turntable", () => { hub.autoSpin = !hub.autoSpin; }, hub.autoSpin),
        btn("\u2212", "Zoom out", () => { hub.zoom = Math.max(0.6, hub.zoom / 1.25); }), btn("+", "Zoom in", () => { hub.zoom = Math.min(2.6, hub.zoom * 1.25); })),
      h("div", { class: "cr-sb-row poses" },
        btn("Idle", "Idle pose", () => { hub.pose = { crouch: false, headlamp: true, hold: null }; }, !P.crouch && !P.hold && P.headlamp),
        btn("Crouch", "Crouch", () => { hub.pose = { ...P, crouch: !P.crouch }; }, P.crouch),
        btn(P.headlamp ? "Lamp on" : "Lamp off", "Toggle headlamp", () => { hub.pose = { ...P, headlamp: !P.headlamp }; }, !P.headlamp),
        btn(P.hold ? HOLD_NAMES[P.hold] ?? "Hold" : "Hold item", "Cycle held item", () => { hub.pose = { ...P, hold: HOLDS[(holdIdx + 1) % HOLDS.length] ?? null }; }, !!P.hold)),
    );
  }

  private achievements(): Set<string> { return new Set(Object.keys(journal.data.ach)); }

  // ───────── rendering ─────────
  private tile(field: CosmeticField, v: number, name: string, view: ThumbView, locked: boolean) {
    const cur = cfgHas(this.cfg, field) === v;
    const def = cosmeticDef(field, v);
    const hint = locked ? cosmeticUnlockHint(field, v) : name;
    const img = h("img", { class: "cr-img", alt: "", draggable: false });
    const base = { ...this.cfg } as unknown as Record<string, unknown>;
    if (field === "tp" && this.cfg.outerwear !== 3 && this.cfg.outerwear !== 8) base.outerwear = 8; // undershirt thumbs show the shirt, not the jacket over it
    if (v === 0 && !(field in DEFAULT_CHARACTER)) delete base[field]; else base[field] = v;
    // bareheaded / none variants should show their own look even if a hat/mask is on
    thumbs.request(base as unknown as CharacterConfig, view, 96, (url) => { img.src = url; img.classList.add("ready"); });
    return h("button", {
      class: `cr-tile${cur ? " on" : ""}${locked ? " lk" : ""}`, type: "button", title: locked ? `${name} — ${hint}` : name, "aria-label": name, "aria-pressed": cur ? "true" : "false",
      "data-cfield": field, "data-cv": String(v),
      on: { click: () => { if (locked) { this.flash(hint); this.onNeedShop?.(); return; } this.setField(field, v); } },
    }, img, h("span", { class: "cr-nm" }, name), locked ? h("span", { class: "cr-lock" }, def?.achId ? "MARK" : "LOCK") : null);
  }

  private gridSec(s: Extract<Sec, { k: "grid" }>) {
    const up = this.upgrades(), achs = this.achievements();
    return h("section", { class: "cr-sec" },
      h("div", { class: "cr-h" }, s.label, h("span", { class: "cr-cur" }, CATALOG[s.field].find((d) => d.v === cfgHas(this.cfg, s.field))?.name ?? "")),
      h("div", { class: "cr-grid" }, ...CATALOG[s.field].map((d) => this.tile(s.field, d.v, d.name, s.view, cosmeticLocked(s.field, d.v, up, achs)))));
  }

  private colorSec(t: Target, compact = true) {
    const T = TARGETS[t], cur = T.get(this.cfg).toLowerCase();
    const isAuto = T.auto && (this.cfg as unknown as Record<string, unknown>)[t] === undefined;
    const sw = (v: string) => h("button", { class: `swatch${!isAuto && cur === v.toLowerCase() ? " on" : ""}`, type: "button", style: { background: v }, title: v, "aria-label": `${T.label} ${v}`, "data-ct": t, "data-cv": v, on: { click: () => { this.setColor(t, v); this.target = t; this.picker.set(v); this.render(); } } });
    return h("section", { class: "cr-sec cr-colors" },
      h("div", { class: "cr-h" }, `${T.label} colour`, h("button", { class: "cr-link", type: "button", on: { click: () => { this.target = t; this.render(); } } }, "Custom")),
      h("div", { class: "cr-sw" },
        T.auto ? h("button", { class: `swatch auto${isAuto ? " on" : ""}`, type: "button", title: "Automatic", "aria-label": `${T.label} automatic`, "data-ct": t, "data-cv": "auto", on: { click: () => { this.setColor(t, undefined); this.render(); } } }, "A") : null,
        ...T.palette.map(sw)),
      !compact || this.target === t && this.tab !== "colors" ? this.pickerBox(t) : null);
  }
  private pickerBox(t: Target) { this.picker.set(TARGETS[t].get(this.cfg)); return h("div", { class: "cr-pick" }, this.picker.el); }

  private slidersSec() {
    const sl = (label: string, k: "ht" | "wd", lo: string, hi: string) => h("label", { class: "cr-sl" }, h("span", null, label),
      h("input", { type: "range", min: 0, max: 4, step: 1, value: String((this.cfg[k] ?? 2)), disabled: this.locked, "aria-label": label, on: { input: (e) => { const v = Number((e.target as HTMLInputElement).value); const n = { ...this.cfg } as unknown as Record<string, unknown>; n[k] = v; this.commitColorStream(n as unknown as CharacterConfig); } } }),
      h("em", null, `${lo} / ${hi}`));
    return h("section", { class: "cr-sec" }, h("div", { class: "cr-h" }, "Proportions"), sl("Height", "ht", "short", "tall"), sl("Width", "wd", "slim", "stocky"));
  }

  private traitsSec() {
    const c = this.cfg;
    return h("section", { class: "cr-sec" },
      h("div", { class: "cr-h" }, "Starting quirk", h("span", { class: "cr-cur" }, "one per miner")),
      h("div", { class: "traits cr-traits" }, ...TRAITS.map((t) => {
        const lk = traitLocked(t.id);
        return h("button", { class: `trait${c.trait === t.id ? " on" : ""}${lk ? " lockedtrait" : ""}`, type: "button", "aria-disabled": lk ? "true" : undefined, "data-ctrait": t.id, on: { click: () => this.setField("trait", t.id) } },
          h("b", null, t.name), h("span", { class: "tb" }, t.blurb), h("span", { class: "pro" }, "+ " + t.pro), h("span", { class: "con" }, "- " + t.con), lk ? h("span", { class: "con" }, "LOCKED: " + traitHint(t.id)) : null);
      })));
  }

  private colorsTab() {
    const keys = Object.keys(TARGETS) as Target[];
    return [
      h("div", { class: "cr-tg" }, ...keys.map((t) => h("button", { class: `cr-tgb${this.target === t ? " on" : ""}`, type: "button", on: { click: () => { this.target = t; this.render(); } } },
        h("i", { style: { background: TARGETS[t].get(this.cfg) } }), TARGETS[t].label))),
      this.colorSec(this.target, false),
    ];
  }

  private slotsRow() {
    return h("div", { class: "cr-slots" },
      ...Array.from({ length: OUTFIT_SLOTS }, (_, i) => {
        const o = meta.data.outfits[i] ?? null;
        const img = h("img", { class: "cr-img", alt: "", draggable: false });
        if (o) thumbs.request(sanitizeCharacterConfig(o, null), "full", 96, (u) => { img.src = u; img.classList.add("ready"); });
        return h("button", { class: `cr-slot${o ? " full" : ""}${this.saving ? " saving" : ""}`, type: "button", "data-cslot": String(i), title: o ? (this.saving ? `Overwrite slot ${i + 1}` : `Wear outfit ${i + 1}`) : `Save current look to slot ${i + 1}`, "aria-label": `Outfit slot ${i + 1}`, on: { click: () => this.slotClick(i) } },
          o ? img : h("span", { class: "cr-plus" }, "+"), h("span", { class: "cr-n" }, String(i + 1)),
          o ? h("span", { class: "cr-x", title: "Delete outfit", on: { click: (e: Event) => { e.stopPropagation(); meta.setOutfit(i, null); this.render(); } } }, "\u00D7") : null);
      }));
  }

  /** cheap refresh while dragging sliders / colour picker: keep DOM, update preview-linked bits only */
  private renderSoft() {
    this.el.querySelectorAll<HTMLElement>(".cr-tg .cr-tgb i").forEach((el, i) => { const t = (Object.keys(TARGETS) as Target[])[i]; if (t) el.style.background = TARGETS[t].get(this.cfg); });
  }

  /** whichever element scrolls (the body on roomy screens, the whole creator on compact ones) */
  private scrollEl(): HTMLElement { const b = this.el.querySelector<HTMLElement>(".cr-body"); return b && b.scrollHeight > b.clientHeight + 1 && getComputedStyle(b).overflowY !== "visible" ? b : this.el; }

  private focusKey(): string | null {
    const a = typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    if (!a || !this.el.contains(a)) return null;
    if (a.id) return `#${a.id}`;
    if (a.dataset.cfield && a.dataset.cv) return `.cr-tile[data-cfield="${a.dataset.cfield}"][data-cv="${a.dataset.cv}"]`;
    if (a.dataset.ct && a.dataset.cv) return `.swatch[data-ct="${a.dataset.ct}"][data-cv="${a.dataset.cv}"]`;
    if (a.dataset.ctrait) return `.trait[data-ctrait="${a.dataset.ctrait}"]`;
    if (a.dataset.cslot) return `.cr-slot[data-cslot="${a.dataset.cslot}"]`;
    if (a.dataset.cact) return `[data-cact="${a.dataset.cact}"]`;
    return null;
  }

  private render() {
    const keep = this.scrollEl().scrollTop;
    const focusSel = this.focusKey();
    clear(this.el);
    thumbs.cancel();
    this.el.classList.toggle("locked", this.locked);
    const tab = TABS.find((t) => t.id === this.tab) ?? TABS[0]!;
    const body = h("div", { class: "cr-body" });
    if (tab.id === "colors") body.append(...this.colorsTab());
    else if (tab.id === "trait") body.append(this.traitsSec());
    else {
      if (tab.id === "top" && this.cfg.outerwear !== 8 && this.cfg.outerwear !== 3) body.append(h("div", { class: "cr-hint" }, `Your ${CATALOG.outerwear.find((d) => d.v === this.cfg.outerwear)?.name ?? "jacket"} covers most of your top.`, h("button", { class: "btn small", type: "button", on: { click: () => this.setField("outerwear", 8) } }, "Take jacket off")));
      for (const s of tab.secs) body.append(s.k === "grid" ? this.gridSec(s) : s.k === "color" ? this.colorSec(s.t) : this.slidersSec());
    }
    this.el.append(
      h("div", { class: "cr-top" },
        this.nameIn,
        h("div", { class: "cr-acts" },
          h("button", { class: "btn small", type: "button", "data-cact": "undo", disabled: !this.history.length || this.locked, on: { click: () => this.undo() } }, "Undo"),
          h("button", { class: "btn small", type: "button", "data-cact": "random", disabled: this.locked, on: { click: () => this.randomize() } }, "Random"),
          h("button", { class: "btn small", type: "button", "data-cact": "reset", disabled: this.locked, on: { click: () => this.reset() } }, "Reset"),
          h("button", { class: `btn small${this.saving ? " armed" : ""}`, type: "button", "data-cact": "save", disabled: this.locked, on: { click: () => { if (this.locked) return; this.saving = !this.saving; this.render(); } } }, this.saving ? "Pick slot" : "Save"))),
      this.slotsRow(),
      ...(this.locked ? [h("div", { class: "cnote" }, this.lockMsg)] : []),
      h("nav", { class: "cr-tabs", role: "tablist" }, ...TABS.map((t) => h("button", { class: `cr-tab${t.id === this.tab ? " on" : ""}`, type: "button", role: "tab", "aria-selected": t.id === this.tab ? "true" : "false", id: `crtab-${t.id}`,
        on: { click: () => { this.tab = lastTab = t.id; this.applyFocus(); this.render(); const sc = this.scrollEl(); sc.scrollTop = sc === this.el ? (() => { const sl = this.el.querySelector<HTMLElement>(".cr-slots"); return sl ? sl.offsetTop + sl.offsetHeight + 4 : 0; })() : 0; } } }, t.label))),
      body, this.toast,
    );
    this.scrollEl().scrollTop = keep;
    this.el.querySelector(".cr-tab.on")?.scrollIntoView({ block: "nearest", inline: "center" });
    if (focusSel) {
      const target = this.el.querySelector<HTMLButtonElement>(focusSel);
      const next = target && !target.disabled ? target : this.el.querySelector<HTMLButtonElement>('[data-cact="random"]:not(:disabled)');
      next?.focus({ preventScroll: true });
    }
    this.renderStageControls();
  }
}
