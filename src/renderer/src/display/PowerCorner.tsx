import { cx } from "@/lib/format";
import { HINT_PILL } from "./pagePress";

/**
 * POWER IN THE CORNER (0.18.0-rc.5): on a screen the fader can stand on (VolumeFader
 * useFaderScreen), power and the sleep timer stand bottom-right whichever side the volume keeps,
 * so every second screen has power in one place: power on the play row's line, centred under "…",
 * the moon beside it toward the middle, and what a press on power is doing said past the moon.
 * With the volume on the right this is where they stood under its column; on the left the column
 * keeps the volume alone, the slot under mute left empty so the two sides mirror; at the bottom
 * the volume stands at the left edge and the transport in the middle (PageTransport BOTTOM_ROW).
 * With no standby to offer, the moon keeps its place beside power's empty slot (mute takes that
 * slot with the volume on the right). Shown with the play row's buttons, the list open or not:
 * it stands on the row's line, under the list's foot.
 */
export function PowerCorner({
  shown,
  sleep,
  power,
  powerNote,
}: {
  /** The page's buttons show. */
  shown: boolean;
  /** The sleep timer's moon, where the app has one. */
  sleep?: React.ReactNode;
  /** Power, where the streamer has a standby. */
  power?: React.ReactNode;
  /** What a press on power is doing ("Hold to put the streamer in standby"), said beside it. */
  powerNote?: string | null;
}): React.JSX.Element | null {
  if (!sleep && !power) return null;
  // the corner's own box is never a target, only its buttons: with no power, its empty slot lies
  // over mute where the volume is on the right
  const takes = shown ? "pointer-events-auto" : "";
  return (
    <div
      data-page-power
      data-page-power-corner
      className={cx(
        // ON THE PLAY ROW'S LINE, as the fader's group (VolumeFader): the strip's lift, 8 points
        // up, so power's 64-point button is centred on the row's 80
        "pointer-events-none absolute bottom-[calc(env(safe-area-inset-bottom,0px)+var(--page-transport-lift,0.75rem)+8px)] z-[47] translate-x-1/2 transition-opacity duration-300 select-none",
        shown ? "opacity-100" : "opacity-0",
      )}
      // UNDER "…": centred on the corner button's line, 16 points in and half a corner button more
      style={{ right: "calc(1rem + var(--page-corner) / 2)" }}
    >
      <div className="relative">
        {power ? <div className={takes}>{power}</div> : <div aria-hidden className="h-16 w-16" />}
        <div className="absolute top-1/2 right-full mr-3 flex -translate-y-1/2 flex-row-reverse items-center gap-3">
          {sleep && <div className={takes}>{sleep}</div>}
          {/* POWER'S LINE, where there is the room between the transport (368 points with shuffle
              and repeat, centred) and the sleep timer (a screen 1180 points wide or more: an iPad
              sideways, all but the mini); else said over the buttons (PageTransport) */}
          {power && (
            <div aria-live="polite" className="pointer-events-none hidden min-[1180px]:block">
              {powerNote && (
                <div
                  data-page-hold-hint
                  className={cx(
                    HINT_PILL,
                    "w-max max-w-[calc(50vw-16rem-var(--page-corner)/2)] text-right",
                  )}
                >
                  {powerNote}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
