import { Heart } from "lucide-react";
import { cx } from "@/lib/format";
import { usePageHeart } from "@/lib/pageHeart";
import { Disc, type BareOn } from "./pagePress";
import { useBarRoom } from "./sheetBar";

/**
 * WHAT PLAYS, MADE A FAVORITE FROM A SECOND SCREEN (0.20.0): the window's playback bar has its heart
 * beside the song, and so do a page's controls: at the end of the display's seek bar (useHeartPlace),
 * at the end of the phone remote's head, and after the song in the bar along Liner Notes, the Library
 * and Radio. A SMALL SIGN AND NOTHING MORE: an outline, filled and gold while it is a favorite, as the
 * window's bar has it, and never on a disc, which made it the loudest thing beside play. One rule
 * (lib/pageHeart), the tap shown at once. Nothing where there is nothing to heart (a wired input, a
 * station TastyTunes didn't start).
 */
export function PageHeartDisc({ bare }: { bare: BareOn }): React.JSX.Element | null {
  const heart = usePageHeart("playing");
  if (!heart) return null;
  return (
    // the gold of what plays, as in the window's bar (styles.css .music-gold)
    <span className={cx("contents music-gold", bare === "picture" && "over-picture")}>
      <Disc
        label={heart.on ? "Remove from favorites" : "Add to favorites"}
        size="bar"
        bare={bare}
        says
        active={heart.on}
        onPress={heart.press}
        attrs={{ "data-page-heart": heart.on ? "on" : "off" }}
      >
        <Heart size={18} fill={heart.on ? "currentColor" : "none"} />
      </Disc>
    </span>
  );
}

/** Where the display has the heart. On a tablet or larger, at the end of the SEEK BAR, the song's own
 *  line, and NOWHERE with no seek bar (AirPlay, a station): in the row it stood against shuffle, as one
 *  more of the playback's buttons, and the bar along Liner Notes, the Library and Radio has it still.
 *  On a phone, whose seek bar has no width to give and whose row has no shuffle, in the ROW, or in its
 *  third COLUMN where the volume is kept to the bottom. */
export function useHeartPlace(
  seeks: boolean,
  keptBottom: boolean,
): "seek" | "row" | "column" | null {
  const room = useBarRoom();
  if (room) return seeks ? "seek" : null;
  return keptBottom ? "column" : "row";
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
