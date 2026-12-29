import { useEffect, useMemo, useState } from "react";
import { nameKey, trackNames } from "@shared/keys";
import {
  albumOnCopy,
  heartFacts,
  isCompilation,
  type MediaIndexPools,
  type MediaNode,
  playingCopyOf,
  playingIsAlbum,
  readoutDisc,
  type TrackOnCopy,
} from "@shared/model";
import { libraryHeartKey } from "@shared/displayControl";
import type { LibraryShelf } from "@shared/pageLibrary";
import { useStore, type LinerHold, type LinerTab } from "@/store";
import { sameCopy } from "@/lib/albumIdentity";
import { deriveNowPlaying } from "@/lib/format";
import { useAlbumPools, usePoolsWith } from "@/hooks/useIndexPools";
import { onDisplayPage } from "@/lib/onDisplayPage";
import { useHeartsHere } from "@/lib/pageHeart";
import {
  playFactsOf,
  playingNotesNames,
  usePlayFacts,
  type NotesNames,
  type PlayFacts,
} from "@/components/notes/useNotes";

/**
 * WHAT THE LINER NOTES SCREEN IS ABOUT (0.18.0, Liner Notes step 2): the playing track by default.
 * With nothing playing it keeps the last track played this session, so opening the screen between
 * albums shows the record just heard rather than an empty page (never a station, which has no notes:
 * one no longer on is gone, 0.20.0). A track the library holds is found
 * on its album's copy by the rule main reads its release with (shared playingCopyOf, by the play's
 * facts, so of two copies it is the one playing), so the
 * leaves can show the copy's own tracks, measures and plays.
 *
 * HELD (step 3): opened from an album's or an artist's page, or from a track's menu (0.19.0), the
 * screen holds there (the store's linerHold) until its chip, or any plain way to the screen, follows
 * the music again; an album or a track held that turns out to be the one playing is simply followed,
 * and an artist opened while they are the one playing (lib/linerHold heldUnlessPlaying).
 */
export interface LinerSubject {
  title: string;
  artist: string | null;
  album: string | null;
  artUrl: string | null;
  isRadio: boolean;
  /** Length in seconds, when the streamer says. */
  duration: number | null;
  /** Playing now, or the last thing played. */
  playing: boolean;
  /** The names its notes are asked by, by the panel's own rule (components/notes), so the screen
   *  and the panel read one saved answer. */
  notes: NotesNames;
  /** What the screen holds on, from that page or a track's menu; null for a track playing or last
   *  played. */
  held: "album" | "artist" | "track" | null;
  /** A compilation held from its page: its artist is "Various Artists" or the like, so there is no
   *  artist to write about (shared/model isCompilation). */
  compilation?: boolean;
  /** An album held that the library doesn't have: its MusicBrainz release group (its page lists
   *  its tracks and versions from there, with nothing to play). */
  group?: string | null;
  /** A held album's year, as its page knows it (the library's copy says it where there is one). */
  year?: string | null;
  /** An artist held by their MusicBrainz id (a name in credits or a lineup): every lookup of the
   *  Artist tab asks by it, never the name's best match. */
  artistId?: string | null;
}

/** The subject for what plays, from what the play state says of it; null with nothing titled. */
function playingSubject(
  m: {
    title: string | null | undefined;
    subtitle: string | null | undefined;
    album: string | null | undefined;
    artUrl: string | null | undefined;
    isRadio: boolean;
    disc: boolean;
    /** A wired input, whose title is its own name: no subject (format.ts input). */
    input: boolean;
    duration: number | null;
  },
  play: PlayFacts,
): LinerSubject | null {
  const title = m.title?.trim() || null;
  if (!title || m.input) return null;
  return {
    title,
    artist: m.subtitle?.trim() || null,
    album: m.album?.trim() || null,
    artUrl: m.artUrl ?? null,
    isRadio: m.isRadio,
    duration: m.duration,
    playing: true,
    held: null,
    notes: playingNotesNames(
      {
        isRadio: m.isRadio,
        disc: m.disc,
        subtitle: m.subtitle ?? null,
        album: m.album ?? null,
        title: m.title ?? null,
      },
      play,
      true,
    ),
  };
}

/** The last track seen playing this session: what the screen shows once nothing plays. Kept
 *  from the app's start by a subscription, not the screen's mount, so a record played with the
 *  screen closed is the one it opens on. */
let lastPlayed: LinerSubject | null = null;
let lastSeen: { ps: unknown; np: unknown } = { ps: undefined, np: undefined };
useStore.subscribe((s) => {
  if (s.playState === lastSeen.ps && s.nowPlaying === lastSeen.np) return;
  lastSeen = { ps: s.playState, np: s.nowPlaying };
  const meta = deriveNowPlaying(s.playState, s.nowPlaying);
  const md = s.playState?.metadata;
  const now = playingSubject(
    {
      title: meta.title,
      subtitle: meta.subtitle,
      album: meta.album,
      artUrl: meta.artUrl,
      isRadio: meta.isRadio,
      disc: !!meta.disc,
      input: !!meta.input,
      duration: meta.isRadio ? null : (md?.duration ?? null),
    },
    playFactsOf({
      art: md?.art_url ?? null,
      duration: md?.duration ?? null,
      rate: md?.sample_rate ?? null,
      bits: md?.bit_depth ?? null,
    }),
  );
  if (now && !now.isRadio) lastPlayed = now;
});

/** The longest a track's title may wait for its artist and album before it shows as it is, and what
 *  was playing for the next thing's title before it is the last played. */
const STAGE_MS = 2_000;
/** The longest a second screen waits for an album's tracks before it shows what it knows. */
const FIND_MS = 1_500;

/** What the screen is about, and the library's copy of its album with its place on it. */
interface Found {
  subject: LinerSubject | null;
  copy: TrackOnCopy | null;
}

/** What the music is on, whatever the screen holds: the track playing, or the last one played (its
 *  `playing` says which), and the library's copy of its album. */
export type NowOn = Found;

/** What the screen draws: that, with what it is held on and the tab open on it. */
interface Shown extends Found {
  hold: LinerHold | null;
  tab: LinerTab;
}

/** The titles the albums of these names may be under in a library: each as it is, and without the
 *  disc a playing file's own tags add (copiesOfTrack asks for both). */
const titlesOf = (albums: ReadonlyArray<string | null | undefined>): string[] =>
  albums.flatMap((a) => {
    if (!a) return [];
    const disc = readoutDisc(a);
    return disc ? [a, disc.base] : [a];
  });

/** The album titles whose tracks say which copy a hold is on: an album's is the title its library
 *  has it under, where a folder's own name for it is another (albumOnCopy). */
function titlesHeld(hold: LinerHold | null, libraries: readonly LibraryShelf[] | null): string[] {
  if (!hold || "artist" in hold) return [];
  if ("track" in hold) return titlesOf([hold.track.album]);
  const { id, serverUdn, title } = hold.album;
  const library = libraries?.find((p) => p.udn === serverUdn);
  return titlesOf([title, library?.albums.find((a) => a.id === id)?.title]);
}

/**
 * A SECOND SCREEN ASKS FOR AN ALBUM'S TRACKS AS IT TURNS TO IT (0.20.0, usePoolsWith), and until they
 * are in it can't tell an album it is still finding from one the library doesn't have. What showed
 * stands until then, at most FIND_MS, so nothing is drawn one way and then the other; with nothing
 * shown before, `finding`. The window has every track, and is never finding. The whole page stands,
 * its hold and its tab with it: the tab turned at once, and the last page had shown its own album, at
 * its top, until the album pressed came. A tab pressed on the page that stands still turns it.
 */
function useOnceFound(
  found: Found,
  hold: LinerHold | null,
  ready: boolean,
): Shown & { finding: boolean } {
  const tab = useStore((s) => s.linerTab);
  const [last, setLast] = useState<Shown | null>(null);
  const [late, setLate] = useState<LinerSubject | null>(null);
  const { subject, copy } = found;
  const shows = ready || (subject != null && late === subject);
  useEffect(() => {
    if (onDisplayPage() && shows) setLast({ subject, copy, hold, tab });
  }, [subject, copy, hold, tab, shows]);
  useEffect(() => {
    if (ready) return;
    const t = window.setTimeout(() => setLate(subject), FIND_MS);
    return () => window.clearTimeout(t);
  }, [ready, subject]);
  if (shows || !last) return { subject, copy, hold, tab, finding: !shows };
  return { ...last, tab: last.hold === hold ? tab : last.tab, finding: false };
}

export function useLinerSubject(
  /** Whether the library's copy is wanted: the Gallery's material wants it only while the Gallery
   *  shows, so a second screen asks for an album's tracks only when something showing needs them. */
  wantsCopy = true,
): Shown & {
  /** A second screen's app is still being asked for the album's tracks, and nothing showed before. */
  finding: boolean;
  now: NowOn;
} {
  const playState = useStore((s) => s.playState);
  const nowPlaying = useStore((s) => s.nowPlaying);
  const meta = deriveNowPlaying(playState, nowPlaying);
  const duration = meta.isRadio ? null : (playState?.metadata?.duration ?? null);
  const { subtitle, album, artUrl, isRadio } = meta;
  const stoppedDisc = !!meta.disc;
  const input = !!meta.input;
  const play = usePlayFacts();
  const now = useMemo(
    (): LinerSubject | null =>
      playingSubject(
        { title: meta.title, subtitle, album, artUrl, isRadio, disc: stoppedDisc, input, duration },
        play,
      ),
    [meta.title, subtitle, album, artUrl, isRadio, stoppedDisc, input, duration, play],
  );
  // THE TITLE BEFORE ITS NAMES (0.18.0): a track change can name the new title a beat before its
  // artist and album, and for that beat the subject had neither, so the screen dropped its Artist
  // and Album tabs and remounted them (the Artist tab flashed, its pictures asked again). A subject
  // with neither, after one that had them, lets the last whole one stand for that beat, at most
  // STAGE_MS (an artistless track then shows as it is).
  const [lastWhole, setLastWhole] = useState<LinerSubject | null>(null);
  const partial = now != null && !now.isRadio && !now.artist && !now.album;
  useEffect(() => {
    if (now && !now.isRadio && (now.artist || now.album)) setLastWhole(now);
  }, [now]);
  // the title that waited its whole beat: it shows as it is from then
  const [expired, setExpired] = useState<string | null>(null);
  const title = now?.title ?? "";
  useEffect(() => {
    if (!partial) return;
    const t = window.setTimeout(() => setExpired(title), STAGE_MS);
    return () => window.clearTimeout(t);
  }, [partial, title]);
  const waiting = partial && lastWhole != null && expired !== title;
  // BETWEEN TWO THINGS (0.20.0) the streamer names nothing for a beat: what was playing stands for it,
  // or the page would turn to the last track, "Last played" over its title, and back. An input ends it
  // at once: something else is on.
  const [standing, setStanding] = useState<LinerSubject | null>(null);
  useEffect(() => {
    if (now) {
      setStanding(now);
      return;
    }
    const t = window.setTimeout(() => setStanding(null), input ? 0 : STAGE_MS);
    return () => window.clearTimeout(t);
  }, [now, input]);
  const subject = useMemo(
    () =>
      (waiting ? lastWhole : now) ??
      (input ? null : standing) ??
      (lastPlayed ? { ...lastPlayed, playing: false } : null),
    [now, waiting, lastWhole, input, standing],
  );
  // the hold is the screen's own: read only while Liner Notes shows, so one left behind (Back to
  // the Library, a name followed out) never steers display mode's Gallery or Now Playing's tile
  const hold = useStore((s) => (s.screen === "liner-notes" ? s.linerHold : null));
  const releaseLinerHold = useStore((s) => s.releaseLinerHold);
  const wanted = wantsCopy && ((subject != null && !subject.isRadio) || hold != null);
  const libraries = useAlbumPools(wanted);
  const titles = useMemo(
    () => [
      ...(subject && !subject.isRadio && subject.artist ? titlesOf([subject.album]) : []),
      ...titlesHeld(hold, libraries),
    ],
    [subject, hold, libraries],
  );
  const { pools, ready } = usePoolsWith(titles, wanted);
  // the copy playing, by the play's facts: the rule main reads its release by (playingCopyOf); on a
  // second screen by what the app says, where it may control
  const told = useHeartsHere()?.playing?.album ?? null;
  const foundCopy = useMemo(() => {
    if (!subject || subject.isRadio || !subject.artist || !pools) return null;
    const query = {
      artist: subject.artist,
      title: subject.title,
      album: subject.album,
      duration: subject.duration,
    };
    const said = (a: MediaNode): boolean =>
      a.serverUdn != null && libraryHeartKey(a.serverUdn, a.id) === told;
    return playingCopyOf(
      { ...query, facts: subject.notes.facts },
      pools,
      told == null ? null : said,
    );
  }, [subject, pools, told]);
  // A TRACK CHANGE ARRIVES IN STAGES (the new title a beat before its length, the old length
  // riding with it): for that beat the track is on no copy, and everything the copy carries would
  // go and come back. While the album is the same, the copy last found stands, the track's place
  // on it by its title.
  const [lastCopy, setLastCopy] = useState<TrackOnCopy | null>(null);
  useEffect(() => {
    if (foundCopy) setLastCopy(foundCopy);
  }, [foundCopy]);
  const playingCopy = useMemo(() => {
    if (foundCopy) return foundCopy;
    if (!lastCopy || !subject || subject.isRadio || !subject.album) return null;
    if (!playingIsAlbum(subject.album, lastCopy.album.title)) return null;
    const at = lastCopy.tracks.findIndex((t) => nameKey(t.title) === nameKey(subject.title));
    return at >= 0 ? { ...lastCopy, at } : null;
  }, [foundCopy, lastCopy, subject]);
  const heldCopy = useMemo(() => (hold && pools ? copyOfHold(hold, pools) : null), [hold, pools]);
  // the album or the track held is the one playing: follow it (so the next one is followed too)
  const heldPlaying =
    subject?.playing === true &&
    hold != null &&
    ("track" in hold
      ? !subject.isRadio && trackNames(subject) === trackNames(hold.track)
      : heldCopy != null && sameCopy(playingCopy, heldCopy));
  useEffect(() => {
    if (heldPlaying) releaseLinerHold();
  }, [heldPlaying, releaseLinerHold]);
  const held = useMemo(() => (hold ? heldSubject(hold) : null), [hold]);
  const found = useMemo(
    (): Found =>
      held && !heldPlaying ? { subject: held, copy: heldCopy } : { subject, copy: playingCopy },
    [held, heldPlaying, heldCopy, subject, playingCopy],
  );
  const nowOn = useMemo((): NowOn => ({ subject, copy: playingCopy }), [subject, playingCopy]);
  return { ...useOnceFound(found, hold, ready), now: nowOn };
}

/** The library's copy of what the screen holds on: an album by its page's node, a track on the copy
 *  its own facts name (playingCopyOf, the rule a playing track is found by); an artist has none. */
function copyOfHold(hold: LinerHold, pools: MediaIndexPools[]): TrackOnCopy | null {
  if ("album" in hold) return albumOnCopy(hold.album, pools);
  if (!("track" in hold) || !hold.track.artist) return null;
  const { artist, title, album, durationSecs } = hold.track;
  return playingCopyOf(
    { artist, title, album, duration: durationSecs, facts: heartFacts(hold.track) },
    pools,
  );
}

/** The subject a way in holds on: an album (its page's node), a track (its menu's), or an artist by
 *  name. */
function heldSubject(hold: LinerHold): LinerSubject {
  const none = { isRadio: false, duration: null, playing: false };
  if ("track" in hold) {
    const { title, album, artUrl, durationSecs } = hold.track;
    const artist = hold.track.artist?.trim() || null;
    return {
      ...none,
      title,
      artist,
      album,
      artUrl,
      duration: durationSecs,
      notes: { artist, album, title, duration: durationSecs, facts: heartFacts(hold.track) },
      held: "track",
    };
  }
  if ("album" in hold) {
    const a = hold.album;
    const artist = a.artist?.trim() || null;
    return {
      ...none,
      compilation: isCompilation(a),
      title: a.title,
      artist,
      album: a.title,
      artUrl: a.artUrl ?? null,
      notes: { artist, album: a.title, title: null, duration: null },
      held: "album",
      group: hold.group ?? null,
      year: a.year ?? null,
      artistId: hold.artistMbid ?? null,
    };
  }
  return {
    ...none,
    title: hold.artist,
    artist: hold.artist,
    album: null,
    artUrl: null,
    notes: { artist: hold.artist, album: null, title: null, duration: null },
    held: "artist",
    artistId: hold.mbid ?? null,
  };
}
