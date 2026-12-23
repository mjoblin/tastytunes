import type { ArtistTie } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import type { LinerSubject } from "./useLinerSubject";
import { useSettledAsk } from "./useSettledAsk";
import { Asking } from "./Arriving";
import { ArtistTies } from "./ArtistTies";

/**
 * SIMILAR ARTISTS (0.18.0, the Artist tab): who the artist's listeners also play, ListenBrainz's
 * answer by their MusicBrainz id (lookups/similarArtists), asked once the screen has settled and
 * kept a month; the library's first, each an artist card (ArtistTies) holding the screen on them by
 * their id. Nothing with Liner notes off, without an id, or when ListenBrainz doesn't answer.
 */
export function SimilarArtists({
  name,
  subject,
}: {
  name: string;
  subject: LinerSubject;
}): React.JSX.Element | null {
  const notesOn = useStore((s) => s.settings.artistInfo);
  const mbid = subject.artistId ?? null;
  const found = useSettledAsk<ArtistTie[]>(
    "similar-artists",
    subject,
    notesOn ? (mbid ? `${name}\u0000${mbid}` : name) : null,
    () => tt.similarArtists(name, mbid),
  );
  if (found === undefined) return <Asking label="Similar artists" />;
  if (!found?.length) return null;
  return (
    <ArtistTies
      label="Similar artists"
      ties={found}
      attrs={{ "data-liner-similar": found.length }}
      cardAttr="data-liner-similar-artist"
    />
  );
}
