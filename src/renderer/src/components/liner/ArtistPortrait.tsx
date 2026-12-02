import { UserRound } from "lucide-react";
import { useArtistPictureAnswer } from "@/lib/artistPictures";
import { artSrc } from "@/lib/artSrc";
import { ArtImage } from "@/components/media/ArtImage";

/**
 * THE ARTIST'S PICTURE AT THE HEAD OF THE ARTIST TAB (0.18.0), where the Track tab shows its cover
 * and at its size: the picture their page in the Library shows (lib/artistPictures: the one chosen,
 * else a known photo, else one of their covers), a photo taller than wide shown from its top. The
 * box stands while it is asked and with none, the artist's mark in it, so the name never moves.
 */
export function ArtistPortrait({ name }: { name: string }): React.JSX.Element {
  const picture = useArtistPictureAnswer(name);
  return (
    <div
      className="shrink-0 w-[112px] aspect-square rounded-lg overflow-hidden ring-1 ring-edge2 bg-raised shadow-[0_12px_32px_rgb(0_0_0/0.38)]"
      data-liner-artist-picture={picture ? "" : undefined}
    >
      <ArtImage
        src={picture ? artSrc(picture, 112) : null}
        className="w-full h-full object-cover"
        portraitTop
        fallback={
          <div className="w-full h-full grid place-items-center">
            <UserRound size={34} strokeWidth={1} className="text-faint" />
          </div>
        }
      />
    </div>
  );
}
