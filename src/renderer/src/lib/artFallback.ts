import { useEffect, useState } from "react";
import { tt } from "@/api";
import { Lru } from "@/lib/lru";
import { artSrc } from "@/lib/artSrc";
import { notesRetryIn } from "@/lib/notesRetry";
import { askForTurn } from "@/lib/pageLine";
import { isUnanswered, NOTES_UNANSWERED } from "@shared/model";

/**
 * An album's cover when its own is missing or failed, renderer side: main answers with the same
 * album's cover from another library (0.16.0), else the Cover Art Archive's. One ask per
 * artist|album so a grid of the same artless album asks main exactly once, and settled answers are
 * remembered for the session, a none among them (main's disk cache remembers the archive's across
 * sessions).
 */
const memo = new Lru<string, string | null>(500);

/** The address behind a drawn picture: a thumbnail's own (tt-art's `u`) or a second screen's
 *  (its display server's /api/picture `u`), else as it is. */
const addressOf = (src: string | null | undefined): string | null => {
  if (!src) return null;
  if (!src.startsWith("tt-art://") && !src.startsWith("/api/picture?")) return src;
  try {
    return new URL(src, "http://page.invalid").searchParams.get("u");
  } catch {
    return null;
  }
};

/** One album's ask, and every picture waiting on it. */
interface Ask {
  heard: Set<(url: string | null) => void>;
  /** No picture wants it any more: let go, unless main is already being asked. */
  leave: () => void;
}
const asks = new Map<string, Ask>();

function begin(key: string, artist: string, album: string, failed: string | null): Ask {
  const ask: Ask = { heard: new Set(), leave: () => {} };
  const send = (n: number): void => {
    let sent = false;
    const turn = askForTurn("cover", () => {
      sent = true;
      void tt
        .albumArt(artist, album, failed)
        // a read that failed (a second screen's cap, its app restarting) is no answer either
        .catch(() => NOTES_UNANSWERED)
        .then((got) => {
          turn.done();
          if (!isUnanswered(got)) {
            // another library's cover is an address: drawn through the thumbnail cache, as the
            // album's own would be (the Cover Art Archive's answer is already a data URL)
            const url = got && /^https?:/i.test(got) ? artSrc(got, 240) : got;
            memo.set(key, url);
            asks.delete(key);
            ask.heard.forEach((hear) => hear(url));
            return;
          }
          const wait = ask.heard.size > 0 ? notesRetryIn(null, n) : null;
          if (wait == null) {
            asks.delete(key);
            return;
          }
          const later = setTimeout(() => send(n + 1), wait);
          ask.leave = () => {
            clearTimeout(later);
            asks.delete(key);
          };
        });
    });
    ask.leave = () => {
      if (sent) return;
      turn.done();
      asks.delete(key);
    };
  };
  asks.set(key, ask);
  send(0);
  return ask;
}

/**
 * The album's cover told to `hear`, at once when it is known; what it answers is called when the
 * picture goes. ASKED IN TURN, AND ONLY FOR PICTURES STILL DRAWN (0.20.0, lib/pageLine): a grid asked
 * for all of its missing covers at once, and MusicBrainz's line keeps eight of those waiting, so of 35
 * albums drawn nine were looked up, and the rest, told "none", had no cover until the app was started
 * again. One that went unanswered is asked for again while it is drawn (lib/notesRetry), and by the next
 * to draw it. The album's own failed address is named, so it is never offered back.
 */
export function hearCover(
  artist: string,
  album: string,
  failed: string | null,
  hear: (url: string | null) => void,
): () => void {
  const key = `${artist.toLowerCase()}|${album.toLowerCase()}|${failed ?? ""}`;
  const had = memo.get(key);
  if (had !== undefined) {
    hear(had);
    return () => {};
  }
  const ask = asks.get(key) ?? begin(key, artist, album, failed);
  ask.heard.add(hear);
  return () => {
    ask.heard.delete(hear);
    if (ask.heard.size === 0) ask.leave();
  };
}

/** Resolves to a data URL once known; null while pending or when there is no cover. */
export function useArtFallback(
  ask: { artist: string | null | undefined; album: string | null | undefined } | undefined,
  enabled: boolean,
  failedSrc: string | null = null,
): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const artist = ask?.artist ?? null;
  const album = ask?.album ?? null;
  const failed = addressOf(failedSrc);
  useEffect(() => {
    setUrl(null);
    if (!enabled || !artist || !album) return;
    return hearCover(artist, album, failed, setUrl);
  }, [artist, album, enabled, failed]);
  return url;
}
