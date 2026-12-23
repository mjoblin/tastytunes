import { tt } from "@/api";
import { useSettledAsk } from "./useSettledAsk";
import type { LinerSubject } from "./useLinerSubject";

/**
 * WHETHER THE LIBRARY'S ARTIST OF THE NAME IS THE ONE THE ARTIST TAB IS ABOUT (0.18.0-rc.4). The
 * library knows its artists by name; a person held by their MusicBrainz id (a name in credits or a
 * lineup) could have a namesake there. Main measures the name's matched library albums against
 * theirs (lookups/artistAlbums libraryArtistIs): not theirs when those are all someone else's.
 * Held by name, always theirs. Held by id, not until main has answered, so a namesake's albums,
 * connections and plays never show for a moment.
 */
export function useLibraryTheirs(
  subject: LinerSubject,
  name: string | null,
  mbid: string | null,
): boolean {
  const verdict = useSettledAsk(
    "library-artist-is",
    subject,
    mbid && name ? `${name}\u0000${mbid}` : null,
    () => tt.libraryArtistIs(name ?? "", mbid ?? ""),
  );
  return !mbid || (verdict !== undefined && verdict !== "another");
}
