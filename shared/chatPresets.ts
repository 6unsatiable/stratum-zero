/**
 * Quick-chat presets. The index is the wire value of `{ t: "chat", preset }`, so this list is append-only.
 * The client's quick-chat wheel and lobby buttons and the server's relay all read this one list.
 */
export const QUICK_CHAT: readonly string[] = [
  "Do you see that?",
  "Check this",
  "Elevator!",
  "Danger!",
  "Need help!",
  "Follow me",
  "Wait for me",
  "Looks clear",
  "Reality check please",
  "Thanks",
  "Nice one",
  // SOUL B4 Edge / roles (append-only; wire indices 11-13)
  "I see one",
  "Are you seeing this?",
  "I am steady, ask me",
  // Salute verb (append-only; wire index 14). The server also reads this index: see shared/salute.ts and GameRoom.salute.
  "Raise lamp",
];
/** Wire index of the salute preset. */
export const SALUTE_PRESET = 14;
