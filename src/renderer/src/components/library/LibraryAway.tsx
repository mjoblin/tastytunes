import { useMemo } from "react";
import { WifiOff } from "lucide-react";
import type { LibraryShelf } from "@shared/pageLibrary";
import { useStore } from "@/store";
import { cx } from "@/lib/format";
import { awayLine, awayNothingQueued, awayWayOut } from "@/lib/libraryAway";
import { Path } from "@/components/chrome/KeyCaps";

/** The names of the libraries the streamer doesn't list right now whose indexes are kept (the
 *  same `gone` Settings › Libraries reads), in the order the indexes are held. */
export function useAwayLibraries(): string[] {
  const statuses = useStore((s) => s.mediaIndex);
  return useMemo(() => statuses.filter((x) => x.gone).map((x) => x.serverName), [statuses]);
}

/**
 * The same line in a second screen's Library (0.20.0), where an album off the network was listed with
 * no word of why it wouldn't play. In a finger's type, and without the way out: Settings isn't there.
 */
export function PageAwayLine({
  shelves,
  className,
}: {
  shelves: readonly LibraryShelf[];
  className: string;
}): React.JSX.Element | null {
  const statuses = useStore((s) => s.mediaIndex);
  const names = shelves
    .filter((x) => statuses.some((s) => s.gone && s.udn === x.statusId))
    .map((x) => x.serverName);
  if (names.length === 0) return null;
  const words = awayLine(names);
  return (
    <div
      data-page-library-away
      className={cx("flex items-start gap-2 pb-2 text-[13px] leading-snug", className)}
    >
      <WifiOff size={14} aria-hidden className="mt-[2px] shrink-0 text-dim" />
      <p className="min-w-0 text-dim">
        {words.state} {words.detail}
      </p>
    </div>
  );
}

/** The Library's writes to the queue ask this first (libraryWrite): with any of the libraries away, the words to say at once, else null. Read at the
 *  moment of the click from the statuses the line reads, so the two never disagree. Only the
 *  Library's own verbs: a favorite or a saved track plays another server's copy while its own is
 *  away (lib/favorites, lib/mediaActions), and must not be stopped here. */
export function awayNotice(udns: readonly (string | null)[]): string | null {
  const away = useStore
    .getState()
    .mediaIndex.filter((x) => x.gone && udns.includes(x.udn))
    .map((x) => x.serverName);
  return away.length > 0 ? awayNothingQueued(away) : null;
}

/**
 * THE LIBRARY'S AWAY LINE (0.17.0): one quiet line naming a library that is off the network while
 * its albums are listed from its kept index, so an album that can't play says why before it is
 * tried. One home, under the Library's header and trail, so it is seen from the root and from the
 * Albums, Artists and Tracks views (the Library opens where it was left), led by an off-the-network
 * glyph so it reads as a note, and ending in the way out for a library gone for good (the line
 * would otherwise stay for good). No marking on the albums themselves.
 */
export function LibraryAwayLine(): React.JSX.Element | null {
  const names = useAwayLibraries();
  if (names.length === 0) return null;
  const words = awayLine(names);
  return (
    <div
      data-library-away-line
      className="no-drag relative z-10 flex items-start gap-2 px-8 pb-2 text-[12px] leading-snug"
    >
      {/* the state at a glance, so the line reads as a note and not stray text; not Info, which
          is the Info panel's button elsewhere and would look like something to click */}
      <WifiOff size={13} aria-hidden className="mt-[2px] shrink-0 text-dim" />
      <p className="min-w-0">
        <span className="text-dim">{words.state} </span>
        <span className="text-faint">
          {words.detail} <AwayWayOut names={names} />
        </span>
      </p>
    </div>
  );
}

/** The way out for a library gone for good, the line's and the empty state's alike: its words,
 *  then Settings › Libraries as the app's place link (chrome/KeyCaps' Path), where the away row's
 *  Remove index is. */
export function AwayWayOut({ names }: { names: readonly string[] }): React.JSX.Element {
  return (
    <span data-library-away-way-out>
      {awayWayOut(names)}
      <Path to={{ settings: "libraries" }} />.
    </span>
  );
}
