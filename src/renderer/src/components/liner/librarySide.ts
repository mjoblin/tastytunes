import { useEffect, useState } from "react";
import type { ArtistAlbum } from "@shared/model";

/** Which of an artist's albums the shelf shows: all of them, or those the library has. */
export type LibrarySide = "all" | "mine";

/** Whether there is a choice to make: the library has some of them, and not all. */
export const splitByLibrary = (albums: readonly ArtistAlbum[]): boolean =>
  albums.some((a) => a.copy != null) && albums.some((a) => a.copy == null);

/** The artist whose shelf was last narrowed to the library's, so opening one of those albums and
 *  coming back finds it as it was left. */
let narrowed: string | null = null;

/**
 * THE SHELF'S SIDE (0.20.0): all of an artist's albums at first, for every artist, so none ever seem
 * to be missing; narrowed to the library's, it stays so for that artist until another's albums show.
 */
export function useLibrarySide(artist: string): [LibrarySide, (side: LibrarySide) => void] {
  const [mine, setMine] = useState<string | null>(narrowed);
  useEffect(() => {
    if (narrowed !== artist) narrowed = null;
  }, [artist]);
  return [
    mine === artist && narrowed === artist ? "mine" : "all",
    (side) => {
      narrowed = side === "mine" ? artist : null;
      setMine(narrowed);
    },
  ];
}
