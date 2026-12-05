import { useMemo } from "react";
import type { MediaIndexPools } from "@shared/model";
import { nameKey } from "@shared/keys";
import { useStore } from "@/store";
import { useIndexPools } from "@/hooks/useIndexPools";
import { onDisplayPage } from "@/lib/onDisplayPage";
import { openArtistInLibrary } from "@/lib/mediaActions";

/** The artists the library's albums are by, as keys, made once a set of pools. */
const keysOf = new WeakMap<readonly MediaIndexPools[], Set<string>>();
function artistKeys(pools: readonly MediaIndexPools[]): Set<string> {
  let keys = keysOf.get(pools);
  if (!keys) {
    keys = new Set<string>();
    for (const p of pools) {
      for (const a of p.albums) {
        const by = a.albumArtist ?? a.artist;
        if (by) keys.add(nameKey(by));
      }
      for (const a of p.artists) keys.add(nameKey(a.title));
    }
    keysOf.set(pools, keys);
  }
  return keys;
}

/**
 * WHERE AN ARTIST'S NAME LEADS FROM LINER NOTES (0.18.0): to their page in the Library where the
 * library has them (decisions/0012: an artist's name opens their page), else to their own Liner
 * Notes, the one page the app has for them (an artist reached from another's influences, or from an
 * album the library lacks, led to a Library with nothing of theirs). On a second screen, which has
 * no artist pages of its own, always their Liner Notes.
 */
export function useArtistGo(): {
  /** Leads to the artist's page: the Library's, else their Liner Notes; by their id where it's
   *  known (always their Liner Notes then: a Library page by the name could be a namesake's). */
  go(name: string, mbid?: string | null): void;
  /** Whether the library has a page for them (never on a second screen). */
  has(name: string): boolean;
} {
  const page = onDisplayPage();
  const pools = useIndexPools(!page);
  const setLinerHold = useStore((s) => s.setLinerHold);
  const keys = useMemo(() => (pools ? artistKeys(pools) : null), [pools]);
  const has = (name: string): boolean => !page && keys?.has(nameKey(name)) === true;
  return {
    has,
    go: (name, mbid) =>
      mbid
        ? setLinerHold({ artist: name, mbid })
        : has(name)
          ? openArtistInLibrary(name)
          : setLinerHold({ artist: name }),
  };
}
