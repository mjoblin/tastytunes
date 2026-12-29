import type { AlbumInfo, AlbumTie, ArtistInfo } from "@shared/model";
import { albumHonors, albumRating } from "@shared/albumLists";
import { artistNotes } from "@shared/artistNotes";
import { albumKind, albumLabel, albumNeighbors } from "@shared/albumNotes";

/**
 * AN ARTIST'S AND AN ALBUM'S NOTES AS A RECORD (0.17.0-rc.5): one home for the shape the export's
 * artist_notes and album_notes and the agents' get_artist_info and get_album_info share, with the
 * facts the Artist and Album tabs show (shared/artistNotes, shared/albumNotes). A fact that isn't
 * known is null, a list empty.
 */
export function artistNotesOut(a: ArtistInfo): Record<string, unknown> {
  const n = artistNotes(a);
  return {
    name: a.name,
    summary: a.summary,
    facts: {
      kind: n.kind,
      formed: n.formed,
      dissolved: n.dissolved,
      formed_in: n.formedIn,
      members: n.members,
      born: n.born,
      died: n.died,
      birthplace: n.birthplace,
    },
    wikipedia: a.wikipediaUrl,
    musicbrainz: a.musicbrainzUrl,
    website: n.website,
    bandcamp: n.bandcamp,
  };
}

/** How a related album is tied to this one, in an export's words. */
const TIE: Record<AlbumTie, string> = {
  cover: "covers this album",
  remix: "remixes this album",
  live: "a live performance of this album",
  collection: "includes this album",
  original: "the album this one is a version of",
  within: "included in this album",
};

/** `ratings`: whether the listener wants ratings shown (Settings › Connections › Album ratings). */
export function albumNotesOut(a: AlbumInfo, ratings = true): Record<string, unknown> {
  const { before, after } = albumNeighbors(a);
  const rating = ratings ? albumRating(a) : null;
  return {
    title: a.title,
    year: a.year,
    type: albumKind(a),
    label: albumLabel(a),
    genres: a.genres,
    credits: a.credits,
    summary: a.summary,
    previous_album: before,
    next_album: after,
    // MusicBrainz's readers' average of five, once enough gave one
    rating: rating && { stars: rating.stars, votes: rating.votes },
    lists_and_awards: albumHonors(a).map((h) => ({
      title: h.title,
      by: h.by || null,
      standing: h.standing,
    })),
    related_albums: (a.related ?? []).map((r) => ({
      title: r.title,
      artist: r.artist,
      year: r.year,
      relation: TIE[r.how],
    })),
    wikipedia: a.wikipediaUrl,
    musicbrainz: a.musicbrainzUrl,
  };
}
