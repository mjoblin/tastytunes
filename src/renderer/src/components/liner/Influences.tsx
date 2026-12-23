import type { ArtistInfluences } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import type { LinerSubject } from "./useLinerSubject";
import { useSettledAsk } from "./useSettledAsk";
import { Asking } from "./Arriving";
import { ArtistTies } from "./ArtistTies";

/**
 * WHO INFLUENCED THEM, AND WHO THEY INFLUENCED (0.18.0, the Artist tab, from the architecture calls;
 * two sections of their own since the related artists became cards): who the artist names as an
 * influence (their Wikidata entry) and who names them (Wikidata's query service, asked once an
 * artist and kept), each an artist card (ArtistTies) that holds the screen on them, by their
 * MusicBrainz id where Wikidata gives it; the library's first, in main's order. Nothing when
 * Wikidata knows neither.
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
  // by their MusicBrainz id where the screen holds them by it (S338), kept apart from the name's
  const mbid = subject.artistId ?? null;
  const found = useSettledAsk<ArtistInfluences>(
    "influences",
    subject,
    notesOn ? (mbid ? `${name}\u0000${mbid}` : name) : null,
    () => tt.artistInfluences(name, mbid),
  );
  if (found === undefined) return <Asking label="Influenced by" />;
  if (!found || (found.influences.length === 0 && found.followers.length === 0)) return null;
  return (
    <div className="flex flex-col gap-3" data-liner-influences>
      <ArtistTies
        label="Influenced by"
        ties={found.influences}
        attrs={{ "data-liner-influenced-by": found.influences.length }}
        cardAttr="data-liner-influence"
      />
      <ArtistTies
        label="Influenced"
        ties={found.followers}
        attrs={{ "data-liner-followers": found.followers.length }}
        cardAttr="data-liner-influence"
      />
    </div>
  );
}
