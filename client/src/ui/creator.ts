import type { CharacterConfig } from "@stratum/shared";
import { COAT_COLORS, LAMP_TINTS, SKIN_TONES, cosmeticLocked, sanitizeCharacter } from "../game/meta";
import { traitHint, traitLocked } from "../game/traitProgress";
import { h, clear } from "./dom";

export const TRAITS: Array<{ id: CharacterConfig["trait"]; name: string; pro: string; con: string }> = [
  { id: "hypervigilant", name: "Hypervigilant", pro: "+25% headlamp cone. Auto-pings nearby real crates.", con: "+15% Lucidity drain." },
  { id: "skeptic", name: "Skeptic", pro: "Hallucinations take 50% longer to form.", con: "Revives teammates 20% slower." },
  { id: "hauler", name: "Hauler", pro: "+2 backpack slots.", con: "-8% sprint speed." },
  { id: "quiet_step", name: "Quiet Step", pro: "-35% footstep noise radius.", con: "-10 max HP." },
];

const BODY = ["Lean", "Standard", "Broad"];
const HEAD = ["Square", "Faceted", "Hawk", "Brute"];
const HAIR = ["Bald", "Buzz", "Shaggy", "Ponytail", "Beanie-tuck"];
const HELMET = ["Vintage Tin", "Hard Hat", "Cloth Cap", "Gas-Mask Hood"];
const OUTER = ["Coveralls", "Flannel", "Trench Coat", "Canvas Vest"];
const GLOVE = ["Leather", "Rubber", "Canvas"];
const CHARM = ["Coin", "Rabbit Foot", "Brass Cross", "Key"];
const LAMP = ["Warm", "Cold", "Amber"];

type NumField = "bodyBuild" | "headStyle" | "hairStyle" | "helmet" | "outerwear" | "gloveStyle" | "charm";

/** Character creator panel. The 3D live preview is the hub stage; this emits config changes. */
export class Creator {
  readonly el = h("div", { class: "creator" });
  private cfg: CharacterConfig;
  private locked = false;
  private lockMsg = "";
  private toast = h("div", { class: "creator-toast" });

  constructor(cfg: CharacterConfig, private upgrades: () => Record<string, number>, private onChange: (c: CharacterConfig) => void, private onNeedShop?: () => void) {
    this.cfg = { ...cfg };
    this.render();
  }

  get config() { return this.cfg; }
  setConfig(c: CharacterConfig) { this.cfg = { ...c }; this.render(); }
  setLocked(locked: boolean, msg = "") { this.locked = locked; this.lockMsg = msg; this.render(); }
  refresh() { this.cfg = sanitizeCharacter(this.cfg, this.upgrades()); this.render(); }

  private set<K extends keyof CharacterConfig>(k: K, v: CharacterConfig[K]) {
    if (this.locked) return;
    if (k === "trait" && traitLocked(v as CharacterConfig["trait"])) return; // trait unlock progression
    this.cfg = { ...this.cfg, [k]: v };
    this.onChange(this.cfg);
    this.render();
  }

  randomize() {
    if (this.locked) return;
    const up = this.upgrades();
    const r = (n: number, field?: "helmet" | "outerwear" | "charm") => {
      for (let i = 0; i < 20; i++) { const v = Math.floor(Math.random() * n); if (!field || !cosmeticLocked(field, v, up)) return v; }
      return 0;
    };
    const pick = <T,>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)]!;
    this.cfg = {
      bodyBuild: r(3) as CharacterConfig["bodyBuild"], headStyle: r(4) as CharacterConfig["headStyle"], hairStyle: r(5) as CharacterConfig["hairStyle"],
      skinTone: pick(SKIN_TONES), helmet: r(4, "helmet") as CharacterConfig["helmet"], lampTint: pick(LAMP_TINTS),
      outerwear: r(4, "outerwear") as CharacterConfig["outerwear"], coatColor: pick(COAT_COLORS), gloveStyle: r(3) as CharacterConfig["gloveStyle"],
      charm: r(4, "charm") as CharacterConfig["charm"], trait: pick(TRAITS.filter((t) => !traitLocked(t.id))).id,
    };
    this.onChange(this.cfg);
    this.render();
  }

  private flash(msg: string) {
    this.toast.textContent = msg; this.toast.classList.add("show");
    clearTimeout((this.toast as unknown as { _t?: number })._t);
    (this.toast as unknown as { _t?: number })._t = window.setTimeout(() => this.toast.classList.remove("show"), 2200);
  }

  private chips(label: string, field: NumField, names: string[]) {
    const up = this.upgrades();
    const lockable = field === "helmet" || field === "outerwear" || field === "charm";
    return h("div", { class: "crow" },
      h("div", { class: "clabel" }, label),
      h("div", { class: "chips" }, ...names.map((n, i) => {
        const lk = lockable && cosmeticLocked(field as "helmet", i, up);
        return h("button", {
          class: `chip${this.cfg[field] === i ? " on" : ""}${lk ? " lk" : ""}`, type: "button", title: lk ? "Locked: buy Cosmetic Unlocks in the shop" : n,
          on: { click: () => { if (lk) { this.flash("Locked - Cosmetic Unlocks ($100) in the shop"); this.onNeedShop?.(); return; } this.set(field, i as never); } },
        }, n, lk ? h("span", { class: "lock" }, "LOCK") : null);
      })));
  }

  private swatches(label: string, values: string[], cur: string, set: (v: string) => void, names?: string[]) {
    return h("div", { class: "crow" },
      h("div", { class: "clabel" }, label),
      h("div", { class: "chips sw" }, ...values.map((v, i) => h("button", {
        class: `swatch${cur.toLowerCase() === v.toLowerCase() ? " on" : ""}`, type: "button", style: { background: v }, title: names?.[i] ?? v, "aria-label": names?.[i] ?? v,
        on: { click: () => set(v) },
      }))));
  }

  private render() {
    clear(this.el);
    const c = this.cfg;
    this.el.classList.toggle("locked", this.locked);
    this.el.append(
      h("div", { class: "chead" },
        h("div", { class: "ctitle" }, "Character"),
        h("div", { class: "cbtns" }, h("button", { class: "btn small", type: "button", on: { click: () => this.randomize() } }, "Randomize"))),
      ...(this.locked ? [h("div", { class: "cnote" }, this.lockMsg)] : []),
      this.chips("Build", "bodyBuild", BODY),
      this.chips("Head", "headStyle", HEAD),
      this.chips("Hair", "hairStyle", HAIR),
      this.swatches("Skin", SKIN_TONES, c.skinTone, (v) => this.set("skinTone", v)),
      this.chips("Helmet", "helmet", HELMET),
      this.swatches("Lamp", LAMP_TINTS, c.lampTint, (v) => this.set("lampTint", v as CharacterConfig["lampTint"]), LAMP),
      this.chips("Outerwear", "outerwear", OUTER),
      this.swatches("Coat", COAT_COLORS, c.coatColor, (v) => this.set("coatColor", v)),
      this.chips("Gloves", "gloveStyle", GLOVE),
      this.chips("Charm", "charm", CHARM),
      h("div", { class: "clabel traitlabel" }, "Starting Quirk"),
      h("div", { class: "traits" }, ...TRAITS.map((t) => {
        const lk = traitLocked(t.id);
        return h("button", {
          class: `trait${c.trait === t.id ? " on" : ""}${lk ? " lockedtrait" : ""}`, type: "button", style: lk ? { opacity: "0.5" } : undefined, "aria-disabled": lk ? "true" : undefined,
          on: { click: () => this.set("trait", t.id) },
        }, h("b", null, t.name), h("span", { class: "pro" }, "+ " + t.pro), h("span", { class: "con" }, "- " + t.con), lk ? h("span", { class: "con" }, "LOCKED: " + traitHint(t.id)) : null);
      })),
      this.toast,
    );
  }
}
