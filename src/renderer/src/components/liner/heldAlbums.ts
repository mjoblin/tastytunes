import { useMemo } from "react";
import type { ArtistAlbum, MediaNode } from "@shared/model";
import { plainKey } from "@shared/keys";
import { albumCoreKey } from "@shared/songNotes";
import type { LibraryShelf } from "@shared/pageLibrary";
import { useAlbumPools } from "@/hooks/useIndexPools";

const yearIn = (a: MediaNode): number | null => Number(a.year?.slice(0, 4)) || null;

/** The library's albums under an artist's name, oldest first, every server's copies of each. An
 *  album is theirs by its album artist. */
export function albumsUnder(
  name: string,
  shelves: readonly Pick<LibraryShelf, "albums">[] | null,
): MediaNode[] {
  const want = plainKey(name);
  const theirs = (shelves ?? []).flatMap((s) =>
    s.albums.filter((a) => plainKey(a.artist) === want),
  );
  return theirs.sort(
    (a, b) => (yearIn(a) ?? 9999) - (yearIn(b) ?? 9999) || a.title.localeCompare(b.title),
  );
}

/**
 * THE LIBRARY'S OWN ALBUMS, AS THE DISCOGRAPHY DRAWS THEM (0.20.0), to stand in it while
 * MusicBrainz is asked for the rest: one of each title, as the discography shows one, by what the
 * library says of it. Each is known by its copy, so the same cover stays where it is when the
 * whole discography lands (ArtistRun cellKey). Its kind isn't known yet, and isn't said.
 */
export function asDiscography(albums: readonly MediaNode[]): ArtistAlbum[] {
  const titles = new Set<string>();
  return albums.flatMap((a) => {
    const title = albumCoreKey(a.title);
    if (!a.serverUdn || titles.has(title)) return [];
    titles.add(title);
    return [asListed(a)];
  });
}

/** One of the library's albums as an artist's albums are drawn (ArtistRun Covers), by its copy. */
export const asListed = (a: MediaNode): ArtistAlbum => ({
  id: `${a.serverUdn ?? ""}|${a.id}`,
  title: a.title,
  year: yearIn(a),
  kind: "other",
  note: null,
  cover: a.artUrl ?? null,
  copy: {
    serverUdn: a.serverUdn ?? "",
    id: a.id,
    title: a.title,
    artist: a.artist ?? null,
    artUrl: a.artUrl ?? null,
  },
});

const NONE: ArtistAlbum[] = [];

/** The same, for the artist of `name`; none for no name. */
export function useHeldAlbums(name: string | null): ArtistAlbum[] {
  const pools = useAlbumPools(name != null);
  return useMemo(() => (name ? asDiscography(albumsUnder(name, pools)) : NONE), [name, pools]);
}
