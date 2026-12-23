/**
 * HOW A SWITCH DRAWN AS A BARE ICON SAYS IT'S ON (0.18.0): a lit circle, a soft accent fill behind
 * the accent icon, as the sleep timer and Auto-follow already say it, and the second screen's
 * discs. The accent color alone read as barely different beside a solid heart. The heart keeps its
 * own sign, its fill. One home for Now Playing's lyric line, the art's lyrics in the scene, and
 * full-screen display mode's waveform and lyrics; each also carries aria-pressed.
 */
export function switchLook(on: boolean, off: "dim" | "faint" = "dim"): string {
  if (on) return "bg-accentdim text-accent hover:text-ink";
  return off === "faint"
    ? "text-faint hover:text-ink hover:bg-veil2"
    : "text-dim hover:text-ink hover:bg-veil2";
}

/** The same sign on a glass chip over the art (the art's corner buttons): the glass kept under an
 *  accent tint and ring, so the lit circle holds over a bright cover. */
export function switchGlass(on: boolean): string {
  return on
    ? "bg-panel/75 ring-accent/60 text-accent shadow-[inset_0_0_0_99px_rgb(var(--accent-rgb)/0.18)]"
    : "bg-panel/60 ring-edge text-dim";
}
