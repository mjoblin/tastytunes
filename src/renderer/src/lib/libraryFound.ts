import { useEffect, useMemo, useState } from "react";
import { findInLibrary, type LibraryFound, searchedOf } from "@shared/libraryFind";
import { useIndexPools } from "@/hooks/useIndexPools";
import { pageShelves } from "@/lib/pageLibrary";

const NOTHING: LibraryFound = { artists: [], albums: [], tracks: [] };
/** A second screen asks once the typing pauses this long. */
const TYPED_MS = 120;
/** A failed ask is made again after this long. */
const AGAIN_MS = 3_000;

/**
 * WHAT TYPED WORDS FIND IN THE LIBRARY (shared/libraryFind), `max` of each kind: found here in the
 * window, which holds every library, and by the app for a second screen, which doesn't (0.20.0). The
 * last answer stands while the next is on its way; null until there is one.
 */
export function useLibraryFound(typed: string, max = 5): LibraryFound | null {
  const words = typed.trim();
  const pools = useIndexPools(words.length > 0);
  const inWindow = useMemo(
    () => (pools ? findInLibrary(searchedOf(pools), words, max) : null),
    [pools, words, max],
  );
  const page = pageShelves();
  const [got, setGot] = useState<LibraryFound | null>(null);
  useEffect(() => {
    if (!page || !words) return;
    let stale = false;
    let t: ReturnType<typeof setTimeout>;
    const ask = (): void => {
      page.reads.libraryFind(words, max).then(
        (found) => {
          if (!stale) setGot(found);
        },
        () => {
          if (!stale) t = setTimeout(ask, AGAIN_MS);
        },
      );
    };
    t = setTimeout(ask, TYPED_MS);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [page, words, max]);
  if (!words) return NOTHING;
  return page ? got : inWindow;
}
