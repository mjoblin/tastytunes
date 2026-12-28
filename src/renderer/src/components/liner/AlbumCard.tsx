import type { AlbumKind, ArtistAlbum } from "@shared/model";
import { useStore, type LinerHold } from "@/store";
import { missingAlbumHold, type MissingAlbumRow } from "./missingHold";
import { albumNodeOf } from "@/lib/mediaRef";

/** One album of a kind, as an album's card names it (this one, the band chart's AlbumPeek);
 *  "other" names none. */
export const KIND_ONE: Record<AlbumKind, string | null> = {
  studio: "Studio album",
  live: "Live album",
  compilation: "Compilation",
  demo: "Demo",
  other: null,
};

/**
 * ONE WAY TO OPEN AN ALBUM OF THE ARTIST'S (0.18.0; the shelf, the run on the Album tab and the
 * band chart's covers alike): a click holds the screen on the album. One in the library by its
 * copy; ONE THE LIBRARY DOESN'T HAVE by its MusicBrainz release group (a stand-in node from what
 * the shelf knows of it: its title, year and cover, and the artist whose albums these are), its page
 * listing its notes, tracks and versions with nothing to play. It had opened a small card instead,
 * its MusicBrainz page a link, and the album's own notes were a click further, outside the app.
 */
export function useAlbumOpen(
  /** Whose albums these are: the artist a missing album is held under. */
  artist: string | null,
  /** Their MusicBrainz id, where their shelf was asked by it: the missing album's page asks by it
   *  too (its discography strip, its artist's name), never the name's best match. */
  artistId: string | null = null,
): (album: ArtistAlbum) => void {
  const setLinerHold = useStore((s) => s.setLinerHold);
  return (album) => setLinerHold(albumHold(album, artist, artistId));
}

/** What Liner Notes holds for an album in a list: its copy in the library, else its release group,
 *  under the artist it is listed as. */
export const albumHold = (
  album: MissingAlbumRow & { copy: ArtistAlbum["copy"] },
  artist: string | null,
  artistId: string | null,
): LinerHold =>
  album.copy ? { album: albumNodeOf(album.copy) } : missingAlbumHold(album, artist, artistId);
