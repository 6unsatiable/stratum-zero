// SOUL A1: Wren's inner voice lines (Tone Bible compliant, <= 12 words each).
// First person = Wren ("wren" / "ground"); second person = intrusive noticing ("intrusive").
// Scares: Off drops intrusive; Soft keeps wren + ground; Full keeps all.

export type BarkReg = "clear" | "shaky" | "frayed" | "event";
export type BarkVoice = "wren" | "intrusive" | "ground";

export interface BarkLine {
  id: string;
  reg: BarkReg;
  voice: BarkVoice;
  ev?: string;
  text: string;
}

export const BARKS: readonly BarkLine[] = [
  // clear (observant, procedural, calm)
  { id: "c01", reg: "clear", voice: "wren", text: "Lamp. Pick. Water. Exits. Squad. Good." },
  { id: "c02", reg: "clear", voice: "wren", text: "Three bolts in this prop. Count them again later." },
  { id: "c03", reg: "clear", voice: "wren", text: "Quiet down here is not empty. Quiet is data." },
  { id: "c04", reg: "clear", voice: "wren", text: "Fresh chalk on the beam. Someone kept good notes." },
  { id: "c05", reg: "clear", voice: "wren", text: "Okay. Breathe. Count the exits." },
  { id: "c06", reg: "clear", voice: "wren", text: "Boots sound solid on timber. Trust the floor first." },
  { id: "c07", reg: "clear", voice: "wren", text: "Lamp beam reaches six paces. Enough to work." },
  { id: "c08", reg: "clear", voice: "wren", text: "Air smells of iron and wet pine. Normal shaft." },
  { id: "c09", reg: "clear", voice: "wren", text: "Pack straps tight. Noise stays low when I walk." },
  { id: "c10", reg: "clear", voice: "wren", text: "I notice things early. That keeps the shift moving." },
  // shaky (doubt about the world, never self-blame)
  { id: "s01", reg: "shaky", voice: "wren", text: "That was not there before. Look again." },
  { id: "s02", reg: "shaky", voice: "wren", text: "Ask Dobbs if he sees it. Asking is the job." },
  { id: "s03", reg: "shaky", voice: "wren", text: "I think that door moved. I will check anyway." },
  { id: "s04", reg: "shaky", voice: "wren", text: "My eyes catch everything. Pick one thing. Pick the floor." },
  { id: "s05", reg: "shaky", voice: "wren", text: "Two echoes for one step. Stone plays tricks down deep." },
  { id: "s06", reg: "shaky", voice: "wren", text: "Count the vents. Still four. Good. Keep walking." },
  { id: "s07", reg: "shaky", voice: "wren", text: "That hum sounds off-pitch. Note it and move on." },
  { id: "s08", reg: "shaky", voice: "wren", text: "Check the seam before you trust the shadow." },
  { id: "s09", reg: "shaky", voice: "wren", text: "A strange angle does not mean a broken map." },
  { id: "s10", reg: "shaky", voice: "wren", text: "Slow breath. Write the odd thing down in memory." },
  // frayed (intrusive noticing — never commands harm, never mocks)
  { id: "f01", reg: "frayed", voice: "intrusive", text: "The wall is listening. You have always noticed that." },
  { id: "f02", reg: "frayed", voice: "intrusive", text: "Count them. There are more now." },
  { id: "f03", reg: "frayed", voice: "intrusive", text: "Someone is standing past the bend." },
  { id: "f04", reg: "frayed", voice: "intrusive", text: "The lamp skipped a beat. You heard it too." },
  { id: "f05", reg: "frayed", voice: "intrusive", text: "Look back at the pillar. Did the mark change?" },
  { id: "f06", reg: "frayed", voice: "intrusive", text: "Your own echo arrived a second late." },
  { id: "f07", reg: "frayed", voice: "intrusive", text: "That crate was closer ten minutes ago." },
  { id: "f08", reg: "frayed", voice: "intrusive", text: "Somebody keeps tapping the pipe ahead of you." },
  // grounding rituals (sympathetic, real-feeling coping anchors)
  { id: "g01", reg: "clear", voice: "ground", text: "Five things I see. Lamp. Pick. Chalk. Boots. Wall." },
  { id: "g02", reg: "clear", voice: "ground", text: "I checked. I am allowed to check." },
  { id: "g03", reg: "clear", voice: "ground", text: "Touch the cold rail. Real iron stays put." },
  { id: "g04", reg: "clear", voice: "ground", text: "In for four. Hold for four. Out for four." },
  { id: "g05", reg: "clear", voice: "ground", text: "Name the floor. Name the exit. Name the lamp." },
  { id: "g06", reg: "clear", voice: "ground", text: "Even if the dark lies, my hands still work." },
  // event-driven lines
  { id: "e01", reg: "event", voice: "wren", ev: "pickup", text: "Heavier than it looks. Good." },
  { id: "e02", reg: "event", voice: "wren", ev: "lift_open", text: "Count heads. Then count again." },
  { id: "e03", reg: "event", voice: "wren", ev: "lamp_low", text: "Lamp low. Breathe." },
  { id: "e04", reg: "event", voice: "ground", ev: "check_dissolved", text: "Cleared. Thank you for checking." },
  { id: "e05", reg: "event", voice: "wren", ev: "check_real", text: "That one stays. Real can be scary." },
  { id: "e06", reg: "event", voice: "wren", ev: "near_miss", text: "Still here. Still counting." },
  { id: "e07", reg: "event", voice: "wren", ev: "teammate_down", text: "Hold on. I am coming." },
  { id: "e08", reg: "event", voice: "wren", ev: "settling", text: "Old timber finding its seat. Steady." },
  { id: "e09", reg: "event", voice: "wren", ev: "extract", text: "Daylight smells like rain. Good shift." },
];
