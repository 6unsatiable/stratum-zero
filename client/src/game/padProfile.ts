/**
 * Pure controller profile helpers: pad-type detection, button glyphs,
 * deadzone/response curve math, presets (Default / Southpaw / Legacy),
 * and button remapping with conflict detection.
 *
 * Kept DOM-free so Node/tsx unit tests can import directly.
 */

export type PadKind = "xbox" | "playstation" | "switch" | "generic";
export type PadPreset = "default" | "southpaw" | "legacy";

export type PadAction =
  | "primary"
  | "secondary"
  | "interact"
  | "lamp"
  | "crouch"
  | "sprint"
  | "reality"
  | "ping"
  | "inventory"
  | "chat"
  | "pause"
  | "scoreboard"
  | "hotbarPrev"
  | "hotbarNext";

export const PAD_BUTTONS = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  LT: 6,
  RT: 7,
  BACK: 8,
  START: 9,
  L3: 10,
  R3: 11,
  UP: 12,
  DOWN: 13,
  LEFT: 14,
  RIGHT: 15,
} as const;

export const DEFAULT_PAD_MAP: Readonly<Record<PadAction, number>> = Object.freeze({
  primary: PAD_BUTTONS.RT,
  secondary: PAD_BUTTONS.Y,
  interact: PAD_BUTTONS.A,
  lamp: PAD_BUTTONS.X,
  crouch: PAD_BUTTONS.R3,
  sprint: PAD_BUTTONS.L3,
  reality: PAD_BUTTONS.LT,
  ping: PAD_BUTTONS.UP,
  inventory: PAD_BUTTONS.DOWN,
  chat: PAD_BUTTONS.RIGHT,
  pause: PAD_BUTTONS.START,
  scoreboard: PAD_BUTTONS.BACK,
  hotbarPrev: PAD_BUTTONS.LB,
  hotbarNext: PAD_BUTTONS.RB,
});

export const PAD_ACTION_LABELS: Readonly<Record<PadAction, string>> = Object.freeze({
  primary: "Swing / Fire",
  secondary: "Use Item",
  interact: "Interact / Loot / Revive",
  lamp: "Toggle Lamp",
  crouch: "Crouch",
  sprint: "Sprint",
  reality: "Reality Check",
  ping: "Guide / Ping",
  inventory: "Inventory",
  chat: "Quick Chat",
  pause: "Pause",
  scoreboard: "Scoreboard",
  hotbarPrev: "Prev Slot",
  hotbarNext: "Next Slot",
});

export interface PadPresetConfig {
  id: PadPreset;
  name: string;
  desc: string;
  swapSticks: boolean;
  legacyMoveLook: boolean;
}

export const PAD_PRESETS: readonly PadPresetConfig[] = [
  { id: "default", name: "Default", desc: "Left stick move, right stick look", swapSticks: false, legacyMoveLook: false },
  { id: "southpaw", name: "Southpaw", desc: "Right stick move, left stick look", swapSticks: true, legacyMoveLook: false },
  { id: "legacy", name: "Legacy", desc: "Left stick move/turn, right stick strafe/pitch", swapSticks: false, legacyMoveLook: true },
];

export const PAD_GLYPHS: Readonly<Record<PadKind, Readonly<Record<number, string>>>> = Object.freeze({
  xbox: Object.freeze({
    0: "A", 1: "B", 2: "X", 3: "Y",
    4: "LB", 5: "RB", 6: "LT", 7: "RT",
    8: "View", 9: "Menu", 10: "L3", 11: "R3",
    12: "D↑", 13: "D↓", 14: "D←", 15: "D→",
  }),
  playstation: Object.freeze({
    0: "✕", 1: "○", 2: "□", 3: "△",
    4: "L1", 5: "R1", 6: "L2", 7: "R2",
    8: "Share", 9: "Options", 10: "L3", 11: "R3",
    12: "D↑", 13: "D↓", 14: "D←", 15: "D→",
  }),
  switch: Object.freeze({
    0: "B", 1: "A", 2: "Y", 3: "X",
    4: "L", 5: "R", 6: "ZL", 7: "ZR",
    8: "-", 9: "+", 10: "L3", 11: "R3",
    12: "D↑", 13: "D↓", 14: "D←", 15: "D→",
  }),
  generic: Object.freeze({
    0: "B0", 1: "B1", 2: "B2", 3: "B3",
    4: "LB", 5: "RB", 6: "LT", 7: "RT",
    8: "Sel", 9: "Start", 10: "L3", 11: "R3",
    12: "D↑", 13: "D↓", 14: "D←", 15: "D→",
  }),
});

/** Detect controller family from the Gamepad.id string. */
export function detectPadKind(id: string | null | undefined): PadKind {
  if (!id) return "generic";
  const s = id.toLowerCase();
  if (s.includes("dualsense") || s.includes("dualshock") || s.includes("playstation") || s.includes("sony") || s.includes("054c")) {
    return "playstation";
  }
  if (s.includes("nintendo") || s.includes("switch") || s.includes("joy-con") || s.includes("pro controller") || s.includes("057e")) {
    return "switch";
  }
  if (s.includes("xbox") || s.includes("xinput") || s.includes("microsoft") || s.includes("045e")) {
    return "xbox";
  }
  return "generic";
}

/** Human-readable glyph label for a standard button index. */
export function glyphFor(kind: PadKind, buttonIndex: number): string {
  return PAD_GLYPHS[kind][buttonIndex] ?? `B${buttonIndex}`;
}

/** Glyph label for a mapped gameplay action. */
export function glyphForAction(
  kind: PadKind,
  action: PadAction,
  map: Readonly<Record<PadAction, number>> = DEFAULT_PAD_MAP
): string {
  return glyphFor(kind, map[action] ?? DEFAULT_PAD_MAP[action]);
}

/** Apply radial/axis deadzone cleanly, rescaling [deadzone..1] to [0..1]. */
export function applyDeadzone(value: number, deadzone: number): number {
  const dz = Math.max(0, Math.min(0.49, Number.isFinite(deadzone) ? deadzone : 0.18));
  const a = Math.abs(value);
  if (a < dz || !Number.isFinite(value)) return 0;
  return Math.sign(value) * Math.min(1, (a - dz) / (1 - dz));
}

/** Squared response curve: fine precision near center, fast turns near rim. */
export function applyResponseCurve(value: number): number {
  return Math.sign(value) * value * value;
}

/**
 * Remap `action` to `buttonIndex`.
 * If another action already uses `buttonIndex`, swap their bindings cleanly
 * so no action is left unbound.
 */
export function remapPadButton(
  map: Readonly<Record<PadAction, number>>,
  action: PadAction,
  buttonIndex: number
): { map: Record<PadAction, number>; swappedWith: PadAction | null } {
  const next: Record<PadAction, number> = { ...map };
  const prevButton = next[action];
  let swappedWith: PadAction | null = null;
  if (buttonIndex !== prevButton) {
    for (const k of Object.keys(next) as PadAction[]) {
      if (k !== action && next[k] === buttonIndex) {
        next[k] = prevButton;
        swappedWith = k;
        break;
      }
    }
  }
  next[action] = buttonIndex;
  return { map: next, swappedWith };
}

/** Sanitize a persisted button map safely against corrupt or partial saves. */
export function sanitizePadMap(raw: unknown): Record<PadAction, number> {
  const out: Record<PadAction, number> = { ...DEFAULT_PAD_MAP };
  if (!raw || typeof raw !== "object") return out;
  const rec = raw as Record<string, unknown>;
  for (const k of Object.keys(DEFAULT_PAD_MAP) as PadAction[]) {
    const v = rec[k];
    if (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 16) {
      out[k] = v;
    }
  }
  return out;
}

/** Resolve movement/look axes according to the chosen layout preset. */
export function resolveSticks(
  lx: number,
  ly: number,
  rx: number,
  ry: number,
  preset: PadPreset
): { moveX: number; moveY: number; lookX: number; lookY: number } {
  if (preset === "southpaw") {
    return { moveX: rx, moveY: ry, lookX: lx, lookY: ly };
  }
  if (preset === "legacy") {
    return { moveX: rx, moveY: ly, lookX: lx, lookY: ry };
  }
  return { moveX: lx, moveY: ly, lookX: rx, lookY: ry };
}
