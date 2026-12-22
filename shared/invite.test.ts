import test from "node:test";
import assert from "node:assert/strict";
import { cleanShareName, dailyInviteCopy, dailyLinkQuery, parseDailyLink } from "./invite";

test("daily link round-trips day, floor and name only", () => {
  const q = dailyLinkQuery({ day: "2026-12-22", floor: 6, by: "Noah" });
  assert.equal(q, "daily=2026-12-22&floor=6&by=Noah");
  assert.deepEqual(parseDailyLink(`?${q}`), { day: "2026-12-22", floor: 6, by: "Noah" });
});

test("placeholder names are left out, hostile input is cleaned", () => {
  assert.equal(dailyLinkQuery({ day: "2026-12-22", by: "Guest" }), "daily=2026-12-22");
  assert.equal(cleanShareName("<img src=x>"), "img srcx");
  assert.deepEqual(parseDailyLink("?daily=junk&floor=1e9"), { day: "", floor: undefined, by: undefined });
  assert.equal(parseDailyLink("?join=ABCDE"), null);
});

test("an old link says so and points at today", () => {
  assert.match(dailyInviteCopy({ day: "2026-12-21", floor: 6, by: "Sam" }, "2026-12-22").title, /earlier day/);
  assert.match(dailyInviteCopy({ day: "2026-12-22", floor: 6 }, "2026-12-22").title, /^A friend reached floor 6 in today's mine/);
});
