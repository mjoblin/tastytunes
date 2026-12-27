import { useEffect, useState } from "react";
import type { AlbumKind, MediaNode } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { Lru } from "@/lib/lru";

type Kinds = Readonly<Record<string, AlbumKind>>;
const NONE: Kinds = {};
/** The last answers, by artist: a return to the page is drawn as it was left. */
const held = new Lru<string, Kinds>(200);

/**
 * WHAT KIND EACH OF THE ARTIST'S ALBUMS IS (0.20.0), by its copy's key, for the artist page's split
 * (lensShared albumRuns): what main already knows, nothing asked of anyone. Undefined for the moment
 * the first answer takes, so the page never draws one list and then moves it into three; an answer
 * that fails is no kinds, the one list.
 */
export function useAlbumKinds(name: string, albums: readonly MediaNode[]): Kinds | undefined {
  const on = useStore((s) => s.settings.artistInfo);
  const [got, setGot] = useState<{ name: string; kinds: Kinds } | null>(null);
  useEffect(() => {
    if (!on || albums.length === 0) return;
    let current = true;
    const settle = (kinds: Kinds): void => {
      held.set(name, kinds);
      if (current) setGot({ name, kinds });
    };
    tt.albumKinds(
      name,
      albums.flatMap((a) => (a.copy ? [a.copy.key] : [])),
    ).then(settle, () => settle(held.peek(name) ?? NONE));
    return () => {
      current = false;
    };
  }, [on, name, albums]);
  if (!on) return NONE;
  return got?.name === name ? got.kinds : held.peek(name);
}
