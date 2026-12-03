import { DiskCache } from "./diskCache";
import { getSecret } from "../data/secrets";
import { fetchArtistInfo } from "./artistInfo";
import { getJson, mbIdIn } from "./mb";
import { devOverride } from "../app/devOverride";

/**
 * FANART.TV'S ARTIST PHOTOS (0.13.0 round 11; Plex's picture editor's 1000 x 1000 artist photos
 * are fanart.tv's). With the reader's own personal key (a personal key answers alone, so no key
 * of ours ships), kept in the secrets store and sent to fanart.tv alone, in its request's query
 * (the request log blanks it: netlog redactUrl). An artist is looked up by the MusicBrainz id
 * their artist lookup found, so only with Liner notes on; the chooser offers the photos
 * (ArtistPictureDialog), most liked first.
 * Settled answers cached per artist; a refused key or an unreachable service is not.
 *
 * The same answer carries the artist's logos (0.17.0-rc.5, lookups/artistLogo): one request
 * fills both caches, whichever asked first, so from then on neither costs a request for the
 * other. Photos kept from before have no logos beside them, so each of those artists costs one
 * more request, once, the first time their logo is asked.
 */
export const FANART = devOverride("TASTYTUNES_FANART_URL") ?? "https://webservice.fanart.tv";

const cache = new DiskCache<string[]>("fanart", 1000);
/** The logos' addresses per artist, from the same answers. */
const logoCache = new DiskCache<string[]>("fanartLogos", 1000);

/** An artist known to fanart.tv, asked when a key is checked (Radiohead). */
const CHECK_MBID = "a74b1b7f-71a5-4011-9441-d0b5e4122711";

interface FanartImage {
  url?: string;
  likes?: string;
  lang?: string;
}
interface FanartMusic {
  artistthumb?: FanartImage[];
  hdmusiclogo?: FanartImage[];
  musiclogo?: FanartImage[];
}

const ask = (mbid: string, key: string): ReturnType<typeof getJson> =>
  getJson(
    "fanart",
    `${FANART}/v3/music/${encodeURIComponent(mbid)}?api_key=${encodeURIComponent(key)}`,
  );

/** The MusicBrainz id at the end of an artist's MusicBrainz page. */
export function mbidOf(musicbrainzUrl: string | null | undefined): string | null {
  return mbIdIn(musicbrainzUrl, "artist");
}

/** The photos fanart.tv answered, most liked first, each once. */
export function photosOf(body: unknown): string[] {
  const thumbs = (body as FanartMusic | null)?.artistthumb ?? [];
  const urls = [...thumbs]
    .sort((a, b) => Number(b.likes ?? 0) - Number(a.likes ?? 0))
    .map((t) => t.url ?? "")
    .filter((u) => /^https?:\/\//.test(u));
  return [...new Set(urls)];
}

/** A logo in the reader's language or in none ("00"), before one in another. */
const ownLang = (i: FanartImage): number => (!i.lang || i.lang === "en" || i.lang === "00" ? 0 : 1);
const byLikes = (a: FanartImage, b: FanartImage): number =>
  ownLang(a) - ownLang(b) || Number(b.likes ?? 0) - Number(a.likes ?? 0);

/** The logos fanart.tv answered: the HD ones first (800 by 310, cut out), then the standard
 *  ones, each kind in the reader's language first and most liked first, each once. */
export function logosOf(body: unknown): string[] {
  const b = body as FanartMusic | null;
  const urls = [
    ...[...(b?.hdmusiclogo ?? [])].sort(byLikes),
    ...[...(b?.musiclogo ?? [])].sort(byLikes),
  ]
    .map((i) => i.url ?? "")
    .filter((u) => /^https?:\/\//.test(u));
  return [...new Set(urls)];
}

/** One answer for an artist, its photos and logos both kept; null when it wasn't answered (a
 *  refused key, a failure), which nothing keeps. No such artist there is an answer: none of
 *  either. */
async function answer(
  mbid: string,
  key: string,
): Promise<{ photos: string[]; logos: string[] } | null> {
  const got = await ask(mbid, key);
  if (got.kind !== "missing" && got.kind !== "ok") return null;
  const art =
    got.kind === "ok"
      ? { photos: photosOf(got.body), logos: logosOf(got.body) }
      : { photos: [], logos: [] };
  cache.set(mbid, art.photos);
  logoCache.set(mbid, art.logos);
  return art;
}

/** An artist's photos at fanart.tv; empty with no key saved, no MusicBrainz match, or none there. */
export async function fetchFanartPhotos(artist: string): Promise<string[]> {
  const key = await getSecret("fanartKey");
  if (!key) return [];
  const mbid = mbidOf((await fetchArtistInfo(artist))?.musicbrainzUrl);
  if (!mbid) return [];
  if (cache.has(mbid)) return cache.get(mbid) ?? [];
  return (await answer(mbid, key))?.photos ?? [];
}

/** An artist's logos at fanart.tv by their MusicBrainz id: empty with no key saved or none there,
 *  null when fanart.tv didn't answer (asked again on the next look). */
export async function fetchFanartLogos(mbid: string): Promise<string[] | null> {
  const key = await getSecret("fanartKey");
  if (!key) return [];
  if (logoCache.has(mbid)) return logoCache.get(mbid) ?? [];
  return (await answer(mbid, key))?.logos ?? null;
}

/** Whether a fanart.tv key is saved (an artist's logo answer depends on it). */
export async function fanartKeySaved(): Promise<boolean> {
  return !!(await getSecret("fanartKey"));
}

/** Whether fanart.tv takes a key: asked once, as it is saved. */
export async function checkFanartKey(key: string): Promise<"works" | "refused" | "unreachable"> {
  const got = await ask(CHECK_MBID, key);
  if (got.kind === "ok") return "works";
  if (got.kind === "error" && (got.status === 401 || got.status === 403)) return "refused";
  return "unreachable";
}
