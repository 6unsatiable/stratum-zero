/** Shareable "What did you see?" image card (plan v3 P1b #7). Pure layout helpers + a small canvas painter; no video, no network. */

/** Greedy word wrap using a measure function (canvas measureText in the browser, a stub in tests). */
export function wrapLines(text: string, maxWidth: number, measure: (s: string) => number, maxLines = 4): string[] {
  const out: string[] = [];
  let cur = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = cur ? `${cur} ${word}` : word;
    if (cur && measure(next) > maxWidth) { out.push(cur); cur = word; if (out.length >= maxLines) break; } else cur = next;
  }
  if (cur && out.length < maxLines) out.push(cur);
  return out;
}

export const CARD_W = 900, CARD_H = 480;

export interface ShareCardData { headline: string; sub: string; floor: number; joinUrl: string; /** the question above the link */ ask?: string }

/** Paint the card on a 2D context (any size; uses CARD_W x CARD_H coordinates). */
export function paintShareCard(g: CanvasRenderingContext2D, d: ShareCardData): void {
  g.fillStyle = "#0b0a09"; g.fillRect(0, 0, CARD_W, CARD_H);
  const grd = g.createRadialGradient(CARD_W * 0.5, CARD_H * 0.45, 40, CARD_W * 0.5, CARD_H * 0.5, CARD_W * 0.7);
  grd.addColorStop(0, "rgba(120,92,40,0.35)"); grd.addColorStop(1, "rgba(0,0,0,0.9)");
  g.fillStyle = grd; g.fillRect(0, 0, CARD_W, CARD_H);
  g.strokeStyle = "#6b5a37"; g.lineWidth = 4; g.strokeRect(14, 14, CARD_W - 28, CARD_H - 28);
  g.fillStyle = "#c9b27a"; g.font = "bold 26px monospace"; g.textBaseline = "top";
  g.fillText(`STRATUM ZERO  ·  FLOOR ${Math.max(1, Math.round(d.floor))}`, 44, 40);
  g.fillStyle = "#f1e6c8"; g.font = "italic bold 44px Georgia, serif";
  const lines = wrapLines(d.headline, CARD_W - 100, (s) => g.measureText(s).width, 4);
  lines.forEach((l, i) => g.fillText(l, 44, 120 + i * 58));
  g.fillStyle = "#9a8c6a"; g.font = "24px Georgia, serif";
  wrapLines(d.sub, CARD_W - 100, (s) => g.measureText(s).width, 2).forEach((l, i) => g.fillText(l, 44, 120 + lines.length * 58 + 18 + i * 32));
  g.fillStyle = "#c9b27a"; g.font = "bold 28px monospace"; g.fillText(d.ask ?? "What did you see?", 44, CARD_H - 112);
  g.fillStyle = "#f1e6c8"; g.font = "22px monospace"; g.fillText(d.joinUrl.replace(/^https?:\/\//, ""), 44, CARD_H - 70);
}

/** Render the card to a PNG blob (null if canvas is unavailable). */
export function renderShareCard(d: ShareCardData): Promise<Blob | null> {
  const c = document.createElement("canvas"); c.width = CARD_W; c.height = CARD_H;
  const g = c.getContext("2d"); if (!g) return Promise.resolve(null);
  paintShareCard(g, d);
  return new Promise((res) => c.toBlob((b) => res(b), "image/png"));
}

/** Share the card: native share sheet with the image when supported, else download the PNG and copy the text. Returns what happened. */
export async function shareCard(d: ShareCardData, text: string): Promise<"shared" | "downloaded" | "copied" | "failed"> {
  const blob = await renderShareCard(d);
  try {
    if (blob) {
      const file = new File([blob], "stratum-zero-recap.png", { type: "image/png" });
      const nav = navigator as Navigator & { canShare?: (x: unknown) => boolean };
      if (nav.share && nav.canShare?.({ files: [file] })) { await nav.share({ files: [file], text, url: d.joinUrl }); return "shared"; }
    }
  } catch (e) { if ((e as Error)?.name === "AbortError") return "failed"; }
  try { await navigator.clipboard.writeText(text); } catch { /* fall through */ }
  if (blob) {
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "stratum-zero-recap.png"; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    return "downloaded";
  }
  return navigator.clipboard ? "copied" : "failed";
}
