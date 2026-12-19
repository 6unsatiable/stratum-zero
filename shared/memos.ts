import type { MemoLine } from "./soulEvents";
// Content table owned by Gemini (docs/SOUL_PLAN.md ownership map). Shape is the contract in shared/soulEvents.ts; docs/SOUL_HOOKS.md says how to add a line.
// Tone bible: docs/SOUL_PLAN.md lines 19-65 (lint: shared/soulCopy.test.ts). Stub: three sample lines only, Gemini fills the rest.

/** Wall text (S09): posters, memos, graffiti and private apophenia notes. <= 30 words each. `theme` limits a line to floor themes. */
// prettier-ignore
export const MEMOS: readonly MemoLine[] = [
  { id: "memo_poster_lamps", text: "SAFETY NOTICE. Your lamp is not a luxury. Report dim lamps to the lamp room before the lamp room reports you.", kind: "poster" },
  { id: "memo_memo_roster", text: "Shift roster amended. Four went down on the morning cage. Please do not ask how many we expect on the evening one.", kind: "memo", floorMin: 3 },
  { id: "memo_graffiti_doors", text: "Doors do not move. Check anyway. Signed, someone who checked.", kind: "graffiti" },
];
