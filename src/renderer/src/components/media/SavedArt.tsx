import { type ComponentProps, useMemo, useState } from "react";
import { playAlbum } from "@shared/model";
import { ArtImage } from "@/components/media/ArtImage";
import { artSrc } from "@/lib/artSrc";
import { libraryHasNoArt, useArtByKeys } from "@/lib/artByKey";

type Art = Omit<ComponentProps<typeof ArtImage>, "src" | "onGiveUp">;

/**
 * A picture that was SAVED with what it shows (a favorite, a playlist's track, a play, a preset), whose
 * address may no longer answer: with an `artKey` (playKey, savedArtKey) one missing or given up on is
 * the library's current picture, else its album's as fallbackArt has it, by the key's own artist and
 * album. Fetched at `px`, the size it is drawn. Row-shaped ones draw it through MediaArt.
 */
export function SavedArt({
  src,
  artKey,
  px,
  ...art
}: Art & {
  src: string | null | undefined;
  artKey?: string | null;
  px: number;
}): React.JSX.Element {
  /** The saved picture given up on (a new src tries again), kept with no key to look by too: a
   *  preset's comes once the library is read, after a dead thumbnail has failed. */
  const [gaveUp, setGaveUp] = useState<string | null>(null);
  return artKey && (!src || gaveUp === src) ? (
    <LibraryArt
      {...art}
      artKey={artKey}
      fallbackArt={art.fallbackArt ?? playAlbum(artKey) ?? undefined}
      not={src}
      px={px}
    />
  ) : (
    <ArtImage
      {...art}
      src={artSrc(src, px)}
      onGiveUp={() => setGaveUp(src ?? null)}
      elsewhere={artKey != null || art.fallbackArt != null}
    />
  );
}

/** A saved row's picture from the library (useArtByKeys): mounted only once the saved one is
 *  missing or has failed, so a row whose picture answers subscribes to nothing. One switch per
 *  saved picture: if this one fails too, or there is none, the row's fallbackArt, else the icon. */
function LibraryArt({
  artKey,
  fallbackArt,
  not,
  px,
  ...art
}: Art & {
  artKey: string;
  not: string | null | undefined;
  px: number;
}): React.JSX.Element {
  const keys = useMemo(() => [artKey], [artKey]);
  const url = useArtByKeys(keys)[artKey];
  // looked for elsewhere only once the library has said it has none, and from then on: its answer is
  // forgotten when another row asks, which would take the cover found off again
  const [none, setNone] = useState<string | null>(null);
  if (!url && none !== artKey && libraryHasNoArt(artKey)) setNone(artKey);
  return (
    <ArtImage
      {...art}
      src={url && url !== not ? artSrc(url, px) : null}
      fallbackArt={url || none === artKey ? fallbackArt : undefined}
    />
  );
}
