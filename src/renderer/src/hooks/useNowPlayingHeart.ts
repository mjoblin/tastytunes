import { favoriteContentKey, favoriteKey } from "@shared/model";
import { playingHeart } from "@shared/playingHeart";
import { tt } from "@/api";
import { useStore } from "@/store";
import { cachedPools, useIndexPools } from "@/hooks/useIndexPools";
import { heartOfItem, toggleFavorite } from "@/lib/favorites";

/** A heart that can't be told yet: its place kept, nothing drawn, and no press taken. */
export const HEART_UNTOLD = "invisible";

export interface NowPlayingHeart {
  /** Already a favorite — the filled state. */
  active: boolean;
  /** There is something hearteable at all; otherwise don't offer the control. */
  available: boolean;
  /** Whether this copy is the favorite can be told. Not for the moment after a launch before the
   *  library's other copies are read, while a favorite of the same name is another copy's or this
   *  one's: the heart keeps its place unseen (HEART_UNTOLD), rather than say one and then the other. */
  told: boolean;
  toggle(): void;
}

/**
 * Content-only favoriting of whatever is playing, shared by every surface that
 * shows a now-playing heart (the Now Playing screen, the playback bar, the tray
 * panel). What may be hearted is shared/playingHeart's one rule, a second
 * screen's too; the window's own part is its undo (toggleFavorite) and the
 * station it last started (`lastStation`).
 */
export function useNowPlayingHeart(): NowPlayingHeart {
  const playState = useStore((s) => s.playState);
  const nowPlaying = useStore((s) => s.nowPlaying);
  const favorites = useStore((s) => s.favorites);
  const lastStation = useStore((s) => s.lastStation);

  const heart = playingHeart({
    playState,
    nowPlaying,
    favorites,
    started: lastStation,
    carried: (item) => heartOfItem(item, favorites),
  });
  // which copy a heart is on is told by the library's other copies: read here when this track has
  // a favorite to tell apart, or another copy's lit it until a screen that reads them was opened
  const asked = heart?.kind === "track" ? favoriteContentKey(heart.make) : null;
  const among =
    asked != null && favorites.some((f) => f.kind !== "station" && favoriteContentKey(f) === asked);
  const pools = useIndexPools(among);

  return {
    active: heart?.favorite != null,
    available: heart != null,
    told: !among || (pools ?? cachedPools()) != null,
    toggle(): void {
      if (heart?.kind === "track") void toggleFavorite(heart.make);
      else if (heart?.favorite) void tt.favoriteRemove(favoriteKey(heart.favorite));
      else if (heart?.make) void tt.favoriteAdd({ ...heart.make, addedAt: Date.now() });
    },
  };
}
