import { artUrlAt, artUrlResizable, isKeptArt } from "@shared/artUrl";
import { onDisplayPage } from "@/lib/onDisplayPage";

/** The cache key, shared with main (the MCP bridge's get_album_art) since 2026-09-14. */
export { artKeyOf } from "@shared/artUrl";

/**
 * The src to draw art from, at the size it is drawn (2026-09-14). A server that
 * resizes on request (Asset) is asked for the size, as artUrlAt always did.
 * Every other server's picture draws through the app's own thumbnail cache
 * (main/lookups/artThumbs, the tt-art: protocol): a 320 px thumb up to 160 px
 * CSS, a 480 px card up to 240; anything drawn larger, the Now Playing hero,
 * keeps the original. `key` is the picture's content identity when the caller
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
    const want = px * 2;
    const size = want > 480 ? "" : `&size=${want <= 320 ? "thumb" : "card"}`;
    return `/api/picture?u=${encodeURIComponent(url)}${size}`;
  }
  if (artUrlResizable(url)) return artUrlAt(url, px);
  if (/^(data|blob|tt-art):/.test(url)) return url;
  const want = px * 2;
  if (want > 480) return url;
  const tier = want <= 320 ? "thumb" : "card";
  if (url.startsWith("/art/")) return `${url}?size=${tier}`;
  return `tt-art://thumb/${tier}/${encodeURIComponent(key ?? url)}?u=${encodeURIComponent(url)}`;
}
