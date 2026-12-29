import { useMemo, useRef } from "react";
import { favoriteKey, favoritesOutside, type Favorite } from "@shared/model";
import { useIndexPools } from "@/hooks/useIndexPools";
import { useStore } from "@/store";

const NONE: ReadonlySet<string> = new Set();

/**
 * Whether a favorite is in no library (shared/model favoritesOutside), for the window's lists of
 * them: such a one can't be played, so its row says so and offers no Play. While a library is being
 * read again the last answer stands, or the rows would light and dim each time one is.
 */
export function useFavoritesOutside(favorites: readonly Favorite[]): (f: Favorite) => boolean {
  const libraries = useStore((s) => s.mediaIndex);
  const pools = useIndexPools(favorites.some((f) => f.kind !== "station"));
  const known = useMemo(
    () => pools && favoritesOutside(favorites, pools, libraries),
    [favorites, pools, libraries],
  );
  const last = useRef(NONE);
  if (known) last.current = known;
  const outside = last.current;
  return (f) => outside.has(favoriteKey(f));
}
