import type { PictureCredit } from "@shared/model";
import { DiskCache } from "./diskCache";
import { getJson } from "./mb";
import { COMMONS, wikimediaFile } from "./commons";

/**
 * A PICTURE'S CREDIT (0.18.0, Liner Notes step 5): who made a Wikimedia picture and under which
 * license, from the file's own metadata on Commons (its extmetadata: Artist and LicenseShortName),
 * so a photo shown large carries the credit its license asks for. One request a file, asked when
 * the Gallery shows it, kept. A picture from anywhere else has none, and is not shown large.
 */

// version 2 (0.18.0): a credit is its author and license both; the half credits kept before go
const cache = new DiskCache<PictureCredit>("pictureCredit", 2000, 2);
const asking = new Map<string, Promise<PictureCredit | null>>();
// thumb. is where Wikipedia's own thumbnails come from since 2026 (shared/artUrl WIKI_THUMB)
const WIKIMEDIA = /^https?:\/\/(upload|thumb|commons)\.wikimedia\.org\//;

/** HTML as plain words: the metadata's Artist is often a link. */
function text(html: unknown): string | null {
  if (typeof html !== "string") return null;
  const t = html
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return t || null;
}

/** The credit an answer gives: its author and its license, null without both (a photo is shown
 *  large only with the whole credit its license asks for). */
export function creditIn(body: unknown): PictureCredit | null {
  const pages =
    (
      body as {
        query?: {
          pages?: Record<
            string,
            { imageinfo?: Array<{ extmetadata?: Record<string, { value?: unknown }> }> }
          >;
        };
      } | null
    )?.query?.pages ?? {};
  const meta = Object.values(pages)[0]?.imageinfo?.[0]?.extmetadata;
  const author = text(meta?.["Artist"]?.value);
  const license = text(meta?.["LicenseShortName"]?.value);
  return author && license ? { author, license } : null;
}

/** A Wikimedia picture's credit: kept, else asked. null for a picture from elsewhere, one with no
 *  credit, or when Commons didn't answer (not kept: asked again). */
export async function pictureCredit(url: string): Promise<PictureCredit | null> {
  if (!WIKIMEDIA.test(url)) return null;
  const file = wikimediaFile(url);
  if (!file) return null;
  const kept = cache.get(file);
  if (kept !== undefined) return kept;
  const pending = asking.get(file);
  if (pending) return pending;
  const p = getJson(
    "commons",
    `${COMMONS}/w/api.php?action=query&titles=${encodeURIComponent(`File:${file}`)}&prop=imageinfo&iiprop=extmetadata&iiextmetadatafilter=Artist|LicenseShortName&format=json`,
  )
    .then((got) => {
      if (got.kind === "error") return null;
      const credit = got.kind === "ok" ? creditIn(got.body) : null;
      cache.set(file, credit);
      return credit;
    })
    .finally(() => asking.delete(file));
  asking.set(file, p);
  return p;
}
