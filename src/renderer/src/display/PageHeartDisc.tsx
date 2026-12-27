import { Heart } from "lucide-react";
import { cx } from "@/lib/format";
import { usePageHeart } from "@/lib/pageHeart";
import { Disc, type BareOn } from "./pagePress";
import { useBarRoom } from "./sheetBar";

/**
 * WHAT PLAYS, MADE A FAVORITE FROM A SECOND SCREEN (0.20.0): the window's playback bar has its heart
 * beside the song, and so do a page's controls: at the end of the display's seek bar (useHeartPlace),
 * at the end of the phone remote's head, and after the song in the bar along Liner Notes, the Library
 * and Radio, a bare sign everywhere but in the remote, a disc under it while lit but in the seek bar.
 * One look and one rule (lib/pageHeart): lit in the accent while it is a favorite, the tap shown at
 * once. Nothing where there is nothing to heart (a wired input, a station TastyTunes didn't start).
 */
export function PageHeartDisc({ bare }: { bare?: BareOn }): React.JSX.Element | null {
  const heart = usePageHeart("playing");
  if (!heart) return null;
  return (
    <Disc
      label={heart.on ? "Remove from favorites" : "Add to favorites"}
      size="bar"
      bare={bare}
      active={heart.on}
      onPress={heart.press}
      attrs={{ "data-page-heart": heart.on ? "on" : "off" }}
    >
      <Heart size={18} fill={heart.on ? "currentColor" : "none"} />
    </Disc>
  );
}

/** Where the display has the heart: at the end of the SEEK BAR on a tablet or larger, the song's own
 *  line, so the row under it is the playback's alone and even about play; with no seek bar (a station,
 *  a source that can't seek) or on a phone, whose bar has no width to give, in the ROW, or in its third
 *  COLUMN where the volume is kept to the bottom. */
export function useHeartPlace(seeks: boolean, keptBottom: boolean): "seek" | "row" | "column" {
  const room = useBarRoom();
  return seeks && room ? "seek" : keptBottom ? "column" : "row";
}

/** The heart's place on the display. In the row the same room is kept at its other side (`room`), and
 *  wherever it is while there is nothing to heart, so play stays in the middle under the seek bar and
 *  nothing moves as the track changes. */
export function HeartBeside({
  room = false,
  bare = "picture",
  className,
}: {
  room?: boolean;
  bare?: BareOn;
  className?: string;
}): React.JSX.Element {
  return (
    <span className={cx("grid h-[52px] w-[52px] shrink-0 place-items-center", className)}>
      {!room && <PageHeartDisc bare={bare} />}
    </span>
  );
}
