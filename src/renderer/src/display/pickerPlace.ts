/** A picker's list (display/PagePicker): its width, and how far it keeps from the screen's edges. */
export const LIST_PX = 224;
const EDGE_PX = 12;

/** How far sideways a picker's list moves to stay on the screen: none where it fits hanging from
 *  the pill's edge it is given, else just enough (a pill far along a phone's row, whose list ran off
 *  the right edge with its tick). */
export function listShift(
  align: "left" | "right",
  pill: { left: number; right: number },
  screenWidth: number,
): number {
  const hangs = align === "right" ? pill.right - LIST_PX : pill.left;
  const kept = Math.max(EDGE_PX, Math.min(hangs, screenWidth - EDGE_PX - LIST_PX));
  return Math.round(kept - hangs);
}
