/** The volume ring's turn (display/VolumeRing): the ring's travel for one step, about the knob's
 *  detent. */
export const STEP_DEG = 8;

/** NO TURN NEAR THE MIDDLE (0.18.0): there a finger's angle swings a long way for a short move (a
 *  thumb resting on the number, a stray touch), so no travel is counted inside this share of the
 *  ring's half width, and a finger coming out of it starts its turn afresh where it comes out. */
export const DEAD_CENTER = 0.35;

/** Whether a point, `dx` and `dy` from the ring's middle, is far enough out to turn it, `half` the
 *  ring's half width. */
export const outOfCenter = (dx: number, dy: number, half: number): boolean =>
  Math.hypot(dx, dy) >= DEAD_CENTER * half;

/** The signed travel from one angle to the next, the short way round, in degrees (clockwise
 *  positive, as the screen's angles run). */
export function turnBetween(from: number, to: number): number {
  return ((((to - from) % 360) + 540) % 360) - 180;
}
