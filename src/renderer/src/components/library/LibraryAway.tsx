import { useMemo } from "react";
import { useStore } from "@/store";
import { awayLine } from "@/lib/libraryAway";

/** The names of the libraries the streamer doesn't list right now whose indexes are kept (the
 *  same `gone` Settings › Libraries reads), in the order the indexes are held. */
export function useAwayLibraries(): string[] {
  const statuses = useStore((s) => s.mediaIndex);
  return useMemo(() => statuses.filter((x) => x.gone).map((x) => x.serverName), [statuses]);
}

/**
 * THE LIBRARY'S AWAY LINE (0.17.0): one quiet line naming a library that is off the network while
 * its albums are listed from its kept index, so an album that can't play says why before it is
 * tried. One home, under the Library's header and trail, so it is seen from the root and from the
 * Albums, Artists and Tracks views (the Library opens where it was left). No marking on the
 * albums themselves.
 */
export function LibraryAwayLine(): React.JSX.Element | null {
  const names = useAwayLibraries();
  if (names.length === 0) return null;
  const words = awayLine(names);
  return (
    <div
      data-library-away-line
      className="no-drag relative z-10 px-8 pb-2 text-[12px] leading-snug"
    >
      <span className="text-dim">{words.state} </span>
      <span className="text-faint">{words.detail}</span>
    </div>
  );
}
