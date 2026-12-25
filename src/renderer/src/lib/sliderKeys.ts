// A SLIDER'S KEYS, ONE HOME (0.19.0): the arrows a step, Page Up and Page Down five, as every
// slider in the app moves. The bar's and Settings' (components/controls/Slider) and the tone
// controls' (components/device/ToneEq) read it, so no slider answers to fewer.

/** How far each key moves a slider, in its own steps. */
export const keySteps = (step: number): Record<string, number> => ({
  ArrowRight: step,
  ArrowUp: step,
  ArrowLeft: -step,
  ArrowDown: -step,
  PageUp: step * 5,
  PageDown: -step * 5,
});

/** Where a key takes a slider from `at` between its ends (Home and End go to them), or null for a
 *  key that isn't a slider's. */
export function keyedValue(
  key: string,
  at: number,
  { min, max, step }: { min: number; max: number; step: number },
): number | null {
  if (key === "Home") return min;
  if (key === "End") return max;
  const by = keySteps(step)[key];
  return by == null ? null : Math.max(min, Math.min(max, at + by));
}
