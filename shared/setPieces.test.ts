import {
  SET_PIECES,
  SET_PIECE_CLASSES,
  setPieceForFloor,
  killMethodFor,
  pickKillMethod,
} from "./setPieces";
import { mulberry32 } from "./rng";

function fail(msg: string): never {
  throw new Error(`setPieces.test: ${msg}`);
}

function eq(actual: unknown, expected: unknown, msg: string): void {
  if (actual !== expected) fail(`${msg} (expected ${String(expected)}, got ${String(actual)})`);
}

const TIME_CLASSES: readonly string[] = ["fast", "normal", "slow"];

// 1. exactly the two set pieces, on floors 5 and 10
eq(SET_PIECES.length, 2, "set piece count");
const hall = setPieceForFloor(5);
const foreman = setPieceForFloor(10);
if (!hall) fail("floor 5 has no set piece");
if (!foreman) fail("floor 10 has no set piece");
eq(hall.floor, 5, "floor 5 field");
eq(foreman.floor, 10, "floor 10 field");
eq(hall.name, "The Collapse Hall", "floor 5 name");
eq(foreman.name, "The Deep Foreman", "floor 10 name");

// 2. every class has an entry on both pieces, with a real name and a valid time class
for (const piece of [hall, foreman]) {
  for (const cls of SET_PIECE_CLASSES) {
    const m = piece.killMethods[cls];
    if (!m) fail(`${piece.id} missing kill method for ${cls}`);
    if (typeof m.name !== "string" || m.name.trim().length === 0) fail(`${piece.id}.${cls} has no name`);
    if (!TIME_CLASSES.includes(m.timeClass)) fail(`${piece.id}.${cls} bad timeClass ${String(m.timeClass)}`);
    eq(killMethodFor(piece, cls).name, m.name, `${piece.id}.${cls} killMethodFor`);
  }
  // the named methods are distinct within a piece
  const names = SET_PIECE_CLASSES.map((c) => piece.killMethods[c].name);
  if (new Set(names).size !== names.length) fail(`${piece.id} has duplicate kill method names`);
}

// 3. no other floor has a set piece
for (const f of [-1, 0, 1, 4, 6, 9, 11, 12, 13, 99]) {
  eq(setPieceForFloor(f), null, `floor ${f} set piece`);
}

// 4. the rng-driven pick is deterministic and always returns a real method
const a = pickKillMethod(hall, mulberry32(1234));
const b = pickKillMethod(hall, mulberry32(1234));
eq(a.name, b.name, "pickKillMethod deterministic");
if (!SET_PIECE_CLASSES.some((c) => hall.killMethods[c].name === a.name)) {
  fail("pickKillMethod returned an unknown method");
}

console.log("setPieces: ok");
