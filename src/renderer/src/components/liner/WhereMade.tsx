import type { AlbumRecord, TrackOnCopy } from "@shared/model";
import { tt } from "@/api";
import type { LinerSubject } from "./useLinerSubject";
import { useMatchedAsk } from "./useMatchedAsk";

/**
 * WHERE IT WAS MADE (0.18.0, the Album and Track tabs, from the architecture calls): the studios a
 * matched release and its recordings were recorded, mixed and mastered at, as MusicBrainz links
 * them, with when and (on the Album tab, for a place not on every track) which tracks. On the
 * Track tab, the playing track's alone. Main reads it from the release's kept answer
 * (lookups/albumPlaces); nothing shows when MusicBrainz links no place.
 */
export function WhereMade({
  subject,
  copy,
  record,
  track = false,
}: {
  subject: LinerSubject;
  copy: TrackOnCopy | null;
  record: AlbumRecord | null | undefined;
  /** The Track tab's: the playing track's places alone. */
  track?: boolean;
}): React.JSX.Element | null {
  const found = useMatchedAsk(subject, copy, record, tt.albumPlaces);
  if (!found) return null;
  // the playing track's, when the copy's tracks are the release's one for one
  const at = track ? (copy && copy.tracks.length === found.tracks ? copy.at : -1) : null;
  const places =
    at == null ? found.places : at < 0 ? [] : found.places.filter((p) => p.on.includes(at));
  if (places.length === 0) return null;
  return (
    <section className="flex flex-col gap-2 pt-2" data-liner-where-made={places.length}>
      <div className="microlabel text-dim">Where it was made</div>
      <ul className="flex flex-col gap-1.5 text-[13px] leading-snug">
        {places.map((p) => {
          const date = whenWords(p.begin, p.end);
          const some = at == null && p.on.length < found.tracks ? tracksWords(p.on) : null;
          return (
            <li
              key={`${p.role}|${p.place}|${p.begin ?? ""}|${p.end ?? ""}`}
              data-liner-place={p.place}
            >
              <span className="text-dim">{p.role} </span>
              <span className="text-ink">{p.place}</span>
              {p.area && <span className="text-dim">{`, ${p.area}`}</span>}
              {date && <span className="text-dim">{`, ${date}`}</span>}
              {some && <span className="text-faint">{` (${some})`}</span>}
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

/** A MusicBrainz date's month and year in words: "August 1993", "1993". */
function monthYear(d: string): { year: string; month: string | null } {
  const [y, m] = d.split("-");
  return { year: y, month: m ? (MONTHS[Number(m) - 1] ?? null) : null };
}

/** When, in words: "August 1993", "August to September 1993", "1993 to 1994", "August 1993 to
 *  March 1994"; null with no date. */
export function whenWords(begin: string | null, end: string | null): string | null {
  if (!begin && !end) return null;
  const b = begin ? monthYear(begin) : null;
  const e = end ? monthYear(end) : null;
  const one = (x: { year: string; month: string | null }): string =>
    x.month ? `${x.month} ${x.year}` : x.year;
  if (!b) return `until ${one(e!)}`;
  if (!e || (b.year === e.year && b.month === e.month)) return one(b);
  if (b.year === e.year) return b.month && e.month ? `${b.month} to ${e.month} ${b.year}` : b.year;
  return `${one(b)} to ${one(e)}`;
}

/** Tracks by their places as words: "track 7", "tracks 1 to 4 and 7". */
export function tracksWords(on: readonly number[]): string {
  const runs: string[] = [];
  for (let i = 0; i < on.length; i++) {
    let j = i;
    while (j + 1 < on.length && on[j + 1] === on[j] + 1) j++;
    runs.push(
      j > i + 1
        ? `${on[i] + 1} to ${on[j] + 1}`
        : j === i + 1
          ? `${on[i] + 1}, ${on[j] + 1}`
          : `${on[i] + 1}`,
    );
    i = j;
  }
  const words = runs.length > 1 ? `${runs.slice(0, -1).join(", ")} and ${runs.at(-1)}` : runs[0];
  return `${on.length === 1 ? "track" : "tracks"} ${words}`;
}
