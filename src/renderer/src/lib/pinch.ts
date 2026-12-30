/** How far apart (or together) two fingers go, by the space between them as they landed, before it is
 *  a pinch: less is two fingers resting or scrolling. */
export const PINCH_BY = 1.2;

interface Finger {
  clientX: number;
  clientY: number;
}

/** The space between two fingers, in px. */
export const apart = (a: Finger, b: Finger): number =>
  Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);

/** What two fingers have done since they landed `from` px apart: spread, closed, or neither yet. */
export function pinched(from: number, now: number): "out" | "in" | null {
  if (from <= 0) return null;
  if (now >= from * PINCH_BY) return "out";
  if (now <= from / PINCH_BY) return "in";
  return null;
}
