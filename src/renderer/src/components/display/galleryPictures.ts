import { keptLookup, Lru } from "@/lib/lru";
import { fetchArtSoon } from "@/lib/fetchArtSoon";
import { artSrc } from "@/lib/artSrc";
import { onDisplayPage } from "@/lib/onDisplayPage";
import { inTurn } from "@/lib/pageLine";

/**
 * THE GALLERY'S PICTURES (0.18.0, Liner Notes step 5): each decoded once through main's picture
 * path (a data URL, so the scene's canvas is never tainted) and shrunk to what a moment draws, so
 * a booklet's scans and a wall of covers stay light. Kept apart from the deck scenes' art: the
 * large ones (a scan, a photo, ~5 MB decoded each) a dozen at most, one album's booklet and its
 * artist; the small ones (a wall's covers, a mark) a few dozen. On a second screen's page, where
 * main's picture path isn't there, each comes from the display server at the size it is drawn
 * (lib/artSrc: a picture a read handed the page), its own address, so the canvas stays clean too, and
 * in its turn (lib/pageLine).
 */
const LARGE_PX = 600;
const large = new Lru<string, Promise<ImageBitmap | null>>(12);
const small = new Lru<string, Promise<ImageBitmap | null>>(48);

export function galleryPicture(url: string, px: number): Promise<ImageBitmap | null> {
  return keptLookup(px >= LARGE_PX ? large : small, `${px}|${url}`, async () => {
    const src = onDisplayPage()
      ? artSrc(url, Math.ceil(px / 2))
      : ((await fetchArtSoon(url, () => true))?.dataUrl ?? null);
    if (!src) return null;
    const img = new Image();
    const drawn = (): Promise<void> => {
      img.src = src;
      return img.decode();
    };
    await (onDisplayPage() ? inTurn("picture", drawn) : drawn());
    const scale = Math.min(1, px / Math.max(img.naturalWidth, img.naturalHeight, 1));
    return createImageBitmap(img, {
      resizeWidth: Math.max(1, Math.round(img.naturalWidth * scale)),
      resizeHeight: Math.max(1, Math.round(img.naturalHeight * scale)),
      resizeQuality: "high",
    });
  });
}
