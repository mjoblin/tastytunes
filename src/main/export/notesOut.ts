import type { AlbumInfo, ArtistInfo } from "@shared/model";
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

export function albumNotesOut(a: AlbumInfo): Record<string, unknown> {
  const { before, after } = albumNeighbors(a);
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
    wikipedia: a.wikipediaUrl,
    musicbrainz: a.musicbrainzUrl,
  };
}
