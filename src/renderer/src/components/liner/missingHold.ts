import type { ArtistAlbum, MediaNode } from "@shared/model";
import type { LinerHold } from "@/store";

// AN ALBUM THE LIBRARY DOESN'T HAVE, AS LINER NOTES HOLDS IT (0.18.0): pure, apart from the opener
// (AlbumCard useAlbumOpen), so its shape is tested.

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

/** The hold for an album the library doesn't have: its stand-in node, its release group, and its
 *  artist's MusicBrainz id where their shelf was asked by it. */
export function missingAlbumHold(
  album: ArtistAlbum,
  artist: string | null,
  artistId: string | null,
): LinerHold {
  return {
    album: missingAlbumNode(album, artist),
    group: album.id,
    ...(artistId ? { artistMbid: artistId } : {}),
  };
}
