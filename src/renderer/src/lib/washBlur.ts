/**
 * THE WASH'S BLUR, IN THE PIXELS THEMSELVES (0.18.0): the ambient wash's bake (hooks/useBlurredArt)
 * once used the canvas's own filter ("blur(14px) saturate(1.4)"), which Safari's canvas ignores:
 * a second screen's wash on an iPad was the sharp cover. So the bake blurs and saturates the small
 * bitmap here, the same on every machine (one path, decisions/0008): a Gaussian of `sigma` as three
 * box passes each way (the standard approximation, its edges clamped, so no dark frame), then the
 * CSS saturate() matrix.
 */

/** Blur RGBA pixels in place: three box blurs each way, together a Gaussian of `sigma` px. */
export function blurPixels(px: Uint8ClampedArray, w: number, h: number, sigma: number): void {
  const radii = boxRadii(sigma, 3);
  const tmp = new Uint8ClampedArray(px.length);
  for (const r of radii) {
    boxPass(px, tmp, w, h, r, true);
    boxPass(tmp, px, w, h, r, false);
  }
}

/** The three boxes' radii whose passes add up to a Gaussian of `sigma` (W. Jarosz's rule). */
function boxRadii(sigma: number, n: number): number[] {
  const ideal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let lower = Math.floor(ideal);
  if (lower % 2 === 0) lower--;
  const upper = lower + 2;
  const m = Math.round(
    (12 * sigma * sigma - n * lower * lower - 4 * n * lower - 3 * n) / (-4 * lower - 4),
  );
  return Array.from({ length: n }, (_, i) => ((i < m ? lower : upper) - 1) / 2);
}

/** One box pass along rows (or columns), each channel a running sum, the edges clamped. */
function boxPass(
  src: Uint8ClampedArray,
  out: Uint8ClampedArray,
  w: number,
  h: number,
  r: number,
  rows: boolean,
): void {
  const lines = rows ? h : w;
  const len = rows ? w : h;
  const step = rows ? 4 : w * 4;
  const span = r * 2 + 1;
  for (let line = 0; line < lines; line++) {
    const base = rows ? line * w * 4 : line * 4;
    for (let c = 0; c < 4; c++) {
      const at = (i: number): number => src[base + Math.min(Math.max(i, 0), len - 1) * step + c];
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += at(i);
      for (let i = 0; i < len; i++) {
        out[base + i * step + c] = sum / span;
        sum += at(i + r + 1) - at(i - r);
      }
    }
  }
}

/** Saturate RGBA pixels in place as CSS saturate(s) does (its matrix, the Filter Effects spec). */
export function saturatePixels(px: Uint8ClampedArray, s: number): void {
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i];
    const g = px[i + 1];
    const b = px[i + 2];
    px[i] = (0.213 + 0.787 * s) * r + (0.715 - 0.715 * s) * g + (0.072 - 0.072 * s) * b;
    px[i + 1] = (0.213 - 0.213 * s) * r + (0.715 + 0.285 * s) * g + (0.072 - 0.072 * s) * b;
    px[i + 2] = (0.213 - 0.213 * s) * r + (0.715 - 0.715 * s) * g + (0.072 + 0.928 * s) * b;
  }
}
