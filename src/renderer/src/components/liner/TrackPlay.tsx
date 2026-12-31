import { Play } from "lucide-react";
import type { TrackOnCopy } from "@shared/model";
import { nameKey } from "@shared/keys";
import { fromNode } from "@/lib/mediaRef";
import { playRefNow } from "@/lib/mediaActions";
import { onDisplayPage } from "@/lib/onDisplayPage";
import { useTrackJump } from "@/lib/useTrackJump";
import { PageTrackPlay } from "./PagePlay";

/**
 * PLAY, ON A TRACK'S PAGE (0.20.0): what "Play now" does in every track's menu, and named as it is:
 * the track joins the queue after the one playing and starts, the rest kept. One the queue has
 * already is moved to there, never added a second time. A second screen's does the same through the
 * app (PageTrackPlay), where it may start music.
 */
export function TrackPlay({ copy }: { copy: TrackOnCopy }): React.JSX.Element {
  const jumpOn = useTrackJump();
  const track = copy.tracks[copy.at];
  const twins = copy.tracks.filter((t) => nameKey(t.title) === nameKey(track.title));
  const jump = jumpOn({
    ...track,
    by: { ...track, albumArtist: track.albumArtist ?? copy.album.artist ?? undefined },
    place: twins.indexOf(track),
    of: twins.length,
  });
  if (onDisplayPage()) return <PageTrackPlay copy={copy} jump={jump} />;
  return (
    <button
      type="button"
      onClick={() => (jump ? jump() : void playRefNow(fromNode(track)))}
      data-liner-track-play-now={jump ? "queued" : "adds"}
      className="inline-flex self-start items-center gap-[7px] rounded-full pl-[11px] pr-[14px] py-2 bg-accent text-bg font-semibold text-[12.5px] motion-safe:active:scale-95 transition-transform"
    >
      <Play size={11} fill="currentColor" />
      Play now
    </button>
  );
}
