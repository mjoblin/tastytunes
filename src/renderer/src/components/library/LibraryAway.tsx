import { useMemo } from "react";
import { WifiOff } from "lucide-react";
import { useStore } from "@/store";
import { awayLine, awayNothingQueued } from "@/lib/libraryAway";

/** The names of the libraries the streamer doesn't list right now whose indexes are kept (the
 *  same `gone` Settings › Libraries reads), in the order the indexes are held. */
export function useAwayLibraries(): string[] {
  const statuses = useStore((s) => s.mediaIndex);
  return useMemo(() => statuses.filter((x) => x.gone).map((x) => x.serverName), [statuses]);
}

/** The Library's play verbs ask this before they write (useLibraryPlay, and the selection's
 *  queueNodes): with any of the libraries away, the words to say at once, else null. Read at the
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
 * glyph so it reads as a note. No marking on the albums themselves.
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
        <span className="text-faint">{words.detail}</span>
      </p>
    </div>
  );
}
