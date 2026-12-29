import { useEffect, useState } from "react";
import { Lru } from "@/lib/lru";
import { heardFrom, picturesFrom, whenBack } from "@/lib/backAgain";
import { fetchArtSoon } from "@/lib/fetchArtSoon";
import { blurPixels, saturatePixels } from "@/lib/washBlur";

/**
 * The ambient wash's art, BLURRED ONCE INTO A SMALL BITMAP instead of blurred
 * live by the compositor every frame.
 *
 * WHY THIS EXISTS (measured 2026-08-03, after a Windows VM made the app
 * unusable). The wash used to be a full-window layer wearing
 * `filter: blur(100px)`. On a GPU that is free; under SOFTWARE
 * RASTERIZATION — weak or blacklisted GPUs, RDP/Citrix, VMs — it cost
 * 227ms per repaint against 14ms with the wash off. Sixteen times. Clicks
 * took seconds and the equaliser bars crawled.
 *
 * WHAT THE NUMBERS RULED OUT, so nobody re-litigates it:
 *  - shrinking the RADIUS is not enough: blur(25px) still cost 7.4x and
 *    even blur(6px) cost 5.3x;
 *  - blurring a SMALL surface and scaling it up does nothing (15.6x) —
 *    Chromium rasterizes the layer at its final on-screen scale, so the
 *    kernel runs over the same million pixels either way;
 *  - it is not the blur specifically: `saturate()` ALONE cost 3.2x. Any
 *    per-frame filter over a full-window layer is the problem.
 *  - no filter at all: 2x (28ms), which is fine.
 * So the filter has to go, and the blur has to be baked into the pixels.
 *
 * HOW: fetch the art through the main process (it answers with a data URL —
 * the same door `useArtAccent` uses, and the reason the canvas isn't
 * CORS-tainted), draw it small, blur and saturate its pixels (lib/washBlur: the
 * canvas's own filter is ignored by Safari), and hand back a ~160px pre-blurred bitmap. The layer that renders it carries no filter at
 * all. One canvas pass per track change replaces a filter pass per frame,
 * and it helps EVERY machine rather than only the ones we could detect.
 */
const cache = new Lru<string, string>(60);

export function useBlurredArt(src: string | null | undefined): string | null {
  const [out, setOut] = useState<string | null>(() => (src ? (cache.get(src) ?? null) : null));

  useEffect(() => {
    if (!src) {
      setOut(null);
      return;
    }
    if (cache.has(src)) {
      setOut(cache.get(src) ?? null);
      return;
    }
    let cancelled = false;
    let leave = (): void => {};
    const ask = async (waited = false): Promise<void> => {
      // a cover main could not fetch is asked again, and kept as no answer (fetchArtSoon), then
      // once its server is back (lib/backAgain)
      const art = await fetchArtSoon(src, () => !cancelled);
      if (cancelled) return;
      if (!art) {
        setOut(null);
        leave = whenBack(picturesFrom(src), () => void ask(true));
        return;
      }
      if (waited) heardFrom(picturesFrom(src));
      const blurred = await bakeSoon(art.dataUrl, () => !cancelled);
      // Bounded like the accent cache — a long listening session must not
      // accumulate a bitmap per track forever.
      if (blurred) cache.set(src, blurred);
      if (!cancelled) setOut(blurred);
    };
    void ask();
    return () => {
      cancelled = true;
      leave();
    };
  }, [src]);

  return out;
}

/** The waits before a bake that failed is tried again. */
const BAKE_AGAIN_MS = [500, 3000];

/** The bake, tried again when the browser wouldn't decode the picture or give a canvas (Safari
 *  refuses either under pressure), and a failure never kept: it says nothing about the cover, and
 *  an AirPlay session gives every song one address, so one kept left them all without a wash. */
async function bakeSoon(dataUrl: string, live: () => boolean): Promise<string | null> {
  for (let i = 0; i <= BAKE_AGAIN_MS.length; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, BAKE_AGAIN_MS[i - 1]));
    if (!live()) return null;
    const baked = await bake(dataUrl).catch(() => null);
    if (baked) return baked;
  }
  return null;
}

/**
 * Draw the cover into a small canvas through a Gaussian blur (three box passes,
 * lib/washBlur). 160px is chosen against the effect it replaces: a 100px blur over a ~1600px window
 * leaves roughly sixteen distinguishable features across, so a bitmap of this
 * order carries every bit of structure the old wash had. The saturate is baked
 * in for the same reason the blur is — a live `saturate()` cost 3.2x on its own.
 */
async function bake(dataUrl: string): Promise<string | null> {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();

  const size = 160;
  // Drawn larger than the bitmap and blurred whole, then its middle kept, so the blur has real
  // pixels to pull from at the edges (the canvas filter's inset draw, as it was).
  const pad = Math.round(size * 0.22);
  const work = size + pad * 2;
  const canvas = document.createElement("canvas");
  canvas.width = work;
  canvas.height = work;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, work, work);
  // the blur and saturation in the pixels (lib/washBlur): Safari's canvas ignores ctx.filter, and
  // a second screen's wash on an iPad was the sharp cover
  const pixels = ctx.getImageData(0, 0, work, work);
  blurPixels(pixels.data, work, work, 14);
  saturatePixels(pixels.data, 1.4);
  const out = document.createElement("canvas");
  out.width = size;
  out.height = size;
  const octx = out.getContext("2d");
  if (!octx) return null;
  octx.putImageData(pixels, -pad, -pad);
  return out.toDataURL("image/jpeg", 0.7);
}
