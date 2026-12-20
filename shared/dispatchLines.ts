// SOUL A7: Honest Dispatch radio lines (corporate dry gallows humour, deep floors reserved for B5).

export type DispatchEvent =
  | "hub" | "floor_start" | "collapse_50" | "collapse_25" | "foreman_roar"
  | "blackout" | "lift_open" | "extract" | "wipe";

export interface DispatchLine {
  id: string;
  ev: DispatchEvent;
  floorMin?: number;
  floorMax?: number;
  text: string;
}

export const DISPATCH_LINES: readonly DispatchLine[] = [
  { id: "d01", ev: "hub", text: "Dispatch to crew. Lamp oil is a privilege. Return with it." },
  { id: "d02", ev: "hub", text: "Morning shift. Hard hats on, tallies straight, watch the seam." },
  { id: "d03", ev: "hub", text: "Surface coffee is burnt. Consider that motivation to extract." },
  { id: "d04", ev: "floor_start", floorMin: 1, floorMax: 2, text: "Timber Shafts. Check your props before you lean on them." },
  { id: "d05", ev: "floor_start", floorMin: 3, floorMax: 4, text: "Floor 4. Seepage active. Try not to be seepage." },
  { id: "d06", ev: "floor_start", floorMin: 5, floorMax: 6, text: "Sub-Basalt Bore. Stone holds heat and echoes too long." },
  { id: "d07", ev: "floor_start", floorMin: 7, text: "Deep sector. Signal thinning. Keep your own count." },
  { id: "d08", ev: "collapse_50", text: "Structural advisory: the mine is, ah, reconsidering." },
  { id: "d09", ev: "collapse_50", text: "Halfway mark on integrity. Consider banking what weighs." },
  { id: "d10", ev: "collapse_25", text: "Props singing. Head for the lift, not the ore." },
  { id: "d11", ev: "foreman_roar", text: "Garrick has left the building. Please do not follow." },
  { id: "d12", ev: "foreman_roar", text: "Unscheduled inspection detected. Exit recommended." },
  { id: "d13", ev: "blackout", text: "Breaker tripped. Stand still, count lamps, listen first." },
  { id: "d14", ev: "lift_open", text: "Cage open. Bank what matters. Decide fast." },
  { id: "d15", ev: "extract", text: "Lift loaded. Count them." },
  { id: "d16", ev: "extract", text: "Gate latched. Bringing you back to daylight." },
  { id: "d17", ev: "wipe", text: "Surface logging banked haul only. Shift closed with respect." },
];
