import { ChevronLeft, ChevronRight } from "lucide-react";
import { useStore } from "@/store";
import { cx } from "@/lib/format";
import { touchSized } from "@/lib/onDisplayPage";
import { VerbPill, verbPillButton } from "@/components/chrome/VerbPill";
import type { TrackPlace, TrackStep } from "./trackPlace";

/**
 * THROUGH THE ALBUM A TRACK AT A TIME (0.20.0, Liner Notes' Track tab): an arrow to the track
 * before and one to the track after, at the end of the head, where neither moves as the page
 * changes under them, so a second press goes on. They turn the page and never touch the music. An
 * end of the album keeps its arrow, dimmed. On a phone they take a row of their own.
 */
export function TrackSteps({ place }: { place: TrackPlace }): React.JSX.Element {
  const touch = touchSized();
  return (
    <VerbPill
      role="group"
      aria-label={`Track ${place.at} of ${place.of}`}
      data-liner-track-steps={place.at}
      className="shrink-0 @max-[560px]:ml-auto"
    >
      <Arrow to={place.before} touch={touch} way="before" />
      <span
        aria-hidden
        className={cx("tabular-nums text-dim", touch ? "px-1 text-[13px]" : "text-[11.5px]")}
      >
        {place.at} of {place.of}
      </span>
      <Arrow to={place.after} touch={touch} way="after" />
    </VerbPill>
  );
}

function Arrow({
  to,
  touch,
  way,
}: {
  to: TrackStep | null;
  touch: boolean;
  way: "before" | "after";
}): React.JSX.Element {
  const setLinerHold = useStore((s) => s.setLinerHold);
  const Icon = way === "before" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      // dimmed and still there at an end, so the other arrow and the keyboard's place stay put
      aria-disabled={!to || undefined}
      onClick={() => to && setLinerHold(to.hold)}
      aria-label={
        to ? `Liner Notes for ${to.title}` : way === "before" ? "First track" : "Last track"
      }
      data-tip={to ? named(to) : undefined}
      data-liner-track-step={way}
      className={cx(
        touch
          ? "grid h-11 w-11 place-items-center rounded-full text-dim motion-safe:active:scale-90"
          : cx(verbPillButton("sm"), "tip-bottom tip-end"),
        !to && "pointer-events-none text-faint opacity-40",
      )}
    >
      <Icon size={touch ? 19 : 15} />
    </button>
  );
}

/** A track as the album's list has it. */
const named = (t: TrackStep): string => `${t.number}. ${t.title}`;

/** THE TRACK AFTER, AT THE FOOT OF THE LYRICS (0.20.0): read to the end, the next one's are a press
 *  away. Named as the album's list has it. */
export function TrackAfter({ to }: { to: TrackStep }): React.JSX.Element {
  const setLinerHold = useStore((s) => s.setLinerHold);
  const touch = touchSized();
  return (
    <button
      type="button"
      onClick={() => setLinerHold(to.hold)}
      aria-label={`Liner Notes for ${to.title}`}
      data-liner-track-after
      className={cx(
        "ml-auto flex min-w-0 items-center gap-1 text-dim transition-colors hover:text-ink",
        touch ? "min-h-11 text-[14px]" : "text-[12.5px]",
      )}
    >
      <span className="min-w-0 truncate">{named(to)}</span>
      <ChevronRight size={touch ? 16 : 14} className="shrink-0 text-accent" />
    </button>
  );
}
