import {
  albumOfTrack,
  type AppearsOnAlbum,
  libraryArtist,
  type MediaIndexPools,
  type MediaNode,
  trackArtists,
} from "@shared/model";
import { plainKey } from "@shared/keys";
import { copyOf } from "../lookups/artistAlbums";

/**
 * THE ALBUMS OF OTHERS AN ARTIST IS ON (0.20.0): a compilation, a guest's song, a singer's own on
 * their band's record, which the library holds by track and not by album. Liner Notes said an artist
 * was in the library and then showed nothing of theirs, where the Library's own page for them has
 * these songs under "Appears on": the same songs by the same grouping (shared/model libraryArtist),
 * here as the albums they're on, oldest first, each with how many of its tracks are theirs. Made in
 * main because a second screen holds no tracks but the ones it has come to.
 */
export function appearsOn(name: string, pools: readonly MediaIndexPools[]): AppearsOnAlbum[] {
  const theirs = libraryArtist(pools, name);
  if (!theirs) return [];
  const own = plainKey(theirs.name);
  const found = new Map<MediaNode, number>();
  for (const pool of pools) {
    // an album is looked for once, however many of its tracks are theirs: each look reads them all
    const albums = new Map<string, MediaNode | null>();
    for (const t of theirs.tracks) {
      if (t.serverUdn !== pool.udn || !t.album || plainKey(t.albumArtist) === own) continue;
      const on = [t.album, t.albumArtist ?? "", ...trackArtists(t)].join("\u0000");
      const album = albums.has(on) ? albums.get(on) : albumOfTrack(t, pool);
      albums.set(on, album ?? null);
      if (album && plainKey(album.artist) !== own) found.set(album, (found.get(album) ?? 0) + 1);
    }
  }
  const yearIn = (a: MediaNode): number | null => Number(a.year?.slice(0, 4)) || null;
  return [...found]
    .map(([a, tracks]) => ({
      id: `${a.serverUdn ?? ""}|${a.id}`,
      title: a.title,
      year: yearIn(a),
      kind: "other" as const,
      note: null,
      cover: a.artUrl ?? null,
      copy: copyOf(a),
      by: a.artist ?? null,
      tracks,
    }))
    .sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999) || a.title.localeCompare(b.title));
}
