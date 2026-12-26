import { Heart } from "lucide-react";
import { cx } from "@/lib/format";
import { usePageHeart } from "@/lib/pageHeart";
import { Disc } from "./pagePress";

/**
 * WHAT PLAYS, MADE A FAVORITE FROM A SECOND SCREEN (0.20.0): the window's playback bar has its heart
 * beside the song, and so do a page's controls: left of the transport on the display, at the end of
 * the phone remote's head, and after the song in the bar along Liner Notes, the Library and Radio.
 * One look and one rule (lib/pageHeart): lit in the accent while it is a favorite, the tap shown at
 * once. Nothing where there is nothing to heart (a wired input, a station TastyTunes didn't start).
 */
export function PageHeartDisc(): React.JSX.Element | null {
  const heart = usePageHeart("playing");
  if (!heart) return null;
  return (
    <Disc
      label={heart.on ? "Remove from favorites" : "Add to favorites"}
      size="bar"
      active={heart.on}
      onPress={heart.press}
      attrs={{ "data-page-heart": heart.on ? "on" : "off" }}
    >
      <Heart size={18} fill={heart.on ? "currentColor" : "none"} />
    </Disc>
  );
}

/** The heart's place beside the transport, small as the remote's moon and power are. The same room
 *  is kept at its other side (`room`), and here while there is nothing to heart, so play stays in the
 *  middle under the seek bar and nothing moves as the track changes. */
export function HeartBeside({
  room = false,
  className,
}: {
  room?: boolean;
  className?: string;
}): React.JSX.Element {
  return (
    <span className={cx("grid h-[52px] w-[52px] shrink-0 place-items-center", className)}>
      {!room && <PageHeartDisc />}
    </span>
  );
}
