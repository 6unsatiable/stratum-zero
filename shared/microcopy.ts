// SOUL A4: Shared UI microcopy (warm, plain, respectful, Tone Bible compliant).

export const MICROCOPY = {
  descend: "Go down",
  extract: "Go back up",
  connLost: "Connection lost. They are still down there. Retry?",
  pauseWait: "The mine waits. You do not have to.",
  pauseStoppedBy: (name: string) => `${name} stopped. Breathe. The mine waits.`,
  pauseOther: "Someone stopped for you.",
  scaresExplain: "Wren hears and sees things others cannot. It is also why Wren notices what others miss.",
  checkGood: "Cleared. Thank you for checking.",
  checkReal: "Confirmed solid. You are steady.",
  bankSafe: "Sent up to the surface vault.",
  emptyPack: "Pack empty. Good room for ore.",
  liftCount: "Count heads before the gate shuts.",
} as const;
