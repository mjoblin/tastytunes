import { artTierAt, artUrlAt, artUrlResizable, isKeptArt, WHOLE_ART } from "@shared/artUrl";
import { onDisplayPage } from "@/lib/onDisplayPage";

/** The cache key, shared with main (the MCP bridge's get_album_art) since 2026-09-14. */
export { artKeyOf } from "@shared/artUrl";

/**
 * A PICTURE AS IT IS, THROUGH THE APP (0.20.0). A window never loads a picture from the network
 * itself: the page's policy allows none (index.html's img-src), so an address on it is asked of main
 * (tt-art://whole, lookups/wholeArt), which checks it as it checks every picture's. Every address a
 * window draws, measures or preloads passes through here or through artSrc below; one already the
 * app's own, or in the page's hands, is left as it is, and so is a second screen's, whose pictures
 * come from its display server.
 */
export function drawSrc(url: string): string;
export function drawSrc(url: string | null | undefined): string | null;
export function drawSrc(url: string | null | undefined): string | null {
  if (!url) return null;
  if (onDisplayPage() || !/^https?:/i.test(url)) return url;
  return `${WHOLE_ART}?u=${encodeURIComponent(url)}`;
}

/** The address behind a drawn picture: a thumbnail's own (tt-art's `u`) or a second screen's
 *  (its display server's /api/picture `u`), else as it is. */
export const addressOf = (src: string | null | undefined): string | null => {
  if (!src) return null;
  if (!src.startsWith("tt-art://") && !src.startsWith("/api/picture?")) return src;
  try {
    return new URL(src, "http://page.invalid").searchParams.get("u");
  } catch {
    return null;
  }
};

/**
 * The src to draw art from, at the size it is drawn (2026-09-14). A server that
 * resizes on request (Asset) is asked for the size, as artUrlAt always did.
 * Every other server's picture draws through the app's own thumbnail cache
 * (main/lookups/artThumbs, the tt-art: protocol): a 320 px thumb up to 160 px
 * CSS, a 480 px card up to 240; anything drawn larger, the Now Playing hero,
 * is the original (drawSrc). `key` is the picture's content identity when the caller
 * has the node (artKeyOf), so the streamer's rotating art ids find the same
 * thumbnail; without one the URL is the key. A picture the display server hands
 * out by id (/art/<id>, on the page another screen opens) is asked of that server
 * at the same tier, which it makes from the same cache (0.17.0); drawn larger, the
 * page's cover, it is the picture as it is. A picture the app keeps (a chosen
 * picture's copy, a logo's larger copy: isKeptArt) goes through that server too
 * (0.18.0), always as it is.
 */
export function artSrc(url: string | null | undefined, px: number, key?: string): string | null {
  if (!url) return null;
  // on a second screen's page, a picture the app named comes through its display server (only
  // one a read handed out: /api/picture), at a list's tier when small
  if (onDisplayPage() && (/^https?:\/\//i.test(url) || isKeptArt(url))) {
    const size = artTierAt(px);
    return `/api/picture?u=${encodeURIComponent(url)}${size ? `&size=${size}` : ""}`;
  }
  if (artUrlResizable(url)) return drawSrc(artUrlAt(url, px));
  if (/^(data|blob|tt-art):/.test(url)) return url;
  const tier = artTierAt(px);
  if (!tier) return drawSrc(url);
  if (url.startsWith("/art/")) return `${url}?size=${tier}`;
  return `tt-art://thumb/${tier}/${encodeURIComponent(key ?? url)}?u=${encodeURIComponent(url)}`;
}
