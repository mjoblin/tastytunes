import { useEffect, useState } from "react";
import { cx } from "@/lib/format";

/**
 * WHAT IS ON ITS WAY (0.18.0): one look for every Liner Notes part still being asked, so the
 * screen fills in where it says it will rather than by surprise. A part asked of the world shows,
 * once the ask has taken WAIT_MS, its heading with a thin line gliding under it (the pictures'
 * shimmer, ArtImage, which waits the same: an answer already saved never shows it); a part whose
 * head is already drawn (the track's, the album's, the artist's name) shows the line alone. When
 * the answer lands, the part's body eases in (.liner-arrives: every child after the heading, so
 * the heading itself never blinks); when there is none, the placeholder goes. The placeholder
 * eases in itself (.liner-arrive). Reduced motion: the heading alone, no line (the shimmer's own
 * rule); the easing is opacity only, as the pictures' is. A line that has glided for SLOW_MS says
 * what it is waiting for (0.20.0): MusicBrainz turns askers away when it is busy, and the app waits
 * and asks again, a minute at worst, with nothing said until an ask had failed.
 */
export function Asking({
  label,
  className = "flex flex-col gap-2 pt-2",
}: {
  /** The part's heading, as the part draws it. */
  label: string;
  /** The part's own wrapper, so its heading stands where the answer's will. */
  className?: string;
}): React.JSX.Element | null {
  const shown = useWaited();
  if (!shown) return null;
  return (
    <section className={cx(className, "liner-arrive")} data-liner-asking={label} aria-busy>
      <div className="microlabel text-dim">{label}</div>
      <Gliding />
    </section>
  );
}

/** The line alone, under a head already drawn, while what follows it is asked of MusicBrainz. */
export function AskingLine({
  className,
  wordless = false,
  ...data
}: {
  className?: string;
  /** Another line on the tab says it. */
  wordless?: boolean;
  [data: `data-${string}`]: string | boolean | undefined;
}): React.JSX.Element | null {
  const shown = useWaited();
  const slow = useWaited(SLOW_MS);
  if (!shown) return null;
  return (
    <div className={cx("liner-arrive flex flex-col gap-2", className)} aria-busy {...data}>
      <Gliding />
      {slow && !wordless && (
        <p className="liner-arrive text-[12.5px] text-faint" data-liner-asking-slow>
          MusicBrainz is taking a while to answer.
        </p>
      )}
    </div>
  );
}

/** How long an ask may take before the screen says it is on its way. */
const WAIT_MS = 300;
/** How long before the line says what it is waiting for. */
const SLOW_MS = 5_000;

/** Whether an ask has taken WAIT_MS since this mounted: what says it is on its way waits that long,
 *  so an answer quicker than that never flashes it (a second screen's Radio waits so too). */
export function useWaited(ms = WAIT_MS): boolean {
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setWaited(true), ms);
    return () => window.clearTimeout(t);
  }, [ms]);
  return waited;
}

/** The line itself, for a part that lays out its own place (TrackLyrics). */
export function Gliding(): React.JSX.Element {
  return (
    <div className="relative h-[2px] w-48 max-w-full overflow-hidden">
      <span className="art-shimmer" />
    </div>
  );
}
