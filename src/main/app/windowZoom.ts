/**
 * THE WINDOW'S SIZE OF EVERYTHING (0.19.0, the View menu's Zoom In, Zoom Out and Actual Size): the
 * main window alone, in a few steps, kept from one start to the next. The screens are laid out
 * for a window at least so many points wide, and a larger zoom leaves fewer of them in the same
 * window, so the window's smallest size grows with it, up to the display it is on.
 */
export const ZOOM_STEPS = [0.8, 0.9, 1, 1.1, 1.25, 1.5] as const;

/** The zoom `by` steps from `at` (1 larger, -1 smaller, 0 the window's own size). */
export function zoomFrom(at: number, by: 1 | -1 | 0): number {
  if (by === 0) return 1;
  const next =
    by > 0
      ? ZOOM_STEPS.find((z) => z > at + 0.001)
      : [...ZOOM_STEPS].reverse().find((z) => z < at - 0.001);
  return next ?? savedZoom(at);
}

/** A saved zoom, held to the steps' range. */
export const savedZoom = (saved: number): number =>
  Math.max(ZOOM_STEPS[0], Math.min(ZOOM_STEPS[ZOOM_STEPS.length - 1], saved));

/** The window's smallest size at a zoom, on a display with this much room. */
export function smallestAt(
  zoom: number,
  least: { width: number; height: number },
  room: { width: number; height: number },
): { width: number; height: number } {
  const by = Math.max(1, zoom);
  return {
    width: Math.max(least.width, Math.min(Math.round(least.width * by), room.width)),
    height: Math.max(least.height, Math.min(Math.round(least.height * by), room.height)),
  };
}
