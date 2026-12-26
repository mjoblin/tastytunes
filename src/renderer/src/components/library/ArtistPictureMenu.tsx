import { useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { RowMenu } from "@/components/media/RowMenu";
import type { CoverOffer } from "@/lib/artistPictures";
import { cx } from "@/lib/format";
import { artistPictureItems } from "@/lib/mediaMenus";
import { menuAt } from "@/lib/menuAt";

/**
 * THE MENU ON AN ARTIST'S PICTURE, wherever the picture stands large: their page in the Library
 * (ArtistHeader) and Liner Notes' Artist tab (liner/ArtistPortrait, 0.20.0). A ⋯ on hover or keyboard
 * focus, or a right-click on the picture; it holds the picture's verbs alone, Choose a picture and,
 * once one is chosen, the reset (mediaMenus artistPictureItems, as every artist's menu has them).
 * The picture's box is a `group`, so the button shows as the pointer is over it.
 */
export function useArtistPictureMenu(
  name: string,
  /** The covers the chooser offers, where the page has its own; else the artist's in the library. */
  covers?: readonly CoverOffer[],
): {
  onContextMenu(e: React.MouseEvent): void;
  /** Over the picture, inside its box. */
  button: React.JSX.Element;
  /** Beside the box, which clips to its corners. */
  menu: React.JSX.Element | null;
} {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const open = (e: React.MouseEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    setAt(menuAt(e));
  };
  return {
    onContextMenu: open,
    button: (
      <button
        type="button"
        // bottom right, as a card's ⋯ is and exactly as Now Playing's picture has it (round, in the
        // top chips' glass); no tip, the picture's box clips to its rounded corners
        aria-label="More actions"
        data-artist-picture-menu
        onPointerDown={(e) => e.stopPropagation()}
        onClick={open}
        className={cx(
          "absolute bottom-2 right-2 z-10 p-2 rounded-full bg-panel/60 backdrop-blur ring-1 ring-edge transition-all motion-safe:active:scale-90",
          at
            ? "text-ink opacity-100"
            : "text-dim hover:text-ink opacity-0 group-hover:opacity-100 group-kbd:opacity-100",
        )}
      >
        <MoreHorizontal size={16} />
      </button>
    ),
    menu: at ? (
      <RowMenu
        title={name}
        at={at}
        onClose={() => setAt(null)}
        items={artistPictureItems(name, covers)}
      />
    ) : null,
  };
}
