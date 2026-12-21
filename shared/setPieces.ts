import { rngPick, type Rng } from "./rng";

/** Damage classes a set piece can be solved with. "shock" is set-piece only (not a weapon affinity class). */
export type SetPieceClass = "blunt" | "pierce" | "fire" | "blast" | "shock";

/** How long the method takes to land: fast = one clean window, normal = a held beat, slow = a full commitment. */
export type KillTimeClass = "fast" | "normal" | "slow";

export interface KillMethod {
  name: string;
  timeClass: KillTimeClass;
}

export interface SetPiece {
  id: string;
  floor: number;
  name: string;
  tagline: string;
  /** One distinct named method per damage class. */
  killMethods: Record<SetPieceClass, KillMethod>;
}

export const SET_PIECE_CLASSES: readonly SetPieceClass[] = ["blunt", "pierce", "fire", "blast", "shock"];

export const SET_PIECES: readonly SetPiece[] = [
  {
    id: "collapse_hall",
    floor: 5,
    name: "The Collapse Hall",
    tagline: "The roof is already coming down. Use it.",
    killMethods: {
      blunt: { name: "Support Beam Slam", timeClass: "slow" },
      pierce: { name: "Rebar Through the Ribs", timeClass: "fast" },
      fire: { name: "Flare in the Dust", timeClass: "normal" },
      blast: { name: "Keystone Charge", timeClass: "slow" },
      shock: { name: "Live Conduit", timeClass: "fast" },
    },
  },
  {
    id: "deep_foreman",
    floor: 10,
    name: "The Deep Foreman",
    tagline: "He built this shaft. He knows every way it can kill you.",
    killMethods: {
      blunt: { name: "Piston Hammer", timeClass: "slow" },
      pierce: { name: "Rivet Lance", timeClass: "fast" },
      fire: { name: "Furnace Draft", timeClass: "normal" },
      blast: { name: "Boiler Burst", timeClass: "slow" },
      shock: { name: "Third Rail Kiss", timeClass: "fast" },
    },
  },
];

/** The set piece for a floor, or null when the floor has none. */
export function setPieceForFloor(floor: number): SetPiece | null {
  for (const piece of SET_PIECES) {
    if (piece.floor === floor) return piece;
  }
  return null;
}

/** The named method for one damage class on a piece. */
export function killMethodFor(piece: SetPiece, cls: SetPieceClass): KillMethod {
  return piece.killMethods[cls];
}

/** Deterministic rng-driven pick of one of a piece's kill methods (never Math.random). */
export function pickKillMethod(piece: SetPiece, rng: Rng): KillMethod {
  const cls = rngPick(rng, SET_PIECE_CLASSES);
  return piece.killMethods[cls];
}
