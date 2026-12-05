import type { AlbumKind, ArtistAlbum, MediaNode } from "@shared/model";
import { useStore } from "@/store";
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
): (album: ArtistAlbum) => void {
  const setLinerHold = useStore((s) => s.setLinerHold);
  return (album) =>
    setLinerHold(
      album.copy
        ? { album: albumNodeOf(album.copy) }
        : { album: missingAlbumNode(album, artist), group: album.id },
    );
}

/** A stand-in node for an album the library doesn't have, from the artist's albums' row. */
export function missingAlbumNode(album: ArtistAlbum, artist: string | null): MediaNode {
  return {
    id: `musicbrainz:${album.id}`,
    parentId: null,
    title: album.title,
    upnpClass: "object.container.album.musicAlbum",
    isContainer: true,
    artUrl: album.cover,
    artist,
    album: null,
    year: album.year != null ? String(album.year) : null,
    trackNumber: null,
    durationSecs: null,
  };
}
