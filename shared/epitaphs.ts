// SOUL A3: Recap epitaphs across all causes & outcomes. Sympathetic, dry, never contemptuous.

export type EpitaphCause =
  | "foreman" | "gas" | "fall" | "collapse" | "hounds" | "lucidity"
  | "abandoned" | "squad_wipe" | "extract_solo" | "extract_squad" | "generic";

export interface EpitaphLine {
  id: string;
  cause: EpitaphCause;
  mode?: "solo" | "squad";
  text: string;
}

export const EPITAPHS: readonly EpitaphLine[] = [
  // foreman
  { id: "f01", cause: "foreman", text: "Garrick signs your card. He always signs it." },
  { id: "f02", cause: "foreman", text: "The foreman kept the lantern. You kept the shift." },
  { id: "f03", cause: "foreman", text: "Chain drag stopped. That was the last warning." },
  { id: "f04", cause: "foreman", text: "He walks like he still owns the drift." },
  { id: "f05", cause: "foreman", text: "Hard to outrun a man who knows every turn." },
  // gas
  { id: "g01", cause: "gas", text: "The canary had more sense and less company." },
  { id: "g02", cause: "gas", text: "Sweet smell, heavy lungs. Respect the yellow haze." },
  { id: "g03", cause: "gas", text: "Should have swapped the filter at the bend." },
  { id: "g04", cause: "gas", text: "Mine gas never shouts. It just settles." },
  { id: "g05", cause: "gas", text: "Next shift: keep the mask in the hotbar." },
  // fall
  { id: "fl1", cause: "fall", text: "The shaft went down faster than the rope." },
  { id: "fl2", cause: "fall", text: "Bad footing on wet slate. Happens to veterans." },
  { id: "fl3", cause: "fall", text: "Dark drop, short step. Check the edge first." },
  { id: "fl4", cause: "fall", text: "Timber gave before the boots did." },
  // collapse
  { id: "cl1", cause: "collapse", text: "Nine minutes was a polite estimate." },
  { id: "cl2", cause: "collapse", text: "The mountain closed its ledger on time." },
  { id: "cl3", cause: "collapse", text: "Every prop cracked in order. Should have left earlier." },
  { id: "cl4", cause: "collapse", text: "You beat the clock almost to the door." },
  { id: "cl5", cause: "collapse", text: "The ceiling never asks twice." },
  // hounds
  { id: "h01", cause: "hounds", text: "Wire claws in the dust. Too quick in the dark." },
  { id: "h02", cause: "hounds", text: "They hunt the echo, not the lamp." },
  { id: "h03", cause: "hounds", text: "Never turn your back on a skittering wire." },
  { id: "h04", cause: "hounds", text: "Fast pack. Good effort holding the choke." },
  { id: "h05", cause: "hounds", text: "Next time: save the blast for the hallway." },
  // lucidity
  { id: "l01", cause: "lucidity", text: "Dispatch: loss of orientation. The mine took your map, not your name." },
  { id: "l02", cause: "lucidity", text: "Too many hours without daylight. Even iron tires." },
  { id: "l03", cause: "lucidity", text: "You checked every shadow twice. That takes nerve." },
  { id: "l04", cause: "lucidity", text: "When the dark runs long, a calm breath beats speed." },
  { id: "l05", cause: "lucidity", text: "Rest at surface. The shaft keeps nothing you remember." },
  // abandoned
  { id: "a01", cause: "abandoned", text: "Marl would have said: you went back, so he did too." },
  { id: "a02", cause: "abandoned", text: "You pulled the cord early. Smart miners come home." },
  { id: "a03", cause: "abandoned", text: "Leaving intact still counts as good arithmetic." },
  { id: "a04", cause: "abandoned", text: "Live to count another floor." },
  // squad_wipe
  { id: "sw1", cause: "squad_wipe", mode: "squad", text: "Four of you went in. The mine counts four." },
  { id: "sw2", cause: "squad_wipe", mode: "squad", text: "Nobody left behind. Just not up top this time." },
  { id: "sw3", cause: "squad_wipe", mode: "squad", text: "The crew stayed together till the lamps went out." },
  { id: "sw4", cause: "squad_wipe", mode: "squad", text: "Banked ore came home. So did your notes." },
  { id: "sw5", cause: "squad_wipe", mode: "squad", text: "Hard shift. Everyone covered their corner." },
  // extract_solo
  { id: "es1", cause: "extract_solo", mode: "solo", text: "One lamp up, one lamp down. You did the arithmetic." },
  { id: "es2", cause: "extract_solo", mode: "solo", text: "Quiet cage. Heavy pack. Clean daylight." },
  { id: "es3", cause: "extract_solo", mode: "solo", text: "You counted the exits and beat every one." },
  { id: "es4", cause: "extract_solo", mode: "solo", text: "Surface air tastes like tin and rain. Home." },
  { id: "es5", cause: "extract_solo", mode: "solo", text: "All by yourself, and still steady." },
  // extract_squad
  { id: "eq1", cause: "extract_squad", mode: "squad", text: "Lift full. Every name accounted for." },
  { id: "eq2", cause: "extract_squad", mode: "squad", text: "Same count going up as going down. Good shift." },
  { id: "eq3", cause: "extract_squad", mode: "squad", text: "Boots clattered on the surface grate. Nobody missing." },
  { id: "eq4", cause: "extract_squad", mode: "squad", text: "You believed each other. That brought you home." },
  { id: "eq5", cause: "extract_squad", mode: "squad", text: "Split the ore, keep the stories." },
  // generic
  { id: "ge1", cause: "generic", text: "The mine keeps the stone. You keep the lesson." },
  { id: "ge2", cause: "generic", text: "Sharp eyes, hard shaft. Rest up." },
  { id: "ge3", cause: "generic", text: "Log the depth. Check the oil. Try again." },
  { id: "ge4", cause: "generic", text: "Every floor teaches one honest habit." },
  { id: "ge5", cause: "generic", text: "Good shift until it wasn't. Surface is waiting." },
];

/** Seeded picker that avoids repeating `lastId` for the same cause. Pure. */
export function pickEpitaph(
  cause: EpitaphCause,
  seed: number,
  mode?: "solo" | "squad",
  lastId?: string,
): EpitaphLine {
  let pool = EPITAPHS.filter((e) => e.cause === cause && (!mode || !e.mode || e.mode === mode));
  if (!pool.length) pool = EPITAPHS.filter((e) => e.cause === cause);
  if (!pool.length) pool = EPITAPHS.filter((e) => e.cause === "generic");
  const filtered = lastId && pool.length > 1 ? pool.filter((e) => e.id !== lastId) : pool;
  const idx = (Math.abs(Math.floor(seed)) >>> 0) % filtered.length;
  return filtered[idx]!;
}
