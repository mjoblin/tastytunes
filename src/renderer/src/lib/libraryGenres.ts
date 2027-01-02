import { useEffect, useMemo } from "react";
import { create } from "zustand";
import { genreReader } from "@shared/genreReader";
import { genreKey, genresShared, type LibraryGenres } from "@shared/genres";
import type { MediaNode } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { useAlbumPools, useReadyIndexSig } from "@/hooks/useIndexPools";
import { onDisplayPage } from "@/lib/onDisplayPage";
import { openLibraryAtGenre } from "@/display/libraryPlace";

/**
 * THE LIBRARY BY GENRE (0.20.0): the genres MusicBrainz has for the library's albums, which main keeps
 * (lookups/groupGenres), read by the Library's Genre picker in the window and on a second screen, and
 * by the genres in Liner Notes, each of which opens the Library's albums of it. The files' own tags
 * stand beside them everywhere (shared/genres genresTogether).
 */
const NONE: LibraryGenres = {};
const held = create<{ genres: LibraryGenres }>(() => ({ genres: NONE }));

/** The genres held, asked again as what shows them opens and as the library changes: a pass fills
 *  them in quietly, and an ask reads only what is kept. One that fails leaves the last. */
export function useLibraryGenres(): LibraryGenres {
  const on = useStore((s) => s.settings.artistInfo);
  const sig = useReadyIndexSig();
  const genres = held((s) => s.genres);
  useEffect(() => {
    if (!on) return;
    tt.libraryGenres().then(
      (got) => held.setState({ genres: got }),
      () => {},
    );
  }, [on, sig]);
  return on ? genres : NONE;
}

/** The genres of the album or track a surface shows, its album's among a track's; its files' own
 *  until the library is in, or for one the library doesn't hold. */
export function useGenresOf(
  node: MediaNode | null,
  kind: "album" | "track" | null,
): readonly string[] {
  const pools = useAlbumPools(node != null && kind != null);
  const known = useLibraryGenres();
  const read = useMemo(() => genreReader(pools ?? [], known), [pools, known]);
  return useMemo(() => (node && kind ? read[kind](node) : (node?.genre ?? [])), [read, node, kind]);
}

/** What a press on one of an album's genres does: opens the Library at the albums of it; null for
 *  one no other album of the library is of, which leads nowhere. */
export function useGenreDoors(
  genres: readonly string[],
  title: string | null,
  artist: string | null,
): (genre: string) => (() => void) | null {
  const pools = useAlbumPools(genres.length > 0);
  const known = useLibraryGenres();
  const shared = useMemo(
    () => genresShared(genres, { title, artist }, pools?.flatMap((p) => p.albums) ?? [], known),
    [genres, title, artist, pools, known],
  );
  return (genre) => {
    const key = genreKey(genre);
    if (!shared.has(key)) return null;
    return () =>
      onDisplayPage() ? openLibraryAtGenre(key) : useStore.getState().openGenreInLibrary(key);
  };
}
