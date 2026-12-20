// SOUL A4: 60 loading / lift tips tagged solo | party | any, weighted away from seen hints.

export type TipMode = "solo" | "party" | "any";

export interface TipLine {
  id: string;
  mode: TipMode;
  teaches?: string;
  text: string;
}

export const TIPS: readonly TipLine[] = [
  { id: "t01", mode: "any", text: "Put your back to a wall to hear more of the room." },
  { id: "t02", mode: "any", text: "Your lamp is a decision. Bright finds ore; dim saves nerve." },
  { id: "t03", mode: "party", text: "Two lamps beat a Grinner." },
  { id: "t04", mode: "any", text: "Asking for a Reality Check costs nothing." },
  { id: "t05", mode: "party", text: "Count heads when the lift opens, and again when it closes." },
  { id: "t06", mode: "party", text: "Your friend sees what you cannot. Believe them first, argue second." },
  { id: "t07", mode: "any", text: "Bank early at even floors. Unbanked loot stays if you wipe." },
  { id: "t08", mode: "any", text: "Dry sounds with no room echo deserve a Reality Check." },
  { id: "t09", mode: "any", text: "The Pocket Watch freezes real glints. Fakes keep jittering." },
  { id: "t10", mode: "any", text: "Road flares restore lucidity while they burn. Stand close." },
  { id: "t11", mode: "any", text: "Crouching cuts footsteps and buys time near hounds." },
  { id: "t12", mode: "any", text: "A pickaxe breaks rotten timber faster than it breaks rock." },
  { id: "t13", mode: "any", text: "Ore veins glint softly through the dust. Scan the corners." },
  { id: "t14", mode: "any", text: "Chalk Wards stop private illusions from forming inside the ring." },
  { id: "t15", mode: "any", text: "Heavy gunshots steady nothing and invite every ear on the floor." },
  { id: "t16", mode: "any", text: "Noise-Makers drag hunting ears down empty side shafts." },
  { id: "t17", mode: "any", text: "Smoke Flares break line of sight when a hallway pinches." },
  { id: "t18", mode: "any", text: "Keep a Gas Mask in the hotbar on Seepage levels." },
  { id: "t19", mode: "any", text: "Breaker fuses sit near rooms off the main haulage loop." },
  { id: "t20", mode: "any", text: "Sledgehammers stagger hulking threats and smash cracked walls." },
  { id: "t21", mode: "any", text: "Blast Charges clear rubble fast — stand clear before firing." },
  { id: "t22", mode: "any", text: "When the lamps dip for six seconds, the mine is settling." },
  { id: "t23", mode: "party", text: "Press E beside a squadmate to clasp hands and steady nerve." },
  { id: "t24", mode: "party", text: "A downed miner outranks the trader stall. Stabilise first." },
  { id: "t25", mode: "party", text: "Share what you hold. Teammates see the tool in your hand." },
  { id: "t26", mode: "party", text: "Ping ore, exits, and threats before you split corridors." },
  { id: "t27", mode: "party", text: "Two presses confirm PUSH or EXTRACT so nobody gets stranded." },
  { id: "t28", mode: "solo", text: "Solo shafts reward patience. Listen at every T-junction." },
  { id: "t29", mode: "solo", text: "One careful loop beats a sprint in the dark." },
  { id: "t30", mode: "solo", text: "Keep a spare flare ready before flipping the breaker." },
  { id: "t31", mode: "any", text: "Rx Pills muffle the shaft for a breath. Save them for lows." },
  { id: "t32", mode: "any", text: "Hold T to flash the path-following guide arrow." },
  { id: "t33", mode: "any", text: "Press I to open your pack and stack matching ores." },
  { id: "t34", mode: "any", text: "Even floors hold the Freight Elevator. Odd floors descend." },
  { id: "t35", mode: "any", text: "The Foreman telegraphs with dust, lamp buzz, and low tremor." },
  { id: "t36", mode: "any", text: "Three seconds of sudden silence often means he is close." },
  { id: "t37", mode: "any", text: "Check the compass seam when corridors start looking alike." },
  { id: "t38", mode: "any", text: "Blackouts are survivable. Stop, listen, and count your exits." },
  { id: "t39", mode: "any", text: "Wren's neat chalk notes stay on walls where you looked." },
  { id: "t40", mode: "any", text: "Real creatures cast contact shadows under their feet." },
  { id: "t41", mode: "any", text: "If a floor feels longer than nine minutes, watch the bar." },
  { id: "t42", mode: "any", text: "Under 30% battery, the headlamp cone tightens hard." },
  { id: "t43", mode: "any", text: "Swap Spare Batteries early to overcharge beam reach." },
  { id: "t44", mode: "any", text: "Higher Dread tiers multiply payout alongside risk." },
  { id: "t45", mode: "any", text: "Contracts are optional hazard terms you can toggle in Run Setup." },
  { id: "t46", mode: "any", text: "Gold glints mean relic-tier haul. Check your remaining bag slots." },
  { id: "t47", mode: "any", text: "Bench upgrades trade raw ore for stronger tools mid-run." },
  { id: "t48", mode: "any", text: "The Lamplighter sells supplies — but never takes cursed idols." },
  { id: "t49", mode: "any", text: "Read wall notes at spawn. They warn about the floor ahead." },
  { id: "t50", mode: "any", text: "A clean reality check turns doubt into solid ground." },
  { id: "t51", mode: "any", text: "Five things you can see. Start with your own boots." },
  { id: "t52", mode: "any", text: "Deep floors below 7 shift both palette and acoustics." },
  { id: "t53", mode: "any", text: "Your Camp Wings grow as you extract and chart deeper shafts." },
  { id: "t54", mode: "any", text: "Scares Soft and Off settings protect comfort without hiding gameplay." },
  { id: "t55", mode: "any", text: "Reduced Motion skips camera punch and near-miss slow." },
  { id: "t56", mode: "any", text: "High-contrast HUD outlines sharpen prompts in dark biomes." },
  { id: "t57", mode: "party", text: "Pausing holds the entire mine still for your squad." },
  { id: "t58", mode: "party", text: "Carry one Med Kit for the crew, not just yourself." },
  { id: "t59", mode: "solo", text: "Clearing a fake still earns you focus and time." },
  { id: "t60", mode: "any", text: "Checking beats guessing every single shift." },
];

/** Pick one tip matching mode, preferring ones not in `seenIds`. Pure. */
export function pickTip(mode: "solo" | "party", seed: number, seenIds: readonly string[] = []): TipLine {
  const pool = TIPS.filter((t) => t.mode === "any" || t.mode === mode);
  const fresh = pool.filter((t) => !seenIds.includes(t.id));
  const src = fresh.length ? fresh : pool;
  return src[(Math.abs(Math.floor(seed)) >>> 0) % src.length]!;
}
