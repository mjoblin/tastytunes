import { keptLookup, Lru } from "@/lib/lru";
import { fetchArtSoon } from "@/lib/fetchArtSoon";

/**
 * THE GALLERY'S PICTURES (0.18.0, Liner Notes step 5): each decoded once through main's picture
 * path (a data URL, so the scene's canvas is never tainted) and shrunk to what a moment draws, so
 * a booklet's scans and a wall of covers stay light. Kept apart from the deck scenes' art: the
 * large ones (a scan, a photo, ~5 MB decoded each) a dozen at most, one album's booklet and its
 * artist; the small ones (a wall's covers, a mark) a few dozen.
 */
const LARGE_PX = 600;
const large = new Lru<string, Promise<ImageBitmap | null>>(12);
const small = new Lru<string, Promise<ImageBitmap | null>>(48);

export function galleryPicture(url: string, px: number): Promise<ImageBitmap | null> {
  return keptLookup(px >= LARGE_PX ? large : small, `${px}|${url}`, async () => {
    const dataUrl = (await fetchArtSoon(url, () => true))?.dataUrl ?? null;
    if (!dataUrl) return null;
    const img = new Image();
    img.src = dataUrl;
    await img.decode();
    const scale = Math.min(1, px / Math.max(img.naturalWidth, img.naturalHeight, 1));
    return createImageBitmap(img, {
      resizeWidth: Math.max(1, Math.round(img.naturalWidth * scale)),
      resizeHeight: Math.max(1, Math.round(img.naturalHeight * scale)),
      resizeQuality: "high",
    });
  });
}
