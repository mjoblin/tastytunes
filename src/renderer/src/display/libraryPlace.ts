import { create } from "zustand";
import { nameKey } from "@shared/keys";
import type { MediaNode, TrackOnCopy } from "@shared/model";
import type { LinerSubject } from "@/components/liner/useLinerSubject";
import { openOnOutNow } from "@/lib/newReleases";
import { useStore, type LinerTab } from "@/store";

/**
 * A PLACE IN A SECOND SCREEN'S LIBRARY (0.20.0): the artist, the album or the track to scroll to, in
 * that view of it. Its Library had no way to the music playing but a search, and Liner Notes none to
 * the Library at all. The Library's target scrolls to what plays, as the list's do (PageList), and
 * the Library button on Liner Notes opens it at what its tab shows; both name the place here.
 */
export type LibraryPlace =
  /** The names to look for, the first that has a card: a track's own artist, then its album's. */
  { tab: "artists"; keys: string[] } | { tab: "albums" | "tracks"; node: MediaNode };

/** Where a tab's subject is: its track or its album where the library has a copy, else its artist;
 *  null with no one named. */
export function placeOf(
  tab: LinerTab,
  subject: Pick<LinerSubject, "artist"> | null,
  copy: TrackOnCopy | null,
): LibraryPlace | null {
  if (copy && tab === "album") return { tab: "albums", node: copy.album };
  const track = tab === "track" ? copy?.tracks[copy.at] : undefined;
  if (track) return { tab: "tracks", node: track };
  const names = [subject?.artist, copy?.album.albumArtist, copy?.album.artist];
  const keys = [...new Set(names.flatMap((n) => (n?.trim() ? [nameKey(n)] : [])))];
  return keys.length > 0 ? { tab: "artists", keys } : null;
}

/** The first of a place's artists that is in the list, by its index; -1 with none of them. */
export function artistAt(artists: ReadonlyArray<{ key: string }>, keys: readonly string[]): number {
  for (const k of keys) {
    const at = artists.findIndex((a) => a.key === k);
    if (at >= 0) return at;
  }
  return -1;
}

/** Whether two nodes are one album or track: its library and its id there. */
export const sameNode = (a: MediaNode, b: MediaNode): boolean =>
  a.id === b.id && (a.serverUdn ?? null) === (b.serverUdn ?? null);

/** What Liner Notes asked for, until the Library has taken it: a place, or the albums of a genre (its
 *  key, shared/genres). */
type Asked = LibraryPlace | { genre: string };
const asked = create<{ place: Asked | null }>(() => ({ place: null }));
export const useAskedPlace = (): Asked | null => asked((s) => s.place);
export const takeAskedPlace = (): void => asked.setState({ place: null });

/** Opens the Library at the albums of a genre. */
export const openLibraryAtGenre = (genre: string): void => openLibraryAt({ genre });

/** Opens the Library at a place; with none, as it was left. */
export function openLibraryAt(place: Asked | null): void {
  openOnOutNow();
  asked.setState({ place });
  useStore.getState().setScreen("library");
}
