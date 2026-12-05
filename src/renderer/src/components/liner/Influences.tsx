import { Fragment } from "react";
import type { ArtistInfluences } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import type { LinerSubject } from "./useLinerSubject";
import { useSettledAsk } from "./useSettledAsk";
import { Asking } from "./Arriving";

/**
 * INFLUENCES AND FOLLOWERS (0.18.0, the Artist tab, from the architecture calls): who the artist
 * names as an influence (their Wikidata entry) and who names them (Wikidata's query service, asked
 * once an artist and kept), the ones your library has first and each a way to hold the screen on
 * them; a long list of followers cut to a few with how many more. Nothing when Wikidata knows
 * neither.
 */
export function Influences({
  name,
  subject,
}: {
  name: string;
  /** What the screen shows: asked once it has settled (useSettledAsk). */
  subject: LinerSubject;
}): React.JSX.Element | null {
  const notesOn = useStore((s) => s.settings.artistInfo);
  const setLinerHold = useStore((s) => s.setLinerHold);
  // by their MusicBrainz id where the screen holds them by it (S338), kept apart from the name's
  const mbid = subject.artistId ?? null;
  const found = useSettledAsk<ArtistInfluences>(
    "influences",
    subject,
    notesOn ? (mbid ? `${name}\u0000${mbid}` : name) : null,
    () => tt.artistInfluences(name, mbid),
  );
  if (found === undefined) return <Asking label="Influences" />;
  if (!found || (found.influences.length === 0 && found.followers.length === 0)) return null;
  const names = (list: ArtistInfluences["influences"], cap: number): React.JSX.Element => {
    const ordered = [...list.filter((p) => p.inLibrary), ...list.filter((p) => !p.inLibrary)];
    const shown = ordered.slice(0, cap);
    const more = ordered.length - shown.length;
    return (
      <>
        {shown.map((p, i) => (
          <Fragment key={p.qid}>
            {i > 0 && ", "}
            {p.inLibrary ? (
              <button
                type="button"
                onClick={() => setLinerHold({ artist: p.name })}
                className="text-ink underline decoration-edge2 underline-offset-[3px] hover:decoration-accent"
                data-liner-influence={p.name}
              >
                {p.name}
              </button>
            ) : (
              <span className="text-ink">{p.name}</span>
            )}
          </Fragment>
        ))}
        {more > 0 && <span className="text-dim">{`, and ${more} more`}</span>}
      </>
    );
  };
  return (
    <section className="liner-arrives flex flex-col gap-2 pt-2" data-liner-influences>
      <div className="microlabel text-dim">Influences</div>
      {found.influences.length > 0 && (
        <p className="text-[13px] leading-relaxed" data-liner-influenced-by>
          <span className="text-dim">Influenced by </span>
          {names(found.influences, 16)}
        </p>
      )}
      {found.followers.length > 0 && (
        <p className="text-[13px] leading-relaxed" data-liner-followers>
          <span className="text-dim">Named as an influence by </span>
          {names(found.followers, 12)}
        </p>
      )}
    </section>
  );
}
