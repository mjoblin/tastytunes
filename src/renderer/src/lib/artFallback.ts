import { useEffect, useState } from "react";
import { tt } from "@/api";
import { Lru } from "@/lib/lru";
import { addressOf, artSrc } from "@/lib/artSrc";
import { heardFrom, whenBack } from "@/lib/backAgain";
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

/** How long a picture stays before it is looked up online: a flick through a long list asks for
 *  nothing, and stopping on ten rows asks for ten. MusicBrainz is asked once a second, and every row
 *  that merely passed was in its line. */
export const DWELL_MS = 500;

/** One album's ask, and every picture waiting on it. */
interface Ask {
  heard: Set<(url: string | null) => void>;
  /** No picture wants it any more: let go, unless main is already being asked. */
  leave: () => void;
}
const asks = new Map<string, Ask>();

function begin(key: string, artist: string, album: string, failed: string | null): Ask {
  const ask: Ask = { heard: new Set(), leave: () => {} };
  asks.set(key, ask);
  /** One question to main; whether it was answered. A read that failed (a second screen's cap, its
   *  app restarting) was not. */
  const answered = async (from: typeof tt.albumArt): Promise<boolean> => {
    const got = await from(artist, album, failed).catch(() => NOTES_UNANSWERED);
    if (isUnanswered(got)) return false;
    // another library's cover is an address: drawn through the thumbnail cache, as the album's own
    // would be (the Cover Art Archive's answer is already a data URL)
    const url = got && /^https?:/i.test(got) ? artSrc(got, 240) : got;
    memo.set(key, url);
    asks.delete(key);
    ask.heard.forEach((hear) => hear(url));
    return true;
  };
  /** Asked for online, in its turn, the `n`th time (0 the first). */
  const online = (n: number): void => {
    if (ask.heard.size === 0) return void asks.delete(key);
    let sent = false;
    const turn = askForTurn("cover", () => {
      sent = true;
      void answered((...a) => tt.albumArt(...a)).then((yes) => {
        turn.done();
        if (yes) return heardFrom("musicbrainz");
        if (ask.heard.size === 0) return void asks.delete(key);
        const wait = notesRetryIn(null, n);
        const later = wait == null ? undefined : setTimeout(() => online(n + 1), wait);
        const stop = wait == null ? whenBack("musicbrainz", () => online(n + 1)) : undefined;
        ask.leave = () => {
          clearTimeout(later);
          stop?.();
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
  // what the app has already waits for no turn: another library's, or one looked up before
  void answered((...a) => tt.albumArtHeld(...a)).then((yes) => {
    if (yes) return;
    const dwell = setTimeout(() => online(0), DWELL_MS);
    ask.leave = () => {
      clearTimeout(dwell);
      asks.delete(key);
    };
    if (ask.heard.size === 0) ask.leave();
  });
  return ask;
}

/**
 * The album's cover told to `hear`, at once when it is known; what it answers is called when the
 * picture goes. ASKED IN TURN, AND ONLY FOR PICTURES STILL DRAWN (0.20.0, lib/pageLine): a grid asked
 * for all of its missing covers at once, and MusicBrainz's line keeps eight of those waiting, so of 35
 * albums drawn nine were looked up, and the rest, told "none", had no cover until the app was started
 * again. One that went unanswered is asked for again while it is drawn (lib/notesRetry, then once
 * MusicBrainz is heard from, lib/backAgain). The album's own failed address is named, so it is never
 * offered back.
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
