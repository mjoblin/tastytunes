import type { ArtistTie, TrackInfo } from "@shared/model";
import { mbIdIn } from "@shared/mbid";
import { tt } from "@/api";
import type { LinerSubject } from "./useLinerSubject";
import { useSettledAsk } from "./useSettledAsk";
import { ArtistTies } from "./ArtistTies";

/**
 * WHO COVERED THE SONG (0.19.0), under the track's remixes and samples: the artists MusicBrainz
 * lists a cover of it by (main lookups/covers), the library's first and then the best known, each
 * an artist card (ArtistTies) holding the screen on them. Most songs have none, so nothing says it
 * is being asked.
 */
export function CoveredBy({
  info,
  subject,
}: {
  info: TrackInfo;
  /** What the screen shows: asked once it has settled (useSettledAsk). */
  subject: LinerSubject;
}): React.JSX.Element | null {
  const id = mbIdIn(info.musicbrainzUrl, "recording");
  const found = useSettledAsk<ArtistTie[]>("song-covers", subject, id, () =>
    id ? tt.songCovers(id) : Promise.resolve(null),
  );
  if (!found?.length) return null;
  return (
    <ArtistTies
      // a cover's own page names the others who did
      label={info.performance?.includes("cover") ? "Also covered by" : "Covered by"}
      ties={found}
      attrs={{ "data-liner-covered-by": found.length }}
      cardAttr="data-liner-cover-artist"
    />
  );
}
