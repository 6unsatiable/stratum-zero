import { BOTTOM_CALLS, LAMP_TAGS, STORY_OPENING, endingLines, tagForFloor } from "./story";
import { CAMPAIGN_FLOORS } from "./constants";

const check = (c: unknown, m: string) => { if (!c) throw new Error("story.test: " + m); };

check(LAMP_TAGS.length === CAMPAIGN_FLOORS && LAMP_TAGS.every((t, i) => t.floor === i + 1), "one tag per campaign floor");
check(new Set(LAMP_TAGS.map((t) => t.name)).size === LAMP_TAGS.length, "no miner twice");
check(tagForFloor(13) === undefined, "nothing below the bottom");
check(endingLines(3).title !== endingLines(12).title && endingLines(11).lines.join(" ").includes("1 hook is"), "partial and full endings differ");
const all = [STORY_OPENING, ...BOTTOM_CALLS, ...LAMP_TAGS.map((t) => t.memory), ...endingLines(0).lines, ...endingLines(12).lines].join(" ");
check(!/\b(crazy|mad|insane|insanity|psycho\w*|lunatic|schizo\w*|deranged|cured)\b|in your head/i.test(all), "tone bible words");
console.log("story: ok");
