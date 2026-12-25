/** The lowest and highest DR with a color of their own: at or under one is red, at or over the
 *  other green. */
const LOWEST = 7;
const HIGHEST = 14;

export interface DrTone {
  /** Its color for a fill, a ring or a bar. */
  tone: string;
  /** The same color for its number, deeper on paper. */
  ink: string;
  word: "compressed" | "moderate dynamics" | "dynamic";
}

/** WHAT A DR IS COLORED, AND ITS WORD: the one home for both, read by every chip, bar and line that
 *  shows one. The Dynamic Range Database's own steps, a color for each number from 7 to 14 rather
 *  than three bands, so a DR12 reads apart from a DR8 here as it does there (styles.css, --dr-7 to
 *  --dr-14, both themes). The words follow the colors: compressed is the red, dynamic the greens. */
export function drTone(dr: number): DrTone {
  const step = Math.min(HIGHEST, Math.max(LOWEST, Math.round(dr)));
  return {
    tone: `var(--dr-${step})`,
    ink: `var(--dr-${step}-ink, var(--dr-${step}))`,
    word: step <= LOWEST ? "compressed" : step >= 12 ? "dynamic" : "moderate dynamics",
  };
}
