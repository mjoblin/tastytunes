import type { LineageLine, TrackInfo } from "@shared/model";
import { mbIdIn } from "@shared/mbid";
import { tt } from "@/api";
import { useStore } from "@/store";
import { fromNames, fromNode } from "@/lib/mediaRef";
import type { LinerSubject } from "./useLinerSubject";
import { PersonLink } from "./PersonLink";
import { useSettledAsk } from "./useSettledAsk";
import { listed } from "@shared/listed";

/**
 * REMIXES, SAMPLES AND COVERS (0.18.0, Liner Notes step 4), under the track's lyrics: where the
 * recording comes from and where it went, from its links to other recordings (main
 * lookups/lineage: one request by its id when someone looks, kept), and whether it is a cover,
 * from how it performs its song (its notes). A recording with none shows nothing. A title opens its
 * track (0.20.0), the library's copy where there is one, else the song by its names.
 */
export function Lineage({
  info,
  subject,
}: {
  info: TrackInfo;
  /** What the screen shows: asked once it has settled (useSettledAsk). */
  subject: LinerSubject;
}): React.JSX.Element | null {
  const id = mbIdIn(info.musicbrainzUrl, "recording");
  const lines = useSettledAsk<LineageLine[]>("lineage", subject, id, () =>
    id ? tt.trackLineage(id) : Promise.resolve(null),
  );
  const cover = info.performance?.includes("cover")
    ? info.writing.length
      ? `A cover of a song written by ${listed([...new Set(info.writing.map((w) => w.name))])}`
      : "A cover"
    : null;
  if (!cover && !lines?.length) return null;
  return (
    <section className="flex flex-col gap-1 pt-4" data-liner-lineage>
      <div className="microlabel text-dim pb-1">Remixes, samples and covers</div>
      {cover && <div className="text-[13px] text-dim">{cover}</div>}
      {lines?.map((l) => (
        <div
          key={`${l.kind}|${l.recording}`}
          className="text-[13px] text-dim"
          data-lineage={l.kind}
        >
          {LEAD[l.kind]} <SongLink line={l} />
          {/* its artist leads to them where one alone is credited, by their id (PersonLink) */}
          {l.artist && (
            <>
              {" by "}
              <PersonLink name={l.artist} id={l.artistId} className="hover:text-ink" />
            </>
          )}
        </div>
      ))}
    </section>
  );
}

/** A line's song, its title leading to its own Track tab; words alone where nobody says whose it
 *  is, since a title by itself could find another's. */
function SongLink({ line }: { line: LineageLine }): React.JSX.Element {
  const setLinerHold = useStore((s) => s.setLinerHold);
  const { title, artist, copy } = line;
  if (!artist) return <span className="text-ink">{`“${title}”`}</span>;
  return (
    <button
      type="button"
      onClick={() =>
        setLinerHold({
          track: copy
            ? fromNode(copy)
            : fromNames({ title, artist, album: null, durationSecs: null }),
        })
      }
      aria-label={`Liner Notes for ${title}`}
      data-liner-song={title}
      className="text-left text-ink hover:underline decoration-accent/50 underline-offset-2 [-webkit-tap-highlight-color:transparent]"
    >
      {`“${title}”`}
    </button>
  );
}

/** Each kind's words, from the track's side. */
const LEAD: Record<LineageLine["kind"], string> = {
  "remix-of": "A remix of",
  "remixed-as": "Remixed as",
  samples: "Samples",
  "sampled-in": "Sampled in",
  "mashes-up": "Mashes up",
  "mashed-up-in": "Mashed up in",
};
