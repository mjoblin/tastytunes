import type { AlbumOfGroup, TrackOnCopy } from "@shared/model";
import { tt } from "@/api";
import { listHeading } from "@/components/chrome/Chrome";
import { fmtTime } from "@/lib/format";
import { useStore } from "@/store";
import { missingTrackHold } from "./missingHold";
import type { LinerSubject } from "./useLinerSubject";
import { useSettledAsk } from "./useSettledAsk";
import { Asking } from "./Arriving";

/**
 * AN ALBUM THE LIBRARY DOESN'T HAVE (0.18.0, Liner Notes: a cover of the artist's missing albums
 * opens its page): what MusicBrainz lists of it, asked once by its release group (the shelf's own
 * id) for the whole page (useMissingAlbum, in Liner Notes' Pages): the head's line and booklet,
 * the credits, places and versions, and here its tracks. Nothing to play, measure or count:
 * those are a copy's. undefined while asked, null when there is nothing to ask or nothing came.
 */
export function useMissingAlbum(
  subject: LinerSubject,
  copy: TrackOnCopy | null,
): AlbumOfGroup | null | undefined {
  const group = subject.group && !copy ? subject.group : null;
  return useSettledAsk<AlbumOfGroup>("album-of-group", subject, group, () =>
    tt.albumOfGroup(group ?? ""),
  );
}

/** Its tracks, or where they will be. */
export function MissingAlbum({
  subject,
  found,
}: {
  subject: LinerSubject;
  found: AlbumOfGroup | null | undefined;
}): React.JSX.Element | null {
  if (found === undefined) return <Asking label="Tracks" />;
  if (!found) return null;
  return <MissingTracks subject={subject} tracks={found.tracks} />;
}

/** Its tracks, by disc where there are several: the number, the title, the length. A row opens its
 *  track (0.20.0), as a library album's does. */
function MissingTracks({
  subject,
  tracks,
}: {
  subject: LinerSubject;
  tracks: AlbumOfGroup["tracks"];
}): React.JSX.Element | null {
  const setLinerHold = useStore((s) => s.setLinerHold);
  if (tracks.length === 0) return null;
  const discs = [...new Set(tracks.map((t) => t.disc))];
  return (
    <section
      className="liner-arrives flex flex-col gap-2 pt-2"
      data-liner-missing-tracks={tracks.length}
    >
      {/* several discs: each one's heading says what its rows are, so none stands over the first */}
      {discs.length < 2 && <div className="microlabel text-dim">Tracks</div>}
      {discs.map((d, at) => (
        <div key={d} className="flex flex-col">
          {discs.length > 1 && (
            <div className={listHeading(at === 0 ? "none" : "disc")} data-disc-divider>
              Disc {d}
            </div>
          )}
          <ol className="-mx-2 flex flex-col">
            {tracks
              .filter((t) => t.disc === d)
              .map((t, i) => {
                const hold = missingTrackHold(subject, t);
                return (
                  <li key={`${d}|${t.number}|${i}`}>
                    <button
                      type="button"
                      disabled={!hold}
                      onClick={() => setLinerHold(hold)}
                      aria-label={`Liner Notes for ${t.title}`}
                      data-liner-missing-track={i}
                      className="flex w-full items-baseline gap-3 rounded-md px-2 py-1.5 text-left text-[13px] leading-snug enabled:hover:bg-veil2"
                    >
                      <span className="w-6 shrink-0 text-right font-mono text-[11px] text-faint tabular-nums">
                        {t.number}
                      </span>
                      <span className="min-w-0 flex-1 text-ink">{t.title}</span>
                      {t.seconds != null && (
                        <span className="shrink-0 font-mono text-[11px] text-faint tabular-nums">
                          {fmtTime(t.seconds)}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
          </ol>
        </div>
      ))}
    </section>
  );
}
