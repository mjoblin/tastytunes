/**
 * WHETHER A PICTURE CAN BE DRAWN AS A MARK (0.17.0-rc.5): an artist's logo is drawn in the
 * theme's ink, its transparency used as a mask, so a black wordmark reads on the dark theme as a
 * white one does on the light. That needs real transparency: a logo on a solid ground would draw
 * as a solid block, so it isn't shown. Pure, over the decoded pixels (four bytes each, alpha
 * last, as nativeImage's bitmap and a canvas's both are).
 */

/** Below this alpha a pixel is see-through; at or above INK it is part of the mark. */
const CLEAR = 16;
const INK = 24;
/** At least this share of the picture see-through (a solid ground leaves next to none), and a
 *  little of its edge: a wordmark cut close runs its letters to the edges, so the edge is only a
 *  backstop, the picture's clear share being what refuses a ground. */
const CLEAR_SHARE = 0.15;
const EDGE_SHARE = 0.1;
/** At least this share of the picture inked (a near-empty picture is no logo). */
const INK_SHARE = 0.005;
/** At most this share of the mark's own box inked: past it the mark has no shape inside, and in
 *  one color it would draw as a bar (a filled panel with the name knocked out of it). */
const FILL_MAX = 0.85;

export interface LogoCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The mark's own box within the picture (its padding trimmed, so it sits flush with the name),
 *  or null when the picture has no real transparency or next to no ink. */
export function logoVerdict(px: Uint8Array, width: number, height: number): LogoCrop | null {
  if (width < 2 || height < 2 || px.length < width * height * 4) return null;
  let clear = 0;
  let inked = 0;
  let edge = 0;
  let edgeClear = 0;
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = px[(y * width + x) * 4 + 3];
      if (a < CLEAR) clear++;
      if (a >= INK) {
        inked++;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        edge++;
        if (a < CLEAR) edgeClear++;
      }
    }
  }
  const all = width * height;
  if (clear / all < CLEAR_SHARE || edgeClear / edge < EDGE_SHARE) return null;
  if (inked / all < INK_SHARE || x1 < 0) return null;
  const box = { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
  if (inked / (box.width * box.height) > FILL_MAX) return null;
  return box;
}
