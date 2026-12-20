/**
 * SOUL B2: Two Rooms client copy & UI cue model.
 * Uses injected CSS (no .css import) so Node/tsx tests run cleanly.
 */

import { TWO_ROOMS_COPY, type RoomFacade } from "../../../shared/twoRooms";

export interface TwoRoomsCue {
  headline: string;
  facade: RoomFacade;
  harmful: false;
}

export function buildTwoRoomsCue(facade: RoomFacade): TwoRoomsCue {
  return {
    facade,
    headline: facade === "collapsed_tunnel" ? TWO_ROOMS_COPY.banterB : TWO_ROOMS_COPY.banterA,
    harmful: false,
  };
}

export function twoRoomsCueElement(facade: RoomFacade): HTMLElement {
  const cue = buildTwoRoomsCue(facade);
  const el = document.createElement("div");
  el.className = "sz-tworooms-cue";
  el.setAttribute("role", "status");
  el.setAttribute("aria-live", "polite");
  el.textContent = cue.headline;
  return el;
}

import { PRIVATE_VOICE_LINES } from "../../../shared/privateVoice";

/** True when an owner-only notice is one of the Voices-that-lie lines (names are templated, so match the fixed parts). */
export function isPrivateVoiceText(text: string): boolean {
  return PRIVATE_VOICE_LINES.some((l) => {
    const parts = l.text.split("{name}");
    return parts.length === 1 ? l.text === text : text.endsWith(parts[1]!) && parts[0] === "" && text.length > parts[1]!.length;
  });
}
