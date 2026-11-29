import { nativeImage } from "electron";
import type { ArtistInfo, ArtistLogo } from "@shared/model";
import { nameKey } from "@shared/keys";
import { DiskCache } from "./diskCache";
import { fanartKeySaved, fetchFanartLogos, mbidOf } from "./fanart";
import { COMMONS } from "./commons";
import { fetchOriginInTurn } from "./artThumbs";
import { logoVerdict } from "./logoVerdict";

/**
 * AN ARTIST'S LOGO (0.17.0-rc.5), drawn above the name on the artist's page and the Liner notes
 * Artist tab, as a mark in the theme's ink (the picture's transparency a mask over the text
 * color, so a black wordmark reads on the dark theme). Two sources: fanart.tv's, for a reader
 * who saved a key (the HD logos first, from the answer its photos come in), then Wikidata's
 * (P154, a file on Wikimedia Commons, fetched as a PNG at a width, since many are SVGs). Asked
 * only when someone looks (the artist's page or the Artist tab, never the background pass), and
 * at most one picture from each source. A picture without real transparency is not shown
 * (logoVerdict); the one shown is cut to its own box and kept small, as a PNG. Settled answers
 * are kept per artist and per whether a key is saved, so saving a key later asks again; a source
 * that didn't answer is asked again on the next look.
 */

/** The logo kept at most this tall, about two and a half times the page's mark. */
const LOGO_PX = 64;
/** ...and at most this wide (a very long wordmark). */
const LOGO_MAX_W = 640;
/** The Commons rendering asked for a Wikidata logo, in pixels across. */
const COMMONS_PX = 800;

const cache = new DiskCache<ArtistLogo | null>("artistLogo", 300);
/** One look at a time per artist. */
const asking = new Map<string, Promise<ArtistLogo | null>>();

/** Commons' PNG of a file at a width (an SVG rendered, a raster scaled down). */
export const commonsFileAt = (file: string, px: number): string =>
  `${COMMONS}/wiki/Special:FilePath/${encodeURIComponent(file)}?width=${px}`;

/** The candidates, in order: fanart.tv's best logo, then Wikidata's, and whether a source that
 *  could have had one didn't answer. */
async function candidates(
  info: ArtistInfo,
): Promise<{ urls: Array<{ url: string; source: ArtistLogo["source"] }>; unanswered: boolean }> {
  const urls: Array<{ url: string; source: ArtistLogo["source"] }> = [];
  let unanswered = false;
  const mbid = mbidOf(info.musicbrainzUrl);
  if (mbid) {
    const logos = await fetchFanartLogos(mbid);
    if (logos === null) unanswered = true;
    else if (logos[0]) urls.push({ url: logos[0], source: "fanart.tv" });
  }
  const file = info.wikidataFacts?.logo;
  if (file) urls.push({ url: commonsFileAt(file, COMMONS_PX), source: "wikidata" });
  return { urls, unanswered };
}

/** A fetched picture as a logo to draw: cut to its mark and kept small; null without real
 *  transparency, or when it isn't a picture nativeImage reads. */
function asLogo(raw: Buffer, source: ArtistLogo["source"]): ArtistLogo | null {
  const img = nativeImage.createFromBuffer(raw);
  if (img.isEmpty()) return null;
  const { width, height } = img.getSize();
  const crop = logoVerdict(img.toBitmap(), width, height);
  if (!crop) return null;
  let mark = img.crop(crop);
  if (crop.height > LOGO_PX) mark = mark.resize({ height: LOGO_PX, quality: "best" });
  if (mark.getSize().width > LOGO_MAX_W) mark = mark.resize({ width: LOGO_MAX_W, quality: "best" });
  const size = mark.getSize();
  return {
    src: `data:image/png;base64,${mark.toPNG().toString("base64")}`,
    width: size.width,
    height: size.height,
    source,
  };
}

/** The logo for an artist (by the name the page asked with) whose notes are held, or null: none
 *  at either source, none with transparency, or a source that didn't answer (that one asked
 *  again next time). */
export function fetchArtistLogo(
  artist: string,
  info: ArtistInfo,
  trusted: (hostname: string) => boolean,
): Promise<ArtistLogo | null> {
  const name = nameKey(artist);
  const pending = asking.get(name);
  if (pending) return pending;
  const run = (async () => {
    const key = `${name}|${(await fanartKeySaved()) ? "key" : "-"}`;
    if (cache.has(key)) return cache.get(key) ?? null;
    const { urls, unanswered } = await candidates(info);
    let missed = unanswered;
    for (const c of urls) {
      const got = await fetchOriginInTurn(c.url, trusted, false);
      if (!got) {
        missed = true;
        continue;
      }
      const logo = asLogo(got.raw, c.source);
      if (logo) {
        cache.set(key, logo);
        return logo;
      }
    }
    if (!missed) cache.set(key, null);
    return null;
  })().finally(() => asking.delete(name));
  asking.set(name, run);
  return run;
}

/** Forget an artist's logo (Refresh details asks for everything again). */
export function forgetArtistLogo(name: string): void {
  const k = nameKey(name);
  cache.delete(`${k}|key`);
  cache.delete(`${k}|-`);
}
