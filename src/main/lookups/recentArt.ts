import { nativeImage } from "electron";
import { playAlbumKey, playKey, type RecentTrack } from "@shared/model";
import { isDeviceArt } from "@shared/artUrl";
import { isRadioMetadata, type ZoneNowPlaying, type ZonePlayState } from "@shared/smoip";
import { DiskCache } from "./diskCache";
import { fetchPicture } from "./artFetch";

/**
 * The device log's ART CACHE (2026-09-05, History round two). A track played
 * from a source other than the library (AirPlay, casting, the streamer's own
 * services) shows art the STREAMER serves from a per-session endpoint
 * (`/album-art-<session>?id=…`), and that URL dies the moment the source
 * changes — the Recent view and the Timeline then showed an icon. So the
 * picture is fetched NOW, while the URL is alive, shrunk to a 160px JPEG
 * (rows draw art at 40px; 160 covers a 2× display), and kept on the DiskCache
 * chassis keyed by the track's content identity (playKey): bounded by a hard
 * cap, evicting the coldest, shown and cleared with the other lookup caches
 * in Settings — no storage knob (the record's own no-knob decision).
 * Library art (the media server's) and radio art (Airable's logos) are
 * durable URLs and are never captured.
 */
const cache = new DiskCache<string>("recentart", 600);
const THUMB = 160;
/** The same capture at hero size, for the Now Playing tile and display mode
 *  when the streamer's URL has died (2026-09-06: an AirPlay cover's URL
 *  answered 500 for the whole track after an app restart while the Evo's own
 *  display showed it). Few and larger: 48 × ~80 KB. */
const covers = new DiskCache<string>("recentcover", 48);
const COVER = 640;
const FETCH_MS = 8000;
/** How long after a track is logged its cover is fetched: past the startup burst, well inside
 *  the time a restart can take the URL away (2026-09-15: three seconds plus the cache's write
 *  delay lost a cover to a restart five seconds after the track began). */
export const CAPTURE_DELAY_MS = 1000;
const inflight = new Set<string>();
let onCaptured: ((key: string) => void) | null = null;

export const recentArtKey = (e: Pick<RecentTrack, "title" | "artist" | "album">): string =>
  playKey(e.title, e.artist, e.album);

/** Whose art dies with the session: a titled play from any source but the library and the
 *  radio. One rule for the log's copy and the held cover (passingCovers). */
export const passingPlay = (p: {
  isRadio: boolean;
  sourceId: string | null;
  title: string | null;
}): boolean => !p.isRadio && p.sourceId !== "MEDIA_PLAYER" && !!p.title;

const transient = (e: RecentTrack): boolean => passingPlay(e) && !!e.artUrl;

/** The passing covers a frame names, to hold the moment they arrive (artFetch holdPicture):
 *  play_state's and now_playing's, on the streamer's own art server, for a passing play; none for
 *  the library, the radio, or a picture from anywhere else (a durable address). */
export function passingCovers(
  ps: ZonePlayState | null,
  np: ZoneNowPlaying | null,
  host: string | null,
): string[] {
  const md = ps?.metadata ?? null;
  const play = {
    isRadio: isRadioMetadata(md),
    sourceId: md?.source ?? np?.source?.id ?? null,
    title: md?.title ?? np?.display?.line1 ?? null,
  };
  if (!passingPlay(play)) return [];
  const urls = [md?.art_url, np?.display?.art_url].filter(
    (u): u is string => !!u && isDeviceArt(u, host),
  );
  return [...new Set(urls)];
}

export function recentArtGet(key: string): string | null {
  return cache.get(key) ?? null;
}

/** Every captured cover by its album (playAlbumKey), one per album: a play the capture missed
 *  shows its album's cover, captured for another of its tracks (2026-10-11, his Recently Played:
 *  25 plays of one AirPlay album, one capture). Built per read, from a few hundred entries. */
export function capturesByAlbum(): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of cache.snapshot()) {
    const album = playAlbumKey(k);
    if (album && !out.has(album)) out.set(album, v);
  }
  return out;
}

/** The hero-size copy, when the capture landed while the URL lived. */
export function recentCoverGet(key: string): string | null {
  return covers.get(key) ?? null;
}

export function setRecentArtNotifier(fn: (key: string) => void): void {
  onCaptured = fn;
}

/** Capture a log entry's art while its URL is alive (no-op for durable art,
 *  a known key, or a capture already in flight). Failures leave the icon. */
export function captureRecentArt(e: RecentTrack, trusted: (hostname: string) => boolean): void {
  if (!transient(e)) return;
  const key = recentArtKey(e);
  if ((cache.has(key) && covers.has(key)) || inflight.has(key)) return;
  inflight.add(key);
  void (async () => {
    try {
      // through the one picture fetch (lookups/artFetch): every hop checked, capped as it
      // arrives, and in the requests console when it leaves the local network (0.16.0: a bare
      // fetch, redirects followed, the whole body buffered before its size check)
      const got = await fetchPicture(e.artUrl as string, trusted, {
        maxBytes: 8 * 1024 * 1024,
        timeoutMs: FETCH_MS,
        logged: false,
      });
      // null for a retired id too: the streamer serves only the current track's cover and
      // answers 400 (or 500) for any earlier one. Expected in the ordinary course of a session
      // (the first frame of a new AirPlay track names the previous cover), so not a warning; the
      // row keeps its icon and a later frame's URL gets its own capture.
      if (!got) return;
      const buf = got.bytes;
      if (buf.length === 0) return;
      const img = nativeImage.createFromBuffer(buf);
      if (img.isEmpty()) return; // a format nativeImage cannot read (SVG)
      const { width } = img.getSize();
      const shown = width > THUMB ? img.resize({ width: THUMB, quality: "good" }) : img;
      cache.set(key, `data:image/jpeg;base64,${shown.toJPEG(82).toString("base64")}`);
      const cover = width > COVER ? img.resize({ width: COVER, quality: "good" }) : img;
      covers.set(key, `data:image/jpeg;base64,${cover.toJPEG(85).toString("base64")}`);
      // to disk NOW, not on the cache's write delay: a copy exists to outlive the session
      // that could fetch it, so it must not wait on a process that may be about to end
      cache.flush();
      covers.flush();
      onCaptured?.(key);
    } catch (err) {
      // a dead or slow URL: the row keeps its icon
      console.warn(`[recentart] capture failed for ${e.artUrl}: ${String(err)}`);
    } finally {
      inflight.delete(key);
    }
  })();
}

/** The log for the renderer: a transient entry whose picture was captured
 *  carries the durable copy in place of the streamer's URL. */
export function decorateRecents(list: RecentTrack[]): RecentTrack[] {
  let byAlbum: Map<string, string> | null = null;
  return list.map((e) => {
    if (!passingPlay(e)) return e;
    const key = recentArtKey(e);
    const album = playAlbumKey(key);
    // the play's own capture, else its album's (capturesByAlbum)
    const d =
      cache.get(key) ?? (album != null ? (byAlbum ??= capturesByAlbum()).get(album) : undefined);
    return d ? { ...e, artUrl: d } : e;
  });
}
