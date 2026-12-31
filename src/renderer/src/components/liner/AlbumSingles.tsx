import { trackPosition, type AlbumSingle, type TrackOnCopy } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { copyId } from "@/lib/albumIdentity";
import { fromNode } from "@/lib/mediaRef";
import type { LinerSubject } from "./useLinerSubject";
import { releaseRefOf } from "./useLinerRecord";
import { useSettledAsk } from "./useSettledAsk";
import { Asking } from "./Arriving";

/**
 * THE SINGLES FROM IT (0.18.0, the Album tab, from the architecture calls): which of the album's
 * tracks came out as singles, and when, from the artist's singles as MusicBrainz lists them
 * (lookups/artistAlbums albumSingles: one request an artist, kept). Asked once a copy; nothing
 * when none of its tracks was a single, or with Liner notes off. A row opens its track, as the
 * album's track list does (0.20.0).
 */
export function AlbumSingles({
  subject,
  copy,
}: {
  subject: LinerSubject;
  copy: TrackOnCopy | null;
}): React.JSX.Element | null {
  const notesOn = useStore((s) => s.settings.artistInfo);
  const setLinerHold = useStore((s) => s.setLinerHold);
  const key = notesOn ? copyId(copy) : null;
  // asked once the album has settled (useSettledAsk), so a skip through albums asks nothing
  const singles = useSettledAsk<AlbumSingle[]>("album-singles", subject, key, () => {
    const ref = releaseRefOf(subject, copy);
    return ref ? tt.albumSingles(ref) : Promise.resolve(null);
  });
  if (!copy) return null;
  if (singles === undefined) return <Asking label="Singles" />;
  if (!singles?.length) return null;
  return (
    <section className="liner-arrives flex flex-col gap-2 pt-2" data-liner-singles={singles.length}>
      <div className="microlabel text-dim">Singles</div>
      <ul className="flex flex-col text-[13px]">
        {singles.map((s) => {
          const track = copy.tracks[s.track];
          return (
            <li key={`${s.title}|${s.date ?? ""}`} data-liner-single={s.title}>
              <button
                type="button"
                disabled={!track}
                onClick={() => setLinerHold({ track: fromNode(track) })}
                aria-label={`Liner Notes for ${s.title}`}
                className="flex w-full items-baseline gap-3 rounded-md px-2 py-1.5 text-left enabled:hover:bg-veil2"
              >
                <span className="w-5 shrink-0 text-right font-mono text-[11px] text-faint tabular-nums">
                  {track ? (trackPosition(track) ?? s.track + 1) : s.track + 1}
                </span>
                <span className="min-w-0 truncate text-ink">{s.title}</span>
                {s.date && <span className="shrink-0 text-dim">{dateWords(s.date)}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** A MusicBrainz date as words: "September 1994", "1994". */
function dateWords(date: string): string {
  const [y, m] = date.split("-");
  const month = m ? MONTHS[Number(m) - 1] : null;
  return month ? `${month} ${y}` : y;
}
