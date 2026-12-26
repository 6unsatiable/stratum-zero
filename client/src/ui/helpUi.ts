import { h, clear } from "./dom";
import { keyLabel, prefs } from "../game/prefs";
import { detectPadKind, glyphForAction } from "../game/padProfile";
import { isMobileDevice } from "../engine/device";

const STYLE_ID = "p9-help-css";
function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement("style"); st.id = STYLE_ID;
  st.textContent = ".help .set-tabs .tab{min-height:44px}.help .rules p{margin:.55em 0}.help .rules .chalk{display:inline-block;border-bottom:2px solid #d8cfb4;padding:0 .15em}";
  document.head.append(st);
}

/** Controls reference (desktop, touch, gamepad) and a one-page rules primer. Desktop keys reflect the player's own bindings. */
type Tab = "desktop" | "touch" | "pad" | "rules";

export function helpPanel(start?: Tab): HTMLElement {
  ensureStyle();
  let cur: Tab = start ?? (isMobileDevice ? "touch" : "desktop");
  const tabs = h("div", { class: "set-tabs", role: "tablist" });
  const body = h("div", { class: "help-body", role: "tabpanel" });
  const k = (a: Parameters<typeof keyLabel>[0]) => keyLabel(a);
  const b = prefs.data.bindings;

  const table = (rows: Array<[string, string]>) =>
    h("table", { class: "ctl" }, h("tbody", null, ...rows.map((r) => h("tr", null, h("td", null, r[0]), h("td", { class: "kbd" }, ...r[1].split(" | ").map((x) => h("span", { class: "keycap tiny" }, x)))))));

  const desktop = () => h("div", null,
    table([
      ["Move", `${k(b.forward)} | ${k(b.left)} | ${k(b.back)} | ${k(b.right)}`], ["Look", "Mouse (click to capture)"], ["Sprint", k(b.sprint)], ["Crouch (stealth)", `${k(b.crouch)} | L-Ctrl`],
      ["Headlamp", k(b.lamp)], ["Headlamp Low / Bright", k(b.lampLow)], ["Primary: swing or fire", "Left mouse"], ["Reality Check (hold)", "Right mouse"], ["Interact, loot, revive", k(b.interact)], ["Mark wall (chalk)", "K"], ["Ask the radio (solo)", k(b.radio)],
      ["Use item (flare, pills, kit)", k(b.use)], [`Drop held item (${k("ShiftLeft")}+${k(b.drop)}: newest pack item)`, k(b.drop)], ["Hotbar", `${k(b.slot1)} | ${k(b.slot2)} | ${k(b.slot3)} | ${k(b.slot4)} | Scroll`],
      ["Ping a location", k(b.ping)], ["Quick-chat wheel (hold)", k(b.chat)], ["Squad scoreboard (hold)", k(b.scoreboard)],
      ["Inventory (pack screen; the game keeps running)", "I"], ["Inventory: drop selected (Shift = whole stack)", k(b.drop)], ["Guide arrow to the objective (hold)", "T"], ["Close any panel", "E | I | Esc | X"],
      ["Elevator: Bank, Push, Extract", "B | N | X"], ["Spectate (dead): Flicker / Knock", "1 | 2"], ["Pause (freezes the whole squad)", "Esc | P"], ["Mute", "M"],
    ]),
    h("div", { class: "hint" }, "Rebind keys in Settings > Controls."));

  const touch = () => {
    const box = (cls: string, t: string) => h("div", { class: `tp ${cls}` }, t);
    return h("div", null,
      h("div", { class: "phone" },
        box("p-stick", "Move\n(push to the rim to sprint)"), box("p-look", "Drag anywhere on this side\nto look"), box("p-prim", "Hit / fire"), box("p-eye", "Reality\nCheck"),
        box("p-int", "Interact"), box("p-lamp", "Lamp"), box("p-crouch", "Crouch"), box("p-hot", "Hotbar: tap to select, tap again to use"), box("p-pause", "II")),
      table([["Hit or fire", "Big button"], ["Reality Check", "Eye button (hold)"], ["Interact, loot, revive", "Hand button (appears when needed)"], ["Ask the radio (solo)", "RADIO button, above the Eye"], ["Use selected item", "Tap the selected slot again"], ["Drop item", "Drop button by the hotbar, or long-press a slot (hold to drop the whole stack)"],
        ["Inventory", "BAG button, or tap the PACK readout (X closes)"], ["Ping or quick-chat", "Speech button near the top"], ["Squad scoreboard", "Tap the roster"], ["Pause", "II button"]]),
      h("div", { class: "hint" }, "Left-handed layout and button size are in Settings > Controls."));
  };

  const pad = () => {
    const list = navigator.getGamepads?.();
    let activeId: string | null = null;
    if (list) for (const g of list) { if (g && g.connected) { activeId = g.id; break; } }
    const kind = detectPadKind(activeId);
    const gm = prefs.data.gamepadMap;
    const g = (a: Parameters<typeof glyphForAction>[1]) => glyphForAction(kind, a, gm);
    return h("div", null,
      table([
        ["Move (sprint at the rim)", "L stick"], ["Look", "R stick"],
        ["Sprint / Crouch", `${g("sprint")} | ${g("crouch")}`],
        ["Hit or fire", g("primary")], ["Reality Check (hold)", g("reality")],
        ["Interact, loot, revive", g("interact")], ["Use item", g("secondary")],
        ["Headlamp", g("lamp")], ["Hotbar previous or next", `${g("hotbarPrev")} | ${g("hotbarNext")}`],
        ["Ping / Guide arrow", g("ping")], ["Inventory", g("inventory")],
        ["Quick-chat wheel (hold + R stick)", g("chat")], ["Scoreboard (hold)", g("scoreboard")],
        ["Pause", g("pause")], ["Freight Elevator (in lift)", `${g("interact")} focus | B exit`], ["Menus", "D-pad + A / B | LB/RB tabs | LT/RT scroll"],
      ]),
      h("div", { class: "hint" }, `Layout: ${prefs.data.gamepadPreset} (${kind}). Tune sensitivity, dead zone, and presets in Settings > Controls.`));
  };

  const rules = () => h("div", { class: "rules" },
    h("p", null, h("b", null, "Lucidity. "), "A second health bar for your mind. Darkness, staring at things that should not be there, and loud guns drain it. Flare light and the Freight Elevator restore it. Rx Pills are the emergency button."),
    h("p", null, h("b", null, "Reality Check. "), "Aim at something suspicious and hold the Eye. If a teammate with a clear mind (Lucidity 50+) checks the same spot within a few seconds, the hallucination shatters. A shaken teammate can make it spread."),
    h("p", null, h("b", null, "The radio. "), "On your own you carry one. Point at something and ask whether it is there. It costs lamp, makes noise and needs time between calls. The voice you can trust clicks before it talks."),
    h("p", null, h("b", null, "Loot and the lift. "), "Fill your pack and reach a Freight Elevator on even floors. Bank sends loot up safely, Push descends for a better multiplier, Extract ends the run and pays out. If the squad wipes, banked loot comes home and only a quarter of what you carried is salvaged."),
    h("p", null, h("b", null, "Down and revived. "), "A downed miner has 45 seconds. A teammate with a Med Kit can stabilise them. Dead miners drop their unbanked pack as a crate; carry it to the next lift. While dead and spectating, you can Flicker a teammate's lamp or Knock nearby (20 s cooldown) to warn them."),
    h("p", null, h("b", null, "Clasp hands. "), "Stand beside a squadmate and press Interact to clasp hands, steady both of your nerves, and resolve rooms that look different between you."),
    h("p", null, h("b", null, "Solo Last Stand. "), "Alone, a lethal hit triggers a once-per-floor Last Stand at a real cost: half your unbanked loot spills into a recoverable crate (75% on a second stand), a loud 25 m noise pulse alerts nearby hostiles, your lamp drops to 25%, and you carry a stacking Scar (-15% max HP for the run). After two Scars, a third stand is impossible."),
    h("p", null, h("b", null, "The Foreman. "), "When the structure gives out, he comes. He cannot be killed. Run for the lift."),
    h("p", null, h("b", null, "Dropping things. "), `Press ${keyLabel(prefs.data.bindings.drop)} to drop the item in your hand (${keyLabel("ShiftLeft")}+${keyLabel(prefs.data.bindings.drop)} drops the newest pack item). Dropped items stay on the floor for the squad, and carried loot you drop is not banked.`),
    h("p", null, h("b", null, "Things that learn. "), "Deeper floors bring warped monsters: a ", h("span", { class: "chalk" }, "chalk underline"), " under a target's health bar marks an elite or apex. Each new variant you meet is written into the journal with a tip on how to beat it."),
    h("p", null, h("b", null, "Dens and the Occupant. "), "Faint scratching from a locker, vent or doorway means something is waiting inside. It never hurts you and it guards a reward. Settings > Access > Scares: Full, Soft (gentler), or Off (dens are plain caches)."),
    h("p", null, h("b", null, "Talk. "), "The server shows each miner a slightly different mine. Ping, use the quick-chat wheel, and ask: do you see that?"));

  const defs: Array<[Tab, string, () => HTMLElement]> = [["desktop", "Keyboard", desktop], ["touch", "Touch", touch], ["pad", "Gamepad", pad], ["rules", "Rules", rules]];
  function render() {
    const active = typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    const hadTabFocus = !!(active && tabs.contains(active));
    clear(tabs); clear(body);
    for (const [id, label] of defs) tabs.append(h("button", { class: `tab${cur === id ? " on" : ""}`, id: `help-tab-${id}`, type: "button", role: "tab", "aria-selected": cur === id ? "true" : "false", ...(cur === id ? { "data-autofocus": "1" } : {}), on: { click: () => { cur = id; render(); } } }, label));
    body.append(defs.find((d) => d[0] === cur)![2]());
    if (hadTabFocus) (tabs.querySelector(`#help-tab-${cur}`) as HTMLButtonElement | null)?.focus({ preventScroll: true });
  }
  render();
  return h("div", { class: "help sx" }, tabs, body);
}
