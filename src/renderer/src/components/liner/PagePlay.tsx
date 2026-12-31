import { useEffect, useState } from "react";
import { Check, ListPlus, Loader2, Play } from "lucide-react";
import { playingIsAlbum, type MediaNode, type TrackOnCopy } from "@shared/model";
import { nameKey } from "@shared/keys";
import { useAddHere, usePlayHere, type PlayHeard } from "@/lib/pagePlay";
import { awayLine } from "@/lib/libraryAway";
import { useHeartsHere } from "@/lib/pageHeart";
import { useStore } from "@/store";
import { cx } from "@/lib/format";
import { PageHeart } from "./PageHeart";

/** A second screen's verbs for an album, under its cover: Play where the app lets it start music, and
 *  the heart where it lets it control. Nothing, and no room kept, where it may do neither. */
export function PageAlbumVerbs({ copy }: { copy: TrackOnCopy }): React.JSX.Element | null {
  const playing = useStore((s) =>
    playingIsAlbum(s.playState?.metadata?.album ?? null, copy.album.title),
  );
  const play = usePlayHere();
  const hearts = useHeartsHere();
  if (!play && !hearts) return null;
  return (
    <div className="flex items-start gap-2.5" data-liner-page-verbs>
      <PagePlay of={copy.album} playing={playing} />
      <PageHeart of={copy.album} />
    </div>
  );
}

/** A second screen's Play now, on a track's page (TrackPlay): `jump` goes to it where the queue
 *  this screen was sent has it, and the app adds it, or finds it in the rest of the queue. Add to
 *  queue beside it, for one to hear later. */
export function PageTrackPlay({
  copy,
  jump,
}: {
  copy: TrackOnCopy;
  jump: (() => void) | null;
}): React.JSX.Element {
  const track = copy.tracks[copy.at];
  const playing = useStore((s) => {
    const on = s.playState?.metadata;
    return (
      nameKey(on?.title) === nameKey(track.title) &&
      playingIsAlbum(on?.album ?? null, copy.album.title)
    );
  });
  return (
    <div className="flex flex-wrap items-start gap-2.5">
      <PagePlay of={track} playing={playing} jump={jump} />
      <PageAdd track={track} />
    </div>
  );
}

/** How long "Added" stands, its button resting: the second of two quick taps adds nothing. */
const ADDED_MS = 3_000;
/** And why a press came to nothing. */
const WHY_MS = 4_000;

/** Add to queue, where the app lets this screen start music (lib/pagePlay): the track goes to the end
 *  of the queue, whether or not it is there already, as the window's Add to end of queue has it. It
 *  says "Added" once the queue has it. */
function PageAdd({ track }: { track: MediaNode }): React.JSX.Element | null {
  const add = useAddHere();
  const [heard, setHeard] = useState<PlayHeard | "asking" | "late" | null>(null);
  useEffect(() => {
    if (heard == null || heard === "asking") return;
    const t = window.setTimeout(() => setHeard(null), heard === "done" ? ADDED_MS : WHY_MS);
    return () => window.clearTimeout(t);
  }, [heard]);
  if (!add) return null;
  return (
    <div
      className="flex flex-col items-start gap-1.5"
      data-liner-page-add={typeof heard === "object" && heard ? "away" : (heard ?? "ready")}
    >
      <button
        type="button"
        disabled={heard === "asking" || heard === "done"}
        onClick={() => {
          setHeard("asking");
          void add(track).then(setHeard);
        }}
        className="inline-flex h-11 items-center gap-2 rounded-full bg-panel/70 px-5 text-[14px] text-ink ring-1 ring-edge2 motion-safe:active:scale-95"
      >
        {heard === "asking" ? (
          <Loader2
            size={17}
            className="motion-safe:animate-spin"
            aria-label="Adding to the queue"
          />
        ) : heard === "done" ? (
          <Check size={17} className="text-accent" />
        ) : (
          <ListPlus size={17} />
        )}{" "}
        {/* both words' room kept, so the button never changes its width */}
        <span className="grid" aria-live="polite">
          <span className={cx("col-start-1 row-start-1", heard === "done" && "invisible")}>
            Add to queue
          </span>
          <span className={cx("col-start-1 row-start-1", heard !== "done" && "invisible")}>
            Added
          </span>
        </span>
      </button>
      <WhyNot
        heard={heard}
        refused="TastyTunes couldn't add this track."
        late="The track wasn't added."
      />
    </div>
  );
}

/** Why a press came to nothing, under its button: the app said no, the library is off the network,
 *  nothing came of it, or no answer. */
function WhyNot({
  heard,
  refused,
  late,
}: {
  heard: PlayHeard | "asking" | "late" | null;
  refused: string;
  late: string;
}): React.JSX.Element | null {
  const why =
    typeof heard === "object" && heard
      ? awayLine([heard.away]).state
      : heard === "refused"
        ? refused
        : heard === "late"
          ? late
          : heard === "unheard"
            ? "TastyTunes didn't answer."
            : null;
  if (!why) return null;
  return (
    <span className="text-[12px] text-dim" aria-live="polite">
      {why}
    </span>
  );
}

/** How long a Play the app took waits for its music before it says it didn't start: the streamer's
 *  wake, the server's browse and the queue's write come after the app's "done". */
const START_MS = 30_000;

/** A second screen's Play, where the app lets it start music (lib/pagePlay): an album or a track, a
 *  finger's size, and a line under it saying what came of it (the app saying no, its library off the
 *  network, or no answer), so a tap never seems to do nothing. Nothing where it may not. The spinner
 *  holds until it is what plays (the app's "done" comes before the wake, the browse and the queue),
 *  and says so if it never does. */
function PagePlay({
  of,
  playing,
  jump = null,
}: {
  of: MediaNode;
  /** It is what plays now. */
  playing: boolean;
  jump?: (() => void) | null;
}): React.JSX.Element | null {
  const play = usePlayHere();
  const [heard, setHeard] = useState<PlayHeard | "asking" | "late" | null>(null);
  useEffect(() => {
    if (heard == null || heard === "asking") return;
    if (heard === "done") {
      if (playing) {
        setHeard(null);
        return;
      }
      const t = window.setTimeout(() => setHeard("late"), START_MS);
      return () => window.clearTimeout(t);
    }
    const t = window.setTimeout(() => setHeard(null), WHY_MS);
    return () => window.clearTimeout(t);
  }, [heard, playing]);
  if (!play) return null;
  const what = of.isContainer ? "album" : "track";
  return (
    <div
      className="flex flex-col items-start gap-1.5"
      data-liner-page-play={typeof heard === "object" && heard ? "away" : (heard ?? "ready")}
    >
      <button
        type="button"
        // one tap starts it: the spinner's time takes no second
        disabled={heard === "asking" || heard === "done"}
        onClick={() => {
          if (jump) return jump();
          setHeard("asking");
          void play(of).then(setHeard);
        }}
        className="inline-flex h-11 items-center gap-2 rounded-full bg-accent px-5 text-[14px] font-semibold text-bg motion-safe:active:scale-95"
      >
        {/* the play mark turns while it is on its way (asked, then started), no words */}
        {heard === "asking" || heard === "done" ? (
          <Loader2
            size={16}
            className="motion-safe:animate-spin"
            aria-label={`Starting the ${what}`}
          />
        ) : (
          <Play size={16} fill="currentColor" />
        )}{" "}
        {of.isContainer ? "Play album" : "Play now"}
      </button>
      <WhyNot
        heard={heard}
        refused={`TastyTunes couldn't play this ${what}.`}
        late={`The ${what} didn't start.`}
      />
    </div>
  );
}
