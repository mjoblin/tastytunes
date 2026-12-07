import { nativeImage } from "electron";
import type { ArtistInfo, ArtistLogo } from "@shared/model";
import { nameKey } from "@shared/keys";
import { DiskCache } from "./diskCache";
import { fanartKeySaved, fetchFanartLogos, mbidOf } from "./fanart";
import { COMMONS } from "./commons";
import { getJson } from "./mb";
import { fetchOriginInTurn } from "./artThumbs";
import { logoVerdict } from "./logoVerdict";

/**
 * AN ARTIST'S LOGO (0.17.0-rc.5), drawn above the name on the artist's page and the Liner notes
 * Artist tab, as a mark in the theme's ink (the picture's transparency a mask over the text
 * color, so a black wordmark reads on the dark theme). Two sources: fanart.tv's, for a reader
 * who saved a key (the HD logos first, from the answer its photos come in), then Wikidata's
 * (P154, a file on Wikimedia Commons, at the thumbnail address the Commons API gives for it at a
 * standard width, a PNG even for the many that are SVGs). Asked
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
/** The width a Wikidata logo is asked at: one of Wikimedia's standard widths (one off the list is
 *  made on demand and rate-limited); the mark kept is far smaller. */
const COMMONS_PX = 500;

// version 2 (0.18.0): verdicts filed under names the artist lookup had matched to the wrong act,
// asked again with the answers they hang on (lookups/artistInfo's version 2)
const cache = new DiskCache<ArtistLogo | null>("artistLogo", 300, 2);
/** One look at a time per artist. */
const asking = new Map<string, Promise<ArtistLogo | null>>();

type Candidate = { url: string; source: ArtistLogo["source"] };
/** A source's candidate: its address, null with none there, false when it didn't answer. */
type Source = () => Promise<Candidate | null | false>;

/** The thumbnail address the Commons API gives for a file at COMMONS_PX (the original when it is
 *  no wider): null with no such file, false when Commons didn't answer. */
async function commonsThumb(file: string): Promise<string | null | false> {
  const got = await getJson(
    "commons",
    `${COMMONS}/w/api.php?action=query&titles=${encodeURIComponent(`File:${file}`)}&prop=imageinfo&iiprop=url&iiurlwidth=${COMMONS_PX}&format=json`,
  );
  if (got.kind === "error") return false;
  if (got.kind !== "ok") return null;
  const pages =
    (
      got.body as {
        query?: {
          pages?: Record<string, { imageinfo?: Array<{ url?: string; thumburl?: string }> }>;
        };
      }
    ).query?.pages ?? {};
  const ii = Object.values(pages)[0]?.imageinfo?.[0];
  const url = ii?.thumburl ?? ii?.url ?? null;
  return url && /^https?:\/\//.test(url) ? url : null;
}

/** The sources, in order: fanart.tv's best logo, then Wikidata's. Each is asked only when the one
 *  before it gave nothing to draw. */
function sources(info: ArtistInfo): Source[] {
  const mbid = mbidOf(info.musicbrainzUrl);
  const file = info.wikidataFacts?.logo;
  return [
    async () => {
      if (!mbid) return null;
      const logos = await fetchFanartLogos(mbid);
      if (logos === null) return false;
      return logos[0] ? { url: logos[0], source: "fanart.tv" } : null;
    },
    async () => {
      if (!file) return null;
      const url = await commonsThumb(file);
      if (url === false) return false;
      return url ? { url, source: "wikidata" } : null;
    },
  ];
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
    let missed = false;
    for (const next of sources(info)) {
      const c = await next();
      if (c === false) missed = true;
      if (!c) continue;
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
