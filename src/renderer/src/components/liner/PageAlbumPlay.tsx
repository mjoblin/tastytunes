import { useEffect, useState } from "react";
import { Loader2, Play } from "lucide-react";
import { playingIsAlbum, type TrackOnCopy } from "@shared/model";
import { useAlbumPlayHere, type AlbumPlayHeard } from "@/lib/pageAlbumPlay";
import { awayLine } from "@/lib/libraryAway";
import { useHeartsHere } from "@/lib/pageHeart";
import { useStore } from "@/store";
import { PageHeart } from "./PageHeart";

/** A second screen's verbs for an album, under its cover: Play where the app lets it start music, and
 *  the heart where it lets it control. Nothing, and no room kept, where it may do neither. */
export function PageAlbumVerbs({ copy }: { copy: TrackOnCopy }): React.JSX.Element | null {
  const play = useAlbumPlayHere();
  const hearts = useHeartsHere();
  if (!play && !hearts) return null;
  return (
    <div className="flex items-start gap-2.5" data-liner-page-verbs>
      <PageAlbumPlay copy={copy} />
      <PageHeart of={copy.album} />
    </div>
  );
}

/** How long a Play the app took waits for its album to play before it says it didn't: the
 *  streamer's wake, the server's browse and the queue's write come after the app's "done". */
const ALBUM_START_MS = 30_000;

/** A second screen's Play, where the app lets it start music (lib/pageAlbumPlay): the album from
 *  its first track or from `from`, a finger's size, and a line under it saying what came of it (starting, the
 *  app saying no, its library off the network, or no answer), so a tap never seems to do nothing. Nothing where it may not.
 *  The spinner holds until the album is what plays (the app's "done" comes before the wake, the
 *  browse and the queue), and says so if it never does. */
export function PageAlbumPlay({
  copy,
  from = null,
}: {
  copy: TrackOnCopy;
  /** The track it plays from, by its place on the album (1 the first): the Track tab's, held on a
   *  track (WrittenNotes). Null plays the album. */
  from?: number | null;
}): React.JSX.Element | null {
  const play = useAlbumPlayHere();
  const [heard, setHeard] = useState<AlbumPlayHeard | "asking" | "late" | null>(null);
  const playingAlbum = useStore((s) => s.playState?.metadata?.album ?? null);
  const playingHere = playingIsAlbum(playingAlbum, copy.album.title);
  useEffect(() => {
    if (heard == null || heard === "asking") return;
    if (heard === "done") {
      if (playingHere) {
        setHeard(null);
        return;
      }
      const t = window.setTimeout(() => setHeard("late"), ALBUM_START_MS);
      return () => window.clearTimeout(t);
    }
    const t = window.setTimeout(() => setHeard(null), 4_000);
    return () => window.clearTimeout(t);
  }, [heard, playingHere]);
  if (!play) return null;
  const away = typeof heard === "object" ? (heard?.away ?? null) : null;
  return (
    <div
      className="flex flex-col items-start gap-1.5"
      data-liner-page-play={away != null ? "away" : (heard ?? "ready")}
    >
      <button
        type="button"
        // one tap starts it: the spinner's time takes no second
        disabled={heard === "asking" || heard === "done"}
        onClick={() => {
          setHeard("asking");
          void play(copy.album, from).then(setHeard);
        }}
        className="inline-flex h-11 items-center gap-2 rounded-full bg-accent px-5 text-[14px] font-semibold text-bg motion-safe:active:scale-95"
      >
        {/* the play mark turns while the album is on its way (asked, then started), no words */}
        {heard === "asking" || heard === "done" ? (
          <Loader2 size={16} className="motion-safe:animate-spin" aria-label="Starting the album" />
        ) : (
          <Play size={16} fill="currentColor" />
        )}{" "}
        {from == null ? "Play album" : "Play from this track"}
      </button>
      {(away != null || heard === "refused" || heard === "unheard" || heard === "late") && (
        <span className="text-[12px] text-dim" aria-live="polite">
          {away != null
            ? awayLine([away]).state
            : heard === "refused"
              ? "TastyTunes couldn't play this album."
              : heard === "late"
                ? "The album didn't start."
                : "TastyTunes didn't answer."}
        </span>
      )}
    </div>
  );
}
