/**
 * C3: Mid-run Event Rooms (Sealed Vault, Collapsed Cart, Radio Room).
 * Deterministic from (runSeed, floor) using shared/rng.ts (never Math.random).
 * Pure data + resolution rules; server controls loot & hazard execution.
 */
import { mulberry32 } from "./rng";

export type EventRoomKind = "sealed_vault" | "collapsed_cart" | "radio_room";

export interface EventRoomChoice {
  id: string;
  label: string;
  rewardCash: number;
  noiseM: number;
  collapseDeltaS: number;
  lucidityDelta: number;
  line: string;
}

export interface EventRoomDef {
  kind: EventRoomKind;
  title: string;
  minFloor: number;
  prompt: string;
  choices: readonly [EventRoomChoice, EventRoomChoice];
}

export const EVENT_ROOMS: readonly EventRoomDef[] = [
  {
    kind: "sealed_vault",
    title: "Sealed Vault",
    minFloor: 2,
    prompt: "Brass bolts still bright on a locked company door.",
    choices: [
      {
        id: "pry_vault",
        label: "Pry the lock",
        rewardCash: 95,
        noiseM: 22,
        collapseDeltaS: 0,
        lucidityDelta: 0,
        line: "Loud hinge. Good steel inside.",
      },
      {
        id: "leave_vault",
        label: "Log and move on",
        rewardCash: 20,
        noiseM: 0,
        collapseDeltaS: 0,
        lucidityDelta: 6,
        line: "Marked for the next shift. Steady hands.",
      },
    ],
  },
  {
    kind: "collapsed_cart",
    title: "Collapsed Cart",
    minFloor: 1,
    prompt: "An ore cart tipped across the rail, lantern still warm.",
    choices: [
      {
        id: "dig_cart",
        label: "Clear the rubble",
        rewardCash: 65,
        noiseM: 16,
        collapseDeltaS: -10,
        lucidityDelta: 0,
        line: "Pulled clean ore from under the timber.",
      },
      {
        id: "brace_cart",
        label: "Brace the beam",
        rewardCash: 15,
        noiseM: 8,
        collapseDeltaS: 20,
        lucidityDelta: 4,
        line: "Bought the shaft a few quiet seconds.",
      },
    ],
  },
  {
    kind: "radio_room",
    title: "Radio Room",
    minFloor: 3,
    prompt: "An old dispatch desk ticks with a steady green needle.",
    choices: [
      {
        id: "call_surface",
        label: "Send check-in",
        rewardCash: 35,
        noiseM: 10,
        collapseDeltaS: 15,
        lucidityDelta: 12,
        line: "Dispatch confirms your lamps. Good to hear a voice.",
      },
      {
        id: "strip_copper",
        label: "Strip the coils",
        rewardCash: 80,
        noiseM: 14,
        collapseDeltaS: 0,
        lucidityDelta: -4,
        line: "Heavy copper coil. Quiet desk now.",
      },
    ],
  },
];

export const EVENT_ROOM_BY_KIND: ReadonlyMap<EventRoomKind, EventRoomDef> = new Map(
  EVENT_ROOMS.map((r) => [r.kind, r])
);

/** Deterministically pick at most one Event Room for a floor (never uses Math.random). */
export function pickEventRoomForFloor(runSeed: number, floor: number): EventRoomDef | null {
  const f = Math.max(1, Math.round(floor));
  const pool = EVENT_ROOMS.filter((r) => f >= r.minFloor);
  if (pool.length === 0) return null;
  const rng = mulberry32((runSeed ^ Math.imul(f, 0x27d4eb2d)) >>> 0);
  if (rng() > 0.65) return null; // ~65% of floors feature an event room
  return pool[Math.floor(rng() * pool.length)] ?? null;
}

/** Resolve one choice on an Event Room. Returns null if invalid. */
export function resolveEventRoomChoice(kind: EventRoomKind, choiceId: string): EventRoomChoice | null {
  const room = EVENT_ROOM_BY_KIND.get(kind);
  if (!room) return null;
  return room.choices.find((c) => c.id === choiceId) ?? null;
}
