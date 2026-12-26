import { useEffect, useRef, useState, useEffectEvent } from "react";
import { playKey, type EmbeddedArt, type EmbeddedArtQuery } from "@shared/model";
import { framePlay, passingPlay } from "@shared/passingPlay";
import { tt } from "@/api";
import { useStore } from "@/store";
import { artSrc, drawSrc } from "@/lib/artSrc";
import { Lru } from "@/lib/lru";

/** The album a lookup names, for telling the next track of one album from another album's. */
const albumOf = (q: EmbeddedArtQuery | null): string | null =>
  q && "album" in q && q.album ? `${q.artist ?? ""}|${q.album}` : null;

/**
 * The best artwork for a BIG surface (the Now Playing hero, Display mode, the
 * ambient wash, the album header): the server's art unless it is missing or
 * small, in which case the picture embedded in the audio file, when the file
 * has one and it is larger. Rows and cards never ask; their thumbs are fine.
 * ONE home for the rule; each surface hands in its server URL and the track
 * to read and gets a URL back. Off with Settings › Appearance › Album art
 * from audio files.
 *
 * When the server's art is missing or its URL is DEAD (2026-09-06: the Evo's
 * per-session AirPlay art URL answered 500 for a whole track while the
 * device's display showed the cover), the chain continues past the file to a
 * passing play's cover as main keeps it (lookups/passingCover): the copy
 * captured while the URL lived, else one of its album's, else the album's
 * cover from the Cover Art Archive with Missing album art on. That fallback
 * does not depend on the art-from-files setting. The streamer's picture
 * still wins: when main copies it later in the track (coverCaptured), every
 * surface showing that play asks again.
 */
const SMALL_PX = 600;
/** The embedded pictures asked for, by query: each answer is a data URL that can run to a
 *  megabyte, so the recent ones are kept (the big surfaces ask about the tracks around the one
 *  playing) and the rest let go (0.12.0-rc.2; the map grew for a session). */
const pending = new Lru<string, Promise<EmbeddedArt | null>>(24);
/** How long a none is held, for a track's several surfaces to share: past it the next one asks
 *  again, as the media server may have been asleep (main keeps the nones that are settled). */
const NONE_HELD_MS = 60_000;

export function embedded(query: EmbeddedArtQuery): Promise<EmbeddedArt | null> {
  const key = JSON.stringify(query);
  const held = pending.get(key);
  if (held) return held;
  const asked = tt.embeddedArt(query).catch(() => null);
  pending.set(key, asked);
  void asked.then((art) => {
    if (art) return;
    setTimeout(() => {
      if (pending.peek(key) === asked) pending.delete(key);
    }, NONE_HELD_MS);
  });
  return asked;
}

function naturalWidth(url: string): Promise<number | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth || null);
    img.onerror = () => resolve(null);
    img.src = drawSrc(url);
  });
}

/** The playing track as every surface asks for its cover: by its title, artist and album, so a
 *  dead streamer address reaches main's copy (lookups/passingCover); none on the radio, whose song
 *  covers are lib/radioCover's and whose logo stands as it is. */
export function playingQuery(meta: {
  isRadio: boolean;
  title: string | null;
  subtitle: string | null;
  album: string | null;
}): EmbeddedArtQuery | null {
  return !meta.isRadio && meta.title
    ? { title: meta.title, artist: meta.subtitle ?? null, album: meta.album ?? null }
    : null;
}

export function useBestArt(
  serverUrl: string | null | undefined,
  query: EmbeddedArtQuery | null,
  /** Whether the track may be a library file worth reading (false for AirPlay and casts: a UPnP search per cast track is not worth it). */
  fileLookup = true,
  /** The picture's content key (artKeyOf) when the caller has the node: the measure then reads the thumbnail its card made instead of fetching the origin again under the URL. */
  key?: string,
): string | null {
  const enabled = useStore((s) => s.settings.artFromFiles) && fileLookup;
  // the streamer's cover for this play copied since (main's coverCaptured): asked again
  const playing =
    query && "title" in query ? playKey(query.title, query.artist, query.album) : null;
  const captured = useStore((s) =>
    playing != null && s.coverCaptured?.key === playing ? s.coverCaptured.n : 0,
  );
  // a passing play's (AirPlay, a cast: shared/passingPlay) address can die mid-track while the
  // thumbnail made from it stays, and its id comes back for the next track: the measure is of the
  // address itself, so a dead one reaches the copy main kept
  const passing = useStore(
    (s) => playing != null && passingPlay(framePlay(s.playState, s.nowPlaying)),
  );
  const [best, setBest] = useState<string | null>(serverUrl ?? null);
  const queryKey = query ? JSON.stringify(query) : null;
  const lastServer = useRef(serverUrl);
  const lastAlbum = useRef(albumOf(query));
  const findBest = useEffectEvent(() => {
    // A NEW SERVER PICTURE SHOWS AT ONCE; THE SAME ONE (the next track of an album) keeps what is
    // shown while the file is asked (0.16.0: every track stepped back to the server's small cover
    // and forward to the file's again a moment later, and the wash behind the window flickered).
    // No server picture on either track is the same only within one album: a server that sends no
    // addresses had kept the last album's cover from its file until the next one's arrived
    const album = albumOf(query);
    const sameAlbumWithout = serverUrl == null && album != null && album === lastAlbum.current;
    if (serverUrl !== lastServer.current || !query || (serverUrl == null && !sameAlbumWithout))
      setBest(serverUrl ?? null);
    lastServer.current = serverUrl;
    lastAlbum.current = album;
    if (!query) return;
    let live = true;
    void (async () => {
      // the measure goes through the thumbnail cache's card tier (2026-09-14),
      // never the whole picture: a thumb at its 480 px cap means the original
      // was at least that wide, big enough. Keyed like the card when the caller
      // has the key, so the album header measures the file its card's fetch made.
      // A passing play's is the address drawn: its thumbnail outlives it (above)
      const probe = serverUrl ? (passing ? serverUrl : artSrc(serverUrl, 240, key)) : null;
      const serverWidth = probe ? await naturalWidth(probe) : null;
      if (!live) return;
      // the server's art is big enough: keep it, ask nothing (a passing play's address measured
      // whole, by the bar its thumbnail set, so no surface asks files it didn't before)
      if (
        serverWidth != null &&
        (serverWidth >= SMALL_PX || ((probe !== serverUrl || passing) && serverWidth >= 480))
      ) {
        setBest(serverUrl ?? null);
        return;
      }
      if (enabled) {
        const art = await embedded(query);
        if (!live) return;
        if (art && (serverWidth == null || art.width > serverWidth)) {
          setBest(art.dataUrl);
          return;
        }
      }
      // no server art, or a dead URL: a passing play's cover as main keeps it (its copy, its
      // album's, the archive's: lookups/passingCover)
      if (serverWidth == null && "title" in query) {
        const cover = await tt
          .recentCover(playKey(query.title, query.artist, query.album))
          .catch(() => null);
        if (!live) return;
        if (cover) {
          setBest(cover);
          return;
        }
      }
      // nothing better: the server's own (what was kept from the last track goes)
      setBest(serverUrl ?? null);
    })();
    return () => {
      live = false;
    };
    // queryKey stands for query (a fresh object every render)
  });
  useEffect(() => findBest(), [serverUrl, queryKey, enabled, captured, passing]);
  return best;
}
