import type { LineageLine, TrackInfo } from "@shared/model";
import { mbIdIn } from "@shared/mbid";
import { tt } from "@/api";
import type { LinerSubject } from "./useLinerSubject";
import { PersonLink } from "./PersonLink";
import { useSettledAsk } from "./useSettledAsk";

/**
 * REMIXES, SAMPLES AND COVERS (0.18.0, Liner Notes step 4), under the track's credits: where the
 * recording comes from and where it went, from its links to other recordings (main
 * lookups/lineage: one request by its id when someone looks, kept), and whether it is a cover,
 * from how it performs its song (its notes). A recording with none shows nothing.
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
      ? `A cover of a song written by ${names(info.writing.map((w) => w.name))}`
      : "A cover"
    : null;
  if (!cover && !lines?.length) return null;
  return (
    <section className="flex flex-col gap-1 pt-1" data-liner-lineage>
      <div className="microlabel text-dim pb-1">Remixes, samples and covers</div>
      {cover && <div className="text-[13px] text-dim">{cover}</div>}
      {lines?.map((l) => (
        <div
          key={`${l.kind}|${l.recording}`}
          className="text-[13px] text-dim"
          data-lineage={l.kind}
        >
          {LEAD[l.kind]} <span className="text-ink">{`“${l.title}”`}</span>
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

/** Each kind's words, from the track's side. */
const LEAD: Record<LineageLine["kind"], string> = {
  "remix-of": "A remix of",
  "remixed-as": "Remixed as",
  samples: "Samples",
  "sampled-in": "Sampled in",
  "mashes-up": "Mashes up",
  "mashed-up-in": "Mashed up in",
};

/** "A", "A and B", "A, B and C": distinct names in order. */
function names(all: readonly string[]): string {
  const list = [...new Set(all)];
  return list.length <= 1
    ? (list[0] ?? "")
    : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}
