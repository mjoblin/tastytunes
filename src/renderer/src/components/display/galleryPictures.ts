import { keptLookup, Lru } from "@/lib/lru";
import { fetchArtSoon } from "@/lib/fetchArtSoon";

/**
 * THE GALLERY'S PICTURES (0.18.0, Liner Notes step 5): each decoded once through main's picture
 * path (a data URL, so the scene's canvas is never tainted) and shrunk to what a moment draws, so
 * a booklet's scans and a wall of covers stay light. Kept apart from the deck scenes' art, a
 * few dozen at a time.
 */
const PICTURES_MAX = 48;
const pictures = new Lru<string, Promise<ImageBitmap | null>>(PICTURES_MAX);

export function galleryPicture(url: string, px: number): Promise<ImageBitmap | null> {
  return keptLookup(pictures, `${px}|${url}`, async () => {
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
