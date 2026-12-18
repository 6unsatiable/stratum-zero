/** Device capability helpers shared by engine modules. */
export function detectMobile(): boolean {
  if (typeof window === "undefined") return false;
  const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  const touch = (navigator.maxTouchPoints ?? 0) > 0;
  const ua = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  const forced = new URLSearchParams(location.search).get("mobile");
  if (forced === "1") return true;
  if (forced === "0") return false;
  return ua || (coarse && touch);
}
export const isMobileDevice = detectMobile();
