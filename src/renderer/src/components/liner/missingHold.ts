import {
  isVariousArtists,
  type AlbumOfGroup,
  type ArtistAlbum,
  type MediaNode,
} from "@shared/model";
import { fromNames } from "@/lib/mediaRef";
import type { LinerHold } from "@/store";
import type { LinerSubject } from "./useLinerSubject";

// AN ALBUM THE LIBRARY DOESN'T HAVE, AS LINER NOTES HOLDS IT (0.18.0): pure, apart from the opener
// (AlbumCard useAlbumOpen), so its shape is tested.

/** What is known of an album the library doesn't have, where it is listed. */
export type MissingAlbumRow = Pick<ArtistAlbum, "id" | "title" | "year" | "cover"> &
  Partial<ArtistAlbum>;

/** A stand-in node for an album the library doesn't have, from the row that lists it. */
export function missingAlbumNode(album: MissingAlbumRow, artist: string | null): MediaNode {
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
  album: MissingAlbumRow,
  artist: string | null,
  artistId: string | null,
): LinerHold {
  return {
    album: missingAlbumNode(album, artist),
    group: album.id,
    ...(artistId ? { artistMbid: artistId } : {}),
  };
}

/** The hold for one of that album's tracks, opened from its page: the song by its names, and the
 *  album with it, so the track's Album tab is the page it was opened from. Null where nobody says
 *  whose it is (a compilation's track with no credit of its own). */
export function missingTrackHold(
  subject: Pick<
    LinerSubject,
    "artist" | "album" | "artUrl" | "group" | "albumArtist" | "artistId" | "year"
  >,
  track: AlbumOfGroup["tracks"][number],
): LinerHold | null {
  const whose = subject.albumArtist ?? { name: subject.artist, mbid: subject.artistId ?? null };
  const artist = track.artist ?? whose.name;
  if (!subject.group || !track.title || !artist || isVariousArtists(artist)) return null;
  const song = fromNames({
    title: track.title,
    artist,
    album: subject.album,
    durationSecs: track.seconds,
  });
  return {
    track: { ...song, artUrl: subject.artUrl },
    from: {
      group: subject.group,
      artist: whose.name,
      artistMbid: whose.mbid,
      year: subject.year,
    },
  };
}
