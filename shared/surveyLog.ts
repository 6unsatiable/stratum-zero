/**
 * C-7 survey log: twelve pages of a mine survey crew's notes, one per campaign floor (1..12).
 * Pure data + a lookup. No randomness, no protocol coupling.
 * Copy follows the tone bible (docs/SOUL_PLAN.md): no slurs, no mental-illness jokes.
 * The banned-word lint lives in shared/surveyLog.test.ts (mirrors shared/soulCopy.test.ts).
 */
export interface SurveyPage {
  /** stable storage / audio key, unique across the log */
  id: string;
  /** campaign floor this page belongs to (1..12) */
  floor: number;
  title: string;
  text: string;
}

export const SURVEY_LOG: readonly SurveyPage[] = [
  {
    id: "survey_upper_gallery",
    floor: 1,
    title: "Upper Gallery",
    text: "Survey team logged the upper gallery as stable. Timber set, lamps lit, air moving. Nothing below the third brace but clean rock.",
  },
  {
    id: "survey_water_table",
    floor: 2,
    title: "Water Table",
    text: "Seepage at the east wall. We chalked the line and it moved overnight. Recommend pumps before the crew goes deeper.",
  },
  {
    id: "survey_timber",
    floor: 3,
    title: "Timber",
    text: "Third brace is holding. Fourth is not. Whoever set it used green wood and knew better. I have written the name down.",
  },
  {
    id: "survey_air",
    floor: 4,
    title: "Air",
    text: "Lamp burns blue past the second turn. We tested the seam twice. Bring the canaries and keep the masks on the hook.",
  },
  {
    id: "survey_quiet",
    floor: 5,
    title: "The Quiet",
    text: "Sound stops at the shaft mouth. Not damped — stopped. Two of the crew whistled to check their ears. Both heard nothing back.",
  },
  {
    id: "survey_ore",
    floor: 6,
    title: "Ore",
    text: "Vein runs true and rich. Assay says quartz with something in it. Assay also says the seam is warm. I did not write that down for the office.",
  },
  {
    id: "survey_lamps",
    floor: 7,
    title: "Lamps",
    text: "Six lamps, five lit. The dark one is not broken. We swapped the bulb, the battery, the whole housing. It stays dark.",
  },
  {
    id: "survey_company",
    floor: 8,
    title: "Company",
    text: "Count the crew at the bottom of the ladder. Count again at the top. The number is the same. The faces are not.",
  },
  {
    id: "survey_wall",
    floor: 9,
    title: "The Wall",
    text: "Chalk marks on the north face, none of them ours. Same hand, same four symbols, going back years. We left them where they were.",
  },
  {
    id: "survey_pressure",
    floor: 10,
    title: "Pressure",
    text: "Rock groans on a schedule now. Every eleven minutes, like a shift change. The survey line has moved two fingers since morning.",
  },
  {
    id: "survey_below",
    floor: 11,
    title: "Below",
    text: "The map ends here. The shaft does not. I am logging the last measurement and then I am going up, and I am not coming back down.",
  },
  {
    id: "survey_last_entry",
    floor: 12,
    title: "Last Entry",
    text: "Whatever the company wants, it is not in this seam. It is under it. Tell them the survey is closed. Tell them the surveyor is closed too.",
  },
];

/** The survey page for a campaign floor, or undefined when the floor has none (0, 13+, non-integers). */
export function pageForFloor(floor: number): SurveyPage | undefined {
  return SURVEY_LOG.find((p) => p.floor === floor);
}
