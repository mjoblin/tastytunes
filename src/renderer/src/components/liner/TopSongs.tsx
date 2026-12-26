import { useEffect, useState } from "react";
import type { TopSong } from "@shared/model";
import { tt } from "@/api";
import { useStore, type LinerHold } from "@/store";
import { cx, fmtCount } from "@/lib/format";
import { fromNames, fromNode } from "@/lib/mediaRef";
import { touchSized } from "@/lib/onDisplayPage";
import type { LinerSubject } from "./useLinerSubject";
import { useSettledAsk } from "./useSettledAsk";
import { Asking } from "./Arriving";
import { MoreLine } from "./MoreLine";

/** How many songs show before the rest are opened. */
const FIRST = 5;

/**
 * THE ARTIST'S MOST-PLAYED SONGS (0.20.0, the Artist tab): the ones ListenBrainz's listeners play
 * most, in order, each with how often (lookups/topSongs), five and then the rest. A row holds the
 * screen on its song, on the library's own copy where it has one; a song the library lacks is
 * faint, as an album it lacks is dimmed on the shelf above. Nothing with Liner notes off, without a
 * ListenBrainz token (it answers with one alone), or when it doesn't answer.
 */
export function TopSongs({
  name,
  subject,
}: {
  name: string;
  subject: LinerSubject;
}): React.JSX.Element | null {
  const notesOn = useStore((s) => s.settings.artistInfo);
  const setLinerHold = useStore((s) => s.setLinerHold);
  const mbid = subject.artistId ?? null;
  const songs = useSettledAsk<TopSong[]>(
    "top-songs",
    subject,
    notesOn ? (mbid ? `${name}\u0000${mbid}` : name) : null,
    () => tt.artistTopSongs(name, mbid),
  );
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [name, mbid]);
  if (songs === undefined) return <Asking label="Most-played songs" />;
  if (!songs?.length) return null;
  const shown = open ? songs : songs.slice(0, FIRST);
  const touch = touchSized();
  return (
    <section className="liner-arrives flex flex-col gap-2 pt-2" data-liner-top-songs={songs.length}>
      <div className="flex flex-col gap-1">
        <div className="microlabel text-dim">Most-played songs</div>
        <div className="text-[11.5px] leading-snug text-faint">
          The songs played most on ListenBrainz, and how many times.
        </div>
      </div>
      <ol className="flex flex-col -mx-2">
        {shown.map((s, i) => (
          <li key={`${s.title}|${s.album ?? ""}`}>
            <button
              type="button"
              onClick={() => setLinerHold(songHold(s))}
              aria-label={`${s.title}${s.copy ? ", in your library" : ""}`}
              data-liner-top-song={s.title}
              data-owned={s.copy != null || undefined}
              className={cx(
                "group flex w-full items-baseline gap-3 rounded-md px-2 text-left hover:bg-veil2",
                touch ? "py-2.5" : "py-1.5",
              )}
            >
              <span className="w-5 shrink-0 text-right font-mono text-[11px] text-faint tabular-nums">
                {i + 1}
              </span>
              <span className="flex min-w-0 flex-1 items-baseline gap-2">
                <span
                  className={cx(
                    "min-w-0 shrink truncate text-[13px] transition-colors",
                    s.copy ? "text-ink" : "text-faint group-hover:text-ink",
                  )}
                >
                  {s.title}
                </span>
                {s.album && (
                  <span className="min-w-0 flex-1 truncate text-[12px] text-faint">{s.album}</span>
                )}
              </span>
              <span className="shrink-0 font-mono text-[11px] text-faint tabular-nums">
                {fmtCount(s.plays)}
              </span>
            </button>
          </li>
        ))}
      </ol>
      {songs.length > FIRST && (
        <MoreLine
          open={open}
          onToggle={() => setOpen((o) => !o)}
          more={`Show ${songs.length - FIRST} more`}
          data-liner-top-songs-more
        />
      )}
    </section>
  );
}

/** What a song holds the screen on: the library's copy, else the song by its names. */
const songHold = (s: TopSong): LinerHold => ({
  track: s.copy
    ? fromNode(s.copy)
    : fromNames({ title: s.title, artist: s.artist, album: s.album, durationSecs: s.seconds }),
});
