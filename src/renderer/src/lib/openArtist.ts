import { artistGroups, type MediaIndexPools } from "@shared/model";
import { nameKey } from "@shared/keys";
import { poolsNow } from "@/hooks/useIndexPools";
import { useStore } from "@/store";

/** Whether the library has anything of theirs, an album or a track they play on: what the Artists
 *  lens and an artist's page draw (shared/model artistGroups, the one grouping). */
export function libraryHas(pools: readonly MediaIndexPools[], name: string): boolean {
  const theirs = artistGroups(pools).get(nameKey(name));
  return theirs != null && (theirs.albums.length > 0 || theirs.tracks.length > 0);
}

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
  if (pools == null || reading || libraryHas(pools, name)) s.openArtistInLibrary(name);
  else s.openLinerNotes({ artist: name });
}
