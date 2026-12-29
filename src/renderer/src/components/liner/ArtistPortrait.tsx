import { useMemo } from "react";
import { UserRound } from "lucide-react";
import { useArtistChoice, useArtistPictureAnswer, usePhotoLookup } from "@/lib/artistPictures";
import { useAlbumPools } from "@/hooks/useIndexPools";
import { onDisplayPage } from "@/lib/onDisplayPage";
import { useArtistPictureMenu } from "@/components/library/ArtistPictureMenu";
import { cx } from "@/lib/format";
import { artSrc } from "@/lib/artSrc";
import { nameKey } from "@shared/keys";
import { albumsUnder } from "./heldAlbums";
import { LinerPicture } from "./LinerPicture";
import { LINER_SLEEVE } from "./titles";

/**
 * THE ARTIST'S PICTURE AT THE HEAD OF THE ARTIST TAB (0.18.0), where the Album tab shows its cover
 * and at its size (LINER_LEAF's column, LINER_SLEEVE's box): the picture their page in the Library
 * shows (lib/artistPictures: the one chosen, else a known photo, else one of their covers), a photo
 * taller than wide shown from its top. The box stands while it is asked and with none, the artist's
 * mark in it (LinerPicture: past a moment, and never the last artist's picture), so what is beside it
 * never moves. In the window it carries the picture's menu, as
 * their page in the Library does (0.20.0, ArtistPictureMenu); a second screen changes nothing.
 */
export function ArtistPortrait({
  name,
  byId,
  notes,
}: {
  name: string;
  /** Their notes, where the page reads them: the photo they bring, and whether they are still asked
   *  for. The box waits for it rather than show one of their covers and change it a moment later. */
  notes?: { asking: boolean; image: string | null };
  /** An artist held by their MusicBrainz id (S338): their notes' own photo, never the picture the
   *  library or a lookup keeps for whoever else has the name. `theirs`, once the library's artist
   *  of the name is known to be this one: the picture chosen for them shows, and can be chosen. */
  byId?: { id: string; image: string | null; theirs: boolean } | null;
}): React.JSX.Element {
  const libraryPicture = useArtistPictureAnswer(byId ? "" : name);
  const chosen = useArtistChoice(name)?.url ?? null;
  const photo = byId ? null : (notes?.image ?? null);
  const awaited = usePhotoLookup(name, !byId && notes?.asking === true, photo);
  const shelves = useAlbumPools(!byId);
  // main's answer is a cover until it has heard of the photo
  const cover = useMemo(
    () =>
      libraryPicture != null && albumsUnder(name, shelves).some((a) => a.artUrl === libraryPicture),
    [libraryPicture, name, shelves],
  );
  const theirs = cover ? (photo ?? (awaited ? null : libraryPicture)) : (libraryPicture ?? photo);
  const picture = byId ? ((byId.theirs ? chosen : null) ?? byId.image) : (chosen ?? theirs);
  const pictureMenu = useArtistPictureMenu(name);
  const canChoose = !onDisplayPage() && (!byId || byId.theirs);
  return (
    <div className="w-full max-w-[250px]" data-liner-portrait>
      <div
        className={cx(LINER_SLEEVE, canChoose && "group")}
        data-liner-artist-picture={picture ? "" : undefined}
        onContextMenu={canChoose ? pictureMenu.onContextMenu : undefined}
      >
        <LinerPicture
          of={byId ? `id:${byId.id}` : nameKey(name)}
          // the app's 480 px copy (lib/artSrc's card tier): a photo from Wikimedia can be an
          // original of many megabytes, more than a second screen is sent as it is
          src={picture ? artSrc(picture, 240) : null}
          // the copy their card among the related artists draws
          small={picture ? artSrc(picture, 76) : null}
          portraitTop
          mark={<UserRound size={56} strokeWidth={1} className="text-faint" />}
        />
        {canChoose && pictureMenu.button}
      </div>
      {canChoose && pictureMenu.menu}
    </div>
  );
}
