/** The volume ring's turn (display/VolumeRing): the ring's travel for one step, about the knob's
 *  detent. */
export const STEP_DEG = 8;

/** The signed travel from one angle to the next, the short way round, in degrees (clockwise
 *  positive, as the screen's angles run). */
export function turnBetween(from: number, to: number): number {
  return ((((to - from) % 360) + 540) % 360) - 180;
}
