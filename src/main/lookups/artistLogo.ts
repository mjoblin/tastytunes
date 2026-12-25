import { createHash } from "node:crypto";
import { readdirSync, rmSync, statSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { app, nativeImage, type NativeImage } from "electron";
import type { ArtistInfo, ArtistLogo } from "@shared/model";
import { nameKey } from "@shared/keys";
import { LOGO_ART } from "@shared/artUrl";
import { DiskCache, registerCache } from "./diskCache";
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
 * at most three pictures from fanart.tv, for one that draws, and one from Wikidata. A picture
 * without real transparency is not shown (logoVerdict); the one shown is cut to its own box and kept small, as a PNG, with a larger copy
 * for the Gallery's artist moment (0.18.0) kept as a file of its own and handed out by its address
 * (LOGO_ART), so the cache and every answer to the artist's page stay the small mark's size. A
 * logo kept before the larger copy is asked again once, and keeps its mark whatever that finds.
 * Settled answers are kept per artist and per whether a key is saved, so saving a key later asks
 * again; a source that didn't answer is asked again on the next look.
 */

/** The logo kept at most this tall, about two and a half times the page's mark. */
const LOGO_PX = 64;
/** ...and at most this wide (a very long wordmark). */
const LOGO_MAX_W = 640;
/** The larger copy kept beside it, for the Gallery's artist moment (a mark across a screen), at
 *  most this tall and this wide. */
const LOGO_LARGE_PX = 240;
const LOGO_LARGE_MAX_W = 2400;
/** The width a Wikidata logo is asked at: one of Wikimedia's standard widths (one off the list is
 *  made on demand and rate-limited); the mark kept is far smaller. */
const COMMONS_PX = 500;

const cache = new DiskCache<ArtistLogo | null>("artistLogo", 300);
/** The folder the larger copies are kept in, each named by its bytes' hash. */
const logoDir = (): string => join(app.getPath("userData"), "artist-logos");
const LOGO_FILE = /^[0-9a-f]{24}\.png$/;
/** Larger copies written and not yet in the cache: a sweep for another artist leaves them. */
const writing = new Set<string>();

/** The larger copies in the folder, by name; none when there is no folder. */
function logoFiles(): string[] {
  try {
    return readdirSync(logoDir()).filter((f) => LOGO_FILE.test(f));
  } catch {
    return [];
  }
}

// the larger copies are counted and cleared with the lookups they came from (Settings › Privacy)
registerCache({
  stats: () => ({
    entries: 0,
    bytes: logoFiles().reduce((sum, f) => {
      try {
        return sum + statSync(join(logoDir(), f)).size;
      } catch {
        return sum;
      }
    }, 0),
  }),
  clear: () => {
    for (const f of logoFiles()) if (!writing.has(f)) rmSync(join(logoDir(), f), { force: true });
  },
  flush: () => undefined,
});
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

/** How many of fanart.tv's logos are tried for one that draws: its best can be a file with no real
 *  transparency, or none the app reads, with a good one beside it. */
const FANART_TRIES = 3;

/** The sources, in order: fanart.tv's best logos, then Wikidata's. Each is asked only when the one
 *  before it gave nothing to draw. */
function sources(info: ArtistInfo): Source[] {
  const mbid = mbidOf(info.musicbrainzUrl);
  const file = info.wikidataFacts?.logo;
  // asked once for all its tries, an answer that didn't come included
  let asked: ReturnType<typeof fetchFanartLogos> | undefined;
  return [
    ...Array.from({ length: FANART_TRIES }, (_, i): Source => async () => {
      if (!mbid) return null;
      const logos = await (asked ??= fetchFanartLogos(mbid));
      if (logos === null) return false;
      return logos[i] ? { url: logos[i], source: "fanart.tv" } : null;
    }),
    async () => {
      if (!file) return null;
      const url = await commonsThumb(file);
      if (url === false) return false;
      return url ? { url, source: "wikidata" } : null;
    },
  ];
}

/** A fetched picture as a logo to draw: cut to its mark and kept small, the larger copy a file;
 *  null without real transparency, or when it isn't a picture nativeImage reads. */
async function asLogo(raw: Buffer, source: ArtistLogo["source"]): Promise<ArtistLogo | null> {
  const img = nativeImage.createFromBuffer(raw);
  if (img.isEmpty()) return null;
  const { width, height } = img.getSize();
  const crop = logoVerdict(img.toBitmap(), width, height);
  if (!crop) return null;
  const cut = img.crop(crop);
  const mark = sized(cut, LOGO_PX, LOGO_MAX_W);
  const size = mark.getSize();
  return {
    src: `data:image/png;base64,${mark.toPNG().toString("base64")}`,
    width: size.width,
    height: size.height,
    source,
    large: crop.height > LOGO_PX ? await keptLarge(cut) : null,
  };
}

/** A cut mark at most `tall` high and `wide` across. */
function sized(cut: NativeImage, tall: number, wide: number): NativeImage {
  let mark = cut;
  if (mark.getSize().height > tall) mark = mark.resize({ height: tall, quality: "best" });
  if (mark.getSize().width > wide) mark = mark.resize({ width: wide, quality: "best" });
  return mark;
}

/** The larger copy written to its folder, by its address and size; null when it can't be
 *  written (the Gallery then draws the small mark). */
async function keptLarge(
  cut: NativeImage,
): Promise<{ src: string; width: number; height: number } | null> {
  const mark = sized(cut, LOGO_LARGE_PX, LOGO_LARGE_MAX_W);
  const png = mark.toPNG();
  const file = `${createHash("sha256").update(png).digest("hex").slice(0, 24)}.png`;
  writing.add(file);
  try {
    await mkdir(logoDir(), { recursive: true });
    await writeFile(join(logoDir(), file), png);
  } catch {
    writing.delete(file);
    return null;
  }
  const { width, height } = mark.getSize();
  return { src: `${LOGO_ART}${file}`, width, height };
}

/** A larger copy's bytes by its address (tt-art://logo/<file>), read only from its folder by a
 *  name the app made; null for anything else (lookups/keptArt serves it). */
export async function readLogoLarge(url: string): Promise<{ bytes: Buffer; type: string } | null> {
  if (!url.startsWith(LOGO_ART)) return null;
  const file = decodeURIComponent(url.slice(LOGO_ART.length));
  if (!LOGO_FILE.test(file)) return null;
  try {
    return { bytes: await readFile(join(logoDir(), file)), type: "image/png" };
  } catch {
    return null;
  }
}

/** The larger copies no kept logo names any more (one the cache let go, an artist refreshed)
 *  taken out of the folder, after a new one is kept. */
async function sweepLogos(): Promise<void> {
  let files: string[];
  try {
    files = await readdir(logoDir());
  } catch {
    return;
  }
  // what the cache names once the folder is read, and what is on its way into it
  const named = new Set<string>(writing);
  for (const [, logo] of cache.snapshot()) {
    const src = logo?.large?.src;
    if (src?.startsWith(LOGO_ART)) named.add(src.slice(LOGO_ART.length));
  }
  for (const f of files)
    if (LOGO_FILE.test(f) && !named.has(f)) await rm(join(logoDir(), f), { force: true });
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
    // A LOGO KEPT BEFORE THE LARGER COPY IS ASKED AGAIN, ONCE (none kept at all, or one kept in
    // the cache itself before it was a file), and keeps its mark whatever that finds: a source
    // that missed leaves it as it was to be asked again, one that answered with nothing to draw
    // keeps it without the larger copy (the Gallery draws the mark)
    let held: ArtistLogo | null = null;
    if (cache.has(key)) {
      const kept = cache.get(key) ?? null;
      if (kept === null || ("large" in kept && !kept.large?.src.startsWith("data:"))) return kept;
      held = kept;
    }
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
      const logo = await asLogo(got.raw, c.source);
      if (logo) {
        cache.set(key, logo);
        if (logo.large?.src.startsWith(LOGO_ART)) {
          writing.delete(logo.large.src.slice(LOGO_ART.length));
          void sweepLogos();
        }
        return logo;
      }
    }
    if (held) {
      if (missed) return held;
      const settled = { ...held, large: null };
      cache.set(key, settled);
      return settled;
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
