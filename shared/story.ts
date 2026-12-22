/**
 * The last shift: why Wren goes down, and how it ends. One lamp tag per campaign floor; a floor gives its tag when
 * you get past it (or ride up from it). Tags stay between runs. On the bottom floor a voice from topside calls, and
 * riding up from there with every tag is the ending. Pure data and rules.
 * Tone bible (docs/SOUL_PLAN.md): Wren is never "cured", never wrong to have gone, and never the danger.
 */
export interface LampTag { floor: number; name: string; memory: string }

export const LAMP_TAGS: readonly LampTag[] = [
  { floor: 1, name: "Marl", memory: "Marl tapped every timber twice. Once for sound, once for luck." },
  { floor: 2, name: "Pask", memory: "Pask kept dry socks in a tin and lent them without being asked." },
  { floor: 3, name: "Vane", memory: "Vane sang flat on purpose, so you would join in and fix it." },
  { floor: 4, name: "Okafor", memory: "Okafor counted breaths on bad air and never let you hear the worry." },
  { floor: 5, name: "Brisk", memory: "Brisk drew the foreman as a goose. The foreman kept the drawing." },
  { floor: 6, name: "Odile", memory: "Odile asked what you saw, then went and looked. Every time." },
  { floor: 7, name: "Tam", memory: "Tam was nineteen and wrote home on Sundays." },
  { floor: 8, name: "Hollis", memory: "Hollis fixed lamps in the dark by feel and hummed the whole time." },
  { floor: 9, name: "Sabe", memory: "Sabe shared the last heel of bread and claimed to hate crusts." },
  { floor: 10, name: "Quill", memory: "Quill wrote the roof's noises down. Quill was usually right." },
  { floor: 11, name: "Ansa", memory: "Ansa said: if you notice it, say it. Nobody laughs on my shift." },
  { floor: 12, name: "Bell", memory: "Bell stayed at the bottom to ring the lift up for the others." },
];

export const STORY_OPENING = "The last shift never clocked out. Their lamp tags are still down there.";

export const tagForFloor = (floor: number): LampTag | undefined => LAMP_TAGS.find((t) => t.floor === floor);

/** The radio on the bottom floor. Ines stayed topside after the company left; this voice is real. */
export const BOTTOM_CALLS: readonly string[] = [
  "Radio: Wren? It's Ines. I'm at the top of the lift. I have been calling all the way down.",
  "Radio: Some of what you heard on the way wasn't me. This is. Check if you need to. I'll wait.",
  "Radio: Bring who you can carry. Then come up.",
];

/** The ending, read after riding up from the bottom. `found` is how many tags you hold. */
export function endingLines(found: number): { title: string; lines: string[] } {
  const total = LAMP_TAGS.length;
  if (found < total) {
    const left = total - found;
    return {
      title: "THE MUSTER BOARD",
      lines: [
        "You hang what you found. Ines holds the lamp while you do it.",
        `${left} hook${left === 1 ? " is" : "s are"} still empty.`,
        "\"They'll wait one more shift,\" Ines says. \"Eat something first.\"",
      ],
    };
  }
  return {
    title: "SHIFT COMPLETE",
    lines: [
      "Twelve hooks, twelve tags. You read each name out loud.",
      "Nobody asked you to go down. Nobody else noticed enough to find them.",
      "Ines doesn't ask whether you still hear things. She asks if you want company on the walk home.",
      "You do.",
    ],
  };
}
