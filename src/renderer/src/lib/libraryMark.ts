/**
 * THE LIBRARY MARK: what says a cover with no title under it is in the library (one with a title says
 * so in words, components/liner/LibraryMark InLibrary), every picture in its full color either way
 * (dimming the rest made the albums still to discover the dullest on the page). The Library's own icon in a small dark disc at the picture's corner, never gold, which
 * means playing. Its shape and colors have one home here: the pages draw it as an element
 * (components/liner/LibraryMark), the Gallery's wall on its canvas (drawLibraryMark). It stands on
 * pictures, so its colors are the same in both themes.
 */
export const MARK_GROUND = "rgba(20,18,15,0.74)";
export const MARK_INK = "#f4efe6";
export const MARK_EDGE = "rgba(255,255,255,0.22)";
/** The icon's box, and its four spines, each a line from one point to another in it. */
export const MARK_BOX = 24;
export const MARK_SPINES: ReadonlyArray<readonly [number, number, number, number]> = [
  [4, 4, 4, 20],
  [8, 8, 8, 20],
  [12, 6, 12, 20],
  [16, 6, 20, 20],
];
export const MARK_STROKE = 2.4;
/** The icon's share of the disc. */
export const MARK_ICON = 0.57;

/** The mark on a canvas, `size` across with its corner at x, y. */
export function drawLibraryMark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
): void {
  const r = size / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x + r, y + r, r, 0, Math.PI * 2);
  ctx.fillStyle = MARK_GROUND;
  ctx.fill();
  ctx.lineWidth = Math.max(1, size * 0.04);
  ctx.strokeStyle = MARK_EDGE;
  ctx.stroke();
  const k = (size * MARK_ICON) / MARK_BOX;
  const inset = (size * (1 - MARK_ICON)) / 2;
  ctx.beginPath();
  for (const [x1, y1, x2, y2] of MARK_SPINES) {
    ctx.moveTo(x + inset + x1 * k, y + inset + y1 * k);
    ctx.lineTo(x + inset + x2 * k, y + inset + y2 * k);
  }
  ctx.lineCap = "round";
  ctx.lineWidth = MARK_STROKE * k;
  ctx.strokeStyle = MARK_INK;
  ctx.stroke();
  ctx.restore();
}
