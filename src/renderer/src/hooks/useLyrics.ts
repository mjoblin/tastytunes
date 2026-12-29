import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LyricsQuery, LyricsResult } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { heardFrom, whenBack } from "@/lib/backAgain";
import { deriveNowPlaying } from "@/lib/format";
import { parseLrc, type SyncedLine } from "@shared/lrc";

// the lines are read in shared (the export for an agent reads them too); kept here for callers
export { parseLrc, type SyncedLine };

/** "unreachable": lrclib.net didn't answer, asked again and still nothing (not "none", which is
 *  LRCLIB's own answer that it has no lyrics). */
export type LyricsStatus = "loading" | "ready" | "none" | "unreachable";

/** A lookup that never reached LRCLIB is asked again after these waits, in seconds, while the
 *  track stays, and reads as loading meanwhile; the first failure said "No lyrics found" until the
 *  line was toggled off and on. Main keeps no failure, so each is a real
 *  ask. Then it says lrclib.net didn't answer, and asks once it is heard from (lib/backAgain). */
const RETRY_SECS = [5, 15, 45];

/** Why the lines of a track that plays stand still, wherever they are shown whole: without it,
 *  plain words read as broken timing. */
export const NO_TIMING = "No timing data for this track, so the lines won't follow along.";

/**
 * Two-phase crossfade for a changing text line: fade the old text out
 * (~180ms), swap, fade the new in. Pure opacity — the kind of fade the
 * reduced-motion pass deliberately keeps.
 */
export function useFadedText(text: string, fade = true): { shown: string; visible: boolean } {
  const [shown, setShown] = useState(text);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    if (text === shown) return;
    // Hidden window: timers are throttled to a crawl (Chromium intensive
    // throttling) — the fade's "show again" step would lag by minutes and the
    // line would sit at opacity 0. Nobody's watching; swap instantly. And a
    // caller that wants no fade (the lyric line beyond Now Playing under
    // reduced motion) swaps instantly too.
    if (document.hidden || !fade) {
      setShown(text);
      setVisible(true);
      return;
    }
    setVisible(false);
    const t = setTimeout(() => {
      setShown(text);
      setVisible(true);
    }, 180);
    return () => clearTimeout(t);
  }, [text, shown, fade]);
  return { shown, visible };
}

/** The track a lookup is of (null: none to ask about), held by identity: a new one asks from the
 *  start. */
interface Asked {
  query: LyricsQuery | null;
}

interface Answer {
  of: Asked;
  status: LyricsStatus;
  result: LyricsResult | null;
}
const UNANSWERED = { status: "loading", result: null } as const;

/** ONE TRACK'S LYRICS, ASKED AND ASKED AGAIN: the lookup under the playing track's (useLyrics) and
 *  any other's (useTrackLyrics, 0.19.0), its retries and its answer read into lines. */
function useLookup(asked: Asked): {
  status: LyricsStatus;
  result: LyricsResult | null;
  synced: SyncedLine[] | null;
  refresh(): void;
} {
  // the answer with the track it is of (0.20.0): kept apart, the last track's lines stood under
  // the next until its own came. The same track asked again (a refresh) keeps its lines meanwhile
  const [answer, setAnswer] = useState<Answer>({ of: asked, status: "loading", result: null });
  const [fetchNonce, setFetchNonce] = useState(0);
  const forceRef = useRef(false);
  // the retries spent on the query asked; a new track (or a refresh) starts again
  const retried = useRef<{ for: Asked | null; n: number }>({ for: null, n: 0 });

  useEffect(() => {
    if (!asked.query) {
      setAnswer({ of: asked, status: "none", result: null });
      return;
    }
    const setStatus = (status: LyricsStatus): void =>
      setAnswer((a) => ({ of: asked, status, result: a.of === asked ? a.result : null }));
    const force = forceRef.current;
    forceRef.current = false;
    if (retried.current.for !== asked || force) retried.current = { for: asked, n: 0 };
    let stale = false;
    let again: ReturnType<typeof setTimeout> | undefined;
    let leave = (): void => {};
    // one whose waits are spent says so until it is answered, not "loading" at each ask
    setAnswer((a) =>
      a.of === asked && a.status === "unreachable" && !force
        ? a
        : { of: asked, status: "loading", result: a.of === asked ? a.result : null },
    );
    void tt
      .fetchLyrics(asked.query, force)
      // a question cut off (a second screen's Wi-Fi gone, or the screen locked) got no answer
      // either, and is asked again the same way (0.20.0): "none" stood until the next track
      .catch(() => "unreachable" as const)
      .then((res) => {
        if (stale) return;
        if (res === "unreachable") {
          const wait = RETRY_SECS[retried.current.n];
          if (wait == null) {
            setStatus("unreachable");
            leave = whenBack("lrclib", () => setFetchNonce((n) => n + 1));
            return;
          }
          retried.current.n++;
          again = setTimeout(() => setFetchNonce((n) => n + 1), wait * 1000);
          return;
        }
        heardFrom("lrclib");
        const has = res && (res.plain || res.synced || res.instrumental);
        setAnswer({ of: asked, status: has ? "ready" : "none", result: res });
      });
    return () => {
      stale = true;
      clearTimeout(again);
      leave();
    };
  }, [asked, fetchNonce]);

  const refresh = useCallback(() => {
    forceRef.current = true;
    setFetchNonce((n) => n + 1);
  }, []);

  const { status, result } = answer.of === asked ? answer : UNANSWERED;
  const synced = useMemo(() => (result?.synced ? parseLrc(result.synced) : null), [result]);
  return { status, result, synced, refresh };
}

/** The lyrics of a track by its names, playing or not (Liner Notes' Track tab): no line is being
 *  sung. */
export function useTrackLyrics({ artist, title, album, duration }: LyricsQuery): {
  status: LyricsStatus;
  result: LyricsResult | null;
  synced: SyncedLine[] | null;
} {
  const asked = useMemo(
    () => ({ query: { artist, title, album, duration } }),
    [artist, title, album, duration],
  );
  return useLookup(asked);
}

/**
 * Lyrics for the current track (fetched via main, cached there), plus the
 * playhead-synced current line. Shared by the full panel and the inline line;
 * they never render together, so at most one instance ticks at a time.
 */
export function useLyrics(): {
  status: LyricsStatus;
  result: LyricsResult | null;
  synced: SyncedLine[] | null;
  currentIndex: number;
  isRadio: boolean;
  hasQuery: boolean;
  /** User-driven re-fetch that bypasses the main-process cache. */
  refresh(): void;
} {
  const playState = useStore((s) => s.playState);
  const nowPlaying = useStore((s) => s.nowPlaying);
  const playhead = useStore((s) => s.playhead);

  const meta = deriveNowPlaying(playState, nowPlaying);
  const duration = playState?.metadata?.duration ?? null;
  // a track only: a stopped disc's title is its album's, and was asked about as a song's
  const artist = meta.track?.artist ?? null;
  const title = meta.track?.title ?? null;
  const hasQuery = !!artist && !!title;
  const trackKey = `${artist}|${title}|${meta.album}|${duration}`;

  // Track-change metadata arrives in STAGES (title first, duration a beat
  // later — live-proven). Fetching on the first twitch asked LRCLIB with the
  // PREVIOUS track's duration; the sync-trust window then rejects the true
  // record, and the degraded plain/miss result gets cached under a poisoned
  // key (193 such pairs found in one real cache). Let metadata settle before
  // asking — one query per track, with the duration that belongs to it.
  const [settled, setSettled] = useState<Asked & { key: string }>(() => ({
    key: trackKey,
    query: artist && title ? { artist, title, album: meta.album, duration } : null,
  }));
  useEffect(() => {
    if (settled.key === trackKey) return;
    const t = setTimeout(
      () =>
        setSettled({
          key: trackKey,
          query: artist && title ? { artist, title, album: meta.album, duration } : null,
        }),
      750,
    );
    return () => clearTimeout(t);
    // trackKey is these four joined, so listing them asks nothing more
  }, [trackKey, settled.key, artist, duration, meta.album, title]);

  const { status, result, synced, refresh } = useLookup(settled);

  // Interpolated playhead, ticking only while synced lyrics are on screen.
  const [positionSecs, setPositionSecs] = useState<number | null>(null);
  const playing = playState?.state === "play";
  useEffect(() => {
    if (!synced) return;
    const tick = (): void => {
      if (playhead == null) {
        setPositionSecs(null);
        return;
      }
      setPositionSecs(playing ? playhead.secs + (Date.now() - playhead.at) / 1000 : playhead.secs);
    };
    tick();
    const timer = setInterval(tick, 400);
    return () => clearInterval(timer);
  }, [synced, playhead, playing]);

  const currentIndex = useMemo(() => {
    if (!synced || positionSecs == null) return -1;
    let idx = -1;
    for (let i = 0; i < synced.length; i++) {
      if (synced[i].t <= positionSecs) idx = i;
      else break;
    }
    return idx;
  }, [synced, positionSecs]);

  // While the settle timer runs, the previous track's lyrics are stale —
  // report loading (and hand the panel no lines) rather than showing them.
  const settling = settled.key !== trackKey;
  return {
    status: settling ? "loading" : status,
    result: settling ? null : result,
    synced: settling ? null : synced,
    currentIndex: settling ? -1 : currentIndex,
    isRadio: meta.isRadio,
    hasQuery,
    refresh,
  };
}
