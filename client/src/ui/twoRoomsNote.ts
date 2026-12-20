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

import { PRIVATE_VOICE_LINES, type PrivateVoiceKind } from "../../../shared/privateVoice";
import type { ScarePref } from "../../../shared/protocol";

export type PrivateVoiceClass = PrivateVoiceKind | "caught";

/** Classify an owner-only notice as a Voices-that-lie line ("lie" | "soothe"), "caught" ("Caught it."), or null. */
export function classifyPrivateVoice(text: string): PrivateVoiceClass | null {
  if (text === "Caught it.") return "caught";
  for (const l of PRIVATE_VOICE_LINES) {
    const parts = l.text.split("{name}");
    const matched = parts.length === 1
      ? l.text === text
      : text.endsWith(parts[1]!) && parts[0] === "" && text.length > parts[1]!.length;
    if (matched) return l.kind;
  }
  return null;
}

/** True when an owner-only notice is one of the Voices-that-lie lines (names are templated, so match the fixed parts). */
export function isPrivateVoiceText(text: string): boolean {
  const c = classifyPrivateVoice(text);
  return c === "lie" || c === "soothe";
}

export interface PrivateVoiceReaction {
  kind: PrivateVoiceClass;
  /** Whether to show the HUD notice at all (Scares Off suppresses lies/soothes; Soft suppresses lies). */
  show: boolean;
  /** Whether to play the S07 dry/pre-echo whisper fingerprint (Full + lie only). */
  playTell: boolean;
  /** Whether to play the S07 tuning-fork chime (Caught it.). */
  playChime: boolean;
  /** Tone for hud.notice. */
  tone: "info" | "good";
  /** Optional accessibility caption text (owner-only). */
  caption: string | null;
}

/** Client-side reaction for a classified Voices-that-lie notice, respecting Scares Full (0) / Soft (1) / Off (2). */
export function privateVoiceReaction(text: string, scare: ScarePref): PrivateVoiceReaction | null {
  const kind = classifyPrivateVoice(text);
  if (!kind) return null;
  if (kind === "caught") {
    return { kind, show: true, playTell: false, playChime: true, tone: "good", caption: "tuning fork rings clear" };
  }
  if (scare === 2) {
    return { kind, show: false, playTell: false, playChime: false, tone: "info", caption: null };
  }
  if (kind === "lie") {
    if (scare === 1) {
      return { kind, show: false, playTell: false, playChime: false, tone: "info", caption: null };
    }
    return { kind, show: true, playTell: true, playChime: false, tone: "info", caption: "a voice on the channel — dry, too close" };
  }
  return { kind, show: true, playTell: false, playChime: false, tone: "info", caption: "a steady voice on the band" };
}
