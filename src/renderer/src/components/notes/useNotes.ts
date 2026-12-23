import { useEffect, useMemo, useRef, useState } from "react";
import {
  isUnanswered,
  playingFacts,
  type AlbumInfo,
  type AlbumNotesRef,
  type CopyFacts,
  type NotesUnanswered,
  type TrackInfo,
  type TrackInfoQuery,
} from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import type { NowPlayingMeta } from "@/lib/format";
import { answeredOrHad, recall } from "@/lib/rememberedAnswers";
import { heardOf, wentUnanswered } from "@/lib/askAgain";
import { notesRetryIn } from "@/lib/notesRetry";
import { sameAlbum, type AlbumIdentity } from "@/lib/albumIdentity";

/**
 * THE NOTES' ONE ASKING HOME (0.18.0, Liner Notes step 3): how a view asks main for a track's and
 * an album's notes, so Now Playing's Liner notes panel and the Liner Notes screen ask the same
 * question the same way and read the same saved answer (main keeps it). An artist's notes are
 * asked through the artist's own home (components/media/ArtistAbout useArtistAbout), which the
 * artist's page reads as well.
 */

/** The names the notes are asked by. */
export interface NotesNames {
  artist: string | null;
  album: string | null;
  title: string | null;
  /** The track's length in seconds, when the streamer says. */
  duration: number | null;
  /** What the play says of the copy playing (shared/model playingFacts): main reads the release of
   *  that copy, as the screen shows it. */
  facts?: CopyFacts;
}

/**
 * The names the notes of what is playing are asked by: none for a station, no track for a stopped
 * disc (its title is its album's), none at all with Liner notes off. One rule for the panel and the
 * Liner Notes screen, so the two ask main one question.
 */
export function playingNotesNames(
  meta: Pick<NowPlayingMeta, "isRadio" | "subtitle" | "album" | "title"> & { disc?: unknown },
  play: PlayFacts,
  enabled: boolean,
): NotesNames {
  const artist = meta.isRadio || !enabled ? null : meta.subtitle;
  const album = meta.isRadio || !enabled ? null : meta.album;
  // a stopped disc's title is its album's, no track's
  const title = meta.isRadio || meta.disc || !enabled ? null : meta.title;
  if (meta.isRadio) return { artist, album, title, duration: null };
  return { artist, album, title, duration: play.duration, facts: play.facts };
}

/** What the play state says of the track playing: its length, and the facts of its copy. */
export interface PlayFacts {
  duration: number | null;
  facts: CopyFacts;
}

/** A track's question, when its names make one. */
export function notesQueryOf(n: NotesNames): TrackInfoQuery | null {
  return n.artist && n.title
    ? {
        artist: n.artist,
        title: n.title,
        album: n.album ?? null,
        duration: n.duration,
        ...(n.facts ? { facts: n.facts } : {}),
      }
    : null;
}

/** The play state's fact fields, as one value a memo can key on (the play state is a new object
 *  at every push). */
export function usePlayFacts(): PlayFacts {
  const art = useStore((s) => s.playState?.metadata?.art_url ?? null);
  const duration = useStore((s) => s.playState?.metadata?.duration ?? null);
  const rate = useStore((s) => s.playState?.metadata?.sample_rate ?? null);
  const bits = useStore((s) => s.playState?.metadata?.bit_depth ?? null);
  return useMemo(() => playFactsOf({ art, duration, rate, bits }), [art, duration, rate, bits]);
}

/** The play's facts from what the play state says (usePlayFacts' rule, for a reader outside a
 *  component). */
export function playFactsOf(m: {
  art: string | null;
  duration: number | null;
  rate: number | null;
  bits: number | null;
}): PlayFacts {
  return {
    duration: m.duration,
    facts: playingFacts({
      art_url: m.art,
      duration: m.duration,
      sample_rate: m.rate,
      bit_depth: m.bits,
    }),
  };
}

export type NotesStatus = "loading" | "ready" | "none";
export interface Notes<T> {
  status: NotesStatus;
  info: T | null;
  /** The notes shown came in part and no more asks are coming while the view stays (the view says
   *  some details are missing; lib/notesRetry). */
  partial: boolean;
  /** MusicBrainz never answered and there is nothing to show: "again" while another ask is coming
   *  (lib/notesRetry), "spent" once the asks are spent, the next visit asking again. Null
   *  otherwise: a settled none is nothing on record and says nothing. */
  unanswered: "again" | "spent" | null;
  /** Asked again past main's cache (Refresh details), what is shown standing until it lands. */
  refreshing: boolean;
}

/**
 * A track change while a track's notes are shown waits this long before asking MusicBrainz:
 * skipping through a queue must not stack searches behind the shared 1 rps gate (they would
 * starve the other notes too). Showing them at all is intent and asks at once.
 */
export const TRACK_SETTLE_MS = 2000;

/**
 * Ask while active, for the thing named by key. A change of key while shown waits settleMs (a
 * skip); becoming active asks at once. A new refresh count asks past main's cache, once, by the
 * view that is showing, its notes standing meanwhile (refreshing says it is asking); again asks once more without counting as a change (a length arriving
 * after the title, a release chosen), the notes shown standing while it does. Notes had before
 * for the key (lib/rememberedAnswers, under `kind`) show at once while they are asked again. Notes
 * that came in part, or not at all, are asked again while the view stays on them (lib/notesRetry),
 * what is shown standing until a fuller answer replaces it.
 */
function useNotesAsk<T extends { incomplete?: boolean }>(
  /** What is asked, naming its answers in the screen's memory ("album-notes"). */
  kind: string,
  key: string | null,
  ask: (force: boolean) => Promise<T | NotesUnanswered | null>,
  {
    active,
    refresh,
    settleMs = 0,
    again = "",
  }: {
    active: boolean;
    refresh: number;
    settleMs?: number;
    again?: string;
  },
): Notes<T> {
  const [got, setGot] = useState<{
    key: string;
    status: NotesStatus;
    info: T | null;
    /** Asked past main's cache, the answer still on its way. */
    refreshing?: boolean;
    /** Another ask is coming for these notes (they came in part, or not at all). */
    retrying?: boolean;
    /** MusicBrainz never answered this ask (main's NotesUnanswered). */
    unanswered?: boolean;
  } | null>(null);
  const askRef = useRef(ask);
  askRef.current = ask;
  const shownKey = useRef<string | null>(null);
  const seenRefresh = useRef(refresh);
  useEffect(() => {
    if (!active) {
      // shown again later asks at once, and a refresh made elsewhere is not this view's to force
      shownKey.current = null;
      seenRefresh.current = refresh;
      return;
    }
    if (!key) return;
    const settle = shownKey.current !== null && shownKey.current !== key ? settleMs : 0;
    shownKey.current = key;
    const force = seenRefresh.current !== refresh;
    seenRefresh.current = refresh;
    let stale = false;
    // asked again for the notes shown (a length, a release, a refresh asked for): they stand while
    // it is
    setGot((g) =>
      g?.key === key && g.status === "ready"
        ? { ...g, refreshing: force }
        : { key, status: "loading", info: null, refreshing: force },
    );
    let timer = 0;
    const askAfter = (wait: number, force: boolean, asked: number): void => {
      timer = window.setTimeout(() => {
        // an ask MusicBrainz never answered is a failed ask: the notes had stand, never kept as
        // "none" (lib/rememberedAnswers), and the view can say it went unanswered
        let unanswered = false;
        const answer = askRef.current(force).then((v) => {
          heardOf(kind, key, isUnanswered(v) ? "unanswered" : "answered");
          if (!isUnanswered(v)) return v;
          unanswered = true;
          throw new Error("unanswered");
        });
        void answeredOrHad(kind, key, answer).then((info) => {
          if (stale) return;
          const next = notesRetryIn(unanswered ? null : info, asked);
          setGot({
            key,
            status: info ? "ready" : "none",
            info,
            retrying: next != null,
            unanswered,
          });
          // in part or not at all: asked again while the view stays, never past main's cache
          if (next != null) askAfter(next, false, asked + 1);
        });
      }, wait);
    };
    askAfter(settle, force, 0);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [kind, key, active, refresh, settleMs, again]);
  if (!key)
    return { status: "none", info: null, partial: false, unanswered: null, refreshing: false };
  const refreshing = got?.key === key && !!got.refreshing;
  if (got?.key === key && got.status !== "loading")
    return {
      status: got.status,
      info: got.info,
      partial: !!got.info?.incomplete && !got.retrying,
      unanswered: got.unanswered && !got.info ? (got.retrying ? "again" : "spent") : null,
      refreshing,
    };
  // asking: the notes had before, where there were any; what MusicBrainz last left unanswered says
  // so at once, never drawn at every visit as asked for the first time (lib/askAgain)
  const had = recall<T>(kind, key);
  const silent = had === undefined && wentUnanswered(kind, key);
  return {
    status: had !== undefined ? "ready" : silent ? "none" : "loading",
    info: had ?? null,
    partial: false,
    unanswered: silent ? "again" : null,
    refreshing,
  };
}

/** A track's notes: its summary, first release, credits and video, by its names and length. A
 *  release chosen for its album asks again (main forgot the track's answer). */
export function useTrackNotes(
  query: TrackInfoQuery | null,
  { active, refresh }: { active: boolean; refresh: number },
): Notes<TrackInfo> {
  const releaseNonce = useStore((s) => s.releaseNonce);
  const key = query ? `${query.artist}|${query.album ?? ""}|${query.title}` : null;
  return useNotesAsk(
    "track-notes",
    key,
    (force) => (query ? tt.fetchTrackInfo(query, force) : Promise.resolve(null)),
    {
      active,
      refresh,
      settleMs: TRACK_SETTLE_MS,
      again: `${query?.duration ?? ""}|${releaseNonce}`,
    },
  );
}

/** An album's notes: its summary, kind, label, neighbors and credits. `ref` names the copy the
 *  asker shows (a page's album, or the playing track's copy): main reads a matched copy's notes by
 *  its release group, a missing album's by the group it is held by, the rest by the names. A track
 *  change within the album asks nothing more. `of` is which album it is (lib/albumIdentity): its
 *  notes are kept under it, never under its names alone, so one album's never stand under another
 *  of the same name; while its copy becomes known, or another copy of it is asked, the notes shown
 *  stand. The copy's match landing or changing (`release`, the matched release's id when the asker
 *  knows it) and a release chosen in the chooser (the store's releaseNonce) ask again, so the notes
 *  follow the match. */
export function useAlbumNotes(
  artist: string | null,
  album: string | null,
  {
    active,
    refresh,
    ref,
    of,
    release = "",
  }: {
    active: boolean;
    refresh: number;
    ref?: AlbumNotesRef;
    of: AlbumIdentity | null;
    release?: string | null;
  },
): Notes<AlbumInfo> {
  const releaseNonce = useStore((s) => s.releaseNonce);
  const key = artist && album && of ? `${artist}|${album}|${of.key}` : null;
  const notes = useNotesAsk(
    "album-notes",
    key,
    (force) =>
      artist && album ? tt.fetchAlbumInfo(artist, album, force, ref) : Promise.resolve(null),
    { active, refresh, again: `${release ?? ""}|${releaseNonce}` },
  );
  // the last notes shown, and which album's: another copy of that album, asked about under its own
  // key, keeps them until its own land
  const [shown, setShown] = useState<{ of: AlbumIdentity; key: string; info: AlbumInfo } | null>(
    null,
  );
  const latest = useRef(of);
  useEffect(() => {
    latest.current = of;
  });
  const { info } = notes;
  useEffect(() => {
    if (key && info && latest.current) setShown({ of: latest.current, key, info });
  }, [key, info]);
  const waiting = notes.status === "loading" || notes.unanswered != null;
  if (key && waiting && shown && shown.key !== key && sameAlbum(shown.of, of))
    return {
      status: "ready",
      info: shown.info,
      partial: false,
      unanswered: null,
      refreshing: notes.refreshing,
    };
  return notes;
}
