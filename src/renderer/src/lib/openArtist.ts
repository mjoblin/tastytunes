import { libraryArtist, type MediaIndexPools } from "@shared/model";
import { poolsNow } from "@/hooks/useIndexPools";
import { useStore } from "@/store";

/** Whether the library has anything of theirs, an album or a track they play on: what the Artists
 *  lens and an artist's page draw, by a name as another source spells it too (shared/model
 *  libraryArtist). */
export const libraryHas = (pools: readonly MediaIndexPools[], name: string): boolean =>
  libraryArtist(pools, name) != null;

/**
 * WHERE AN ARTIST'S NAME LEADS, everywhere a name can be followed: to their page in the Library
 * where the library has them (decisions/0012), else to their own Liner Notes, the one page the app
 * has for them. An artist heard over AirPlay or a preset and followed from the history, the queue
 * or Now Playing led to a Library page with nothing on it. While a library is being read again its
 * artists can't be told, so the name leads to the Library as it would the moment before.
 */
export async function openArtist(name: string): Promise<void> {
  const pools = await poolsNow().catch(() => null);
  const s = useStore.getState();
  const reading = s.mediaIndex.some((x) => x.state === "building");
  const theirs = pools && libraryArtist(pools, name);
  if (pools == null || reading || theirs) s.openArtistInLibrary(theirs?.name ?? name);
  else s.openLinerNotes({ artist: name });
}
