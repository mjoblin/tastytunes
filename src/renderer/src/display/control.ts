import { useSyncExternalStore } from "react";
import { nameKey } from "@shared/keys";
import { playingIsAlbum, type MediaNode } from "@shared/model";
import { QUEUE_AFTER } from "@shared/displayControl";
import type {
  DisplayControl,
  DisplayControlAnswer,
  DisplayHeartAsk,
  DisplayLibraryAsk,
  DisplayVerb,
  SleepChoice,
} from "@shared/displayControl";

/**
 * THE PAGE'S OWN CALL FOR ITS OWN BUTTONS (0.17.0, controls on the other screens). The bridge's
 * `command` still answers nothing (display/webBridge): the Display tree calls it in places built for
 * the window, and each would become a remote the day the bridge forwarded it. This is the only way
 * a screen steers: one of the fixed verbs (shared/displayControl), posted to the display server's
 * one write route, which checks the screen and asks the app. The page seeks through it too, with
 * its own bar (step four), never through the window's strip.
 *
 * Where this screen stands arrives on its own line of the live channel (display/live): off, ask,
 * asking, declined or allowed, with the volume and the next track when allowed. Each line brings
 * the app's clock too, and the page keeps how far it is from its own (appNow): the sleep timer
 * runs out by the app's clock, and a TV's or an old tablet's can be minutes off.
 */

const OFF: DisplayControl = {
  state: "off",
  volume: null,
  next: null,
  queue: null,
  presets: null,
  playlists: null,
  wake: null,
  resume: null,
  standby: false,
  sleep: null,
};
let control: DisplayControl = OFF;
const heard = new Set<() => void>();
/** How far the app's clock is ahead of this browser's, in ms (behind when below zero), as the last
 *  line from the app said. */
let appAhead = 0;

/** A line from the app: where this screen stands, and the app's clock as it went out (`pageNow`,
 *  this browser's clock as it arrived). */
export function hearControl(next: DisplayControl, pageNow: number = Date.now()): void {
  if (typeof next.now === "number" && Number.isFinite(next.now)) appAhead = next.now - pageNow;
  tell(next);
}

/** The app's time now, ms since the epoch: this browser's clock moved by the last line's word. */
export const appNow = (pageNow: number = Date.now()): number => pageNow + appAhead;

function tell(next: DisplayControl): void {
  control = next;
  for (const l of heard) l();
}

/** THE VOLUME ON A LINE OF ITS OWN (0.18.0): the streamer's level, the limit and mute, heard apart
 *  from where the screen stands (display/live's volume event; the control line carries none), so a
 *  step draws again only what shows the volume, never the page from its root. */
type Volume = DisplayControl["volume"];
let volume: Volume = null;
const volumeHeard = new Set<() => void>();
const onVolume = (l: () => void): (() => void) => {
  volumeHeard.add(l);
  return () => volumeHeard.delete(l);
};

export function hearVolume(next: Volume): void {
  volume = next;
  for (const l of volumeHeard) l();
}

/** The volume, for what shows it. */
export const useVolume = (): Volume =>
  useSyncExternalStore(
    onVolume,
    () => volume,
    () => volume,
  );

/** Whether there is a volume here at all, for what only places it: drawn again when it comes or
 *  goes, never at a step. */
export const useVolumeHere = (): boolean =>
  useSyncExternalStore(
    onVolume,
    () => volume != null,
    () => volume != null,
  );

/** THE LIBRARY'S FAVORITES ON A LINE OF THEIR OWN (0.20.0, display/live's hearts event): what Liner
 *  Notes' hearts are lit by, the same set until the app says another. */
const NO_HEARTS: ReadonlySet<string> = new Set();
let hearts = NO_HEARTS;
const heartsHeard = new Set<() => void>();

export function hearHearts(next: DisplayControl["hearts"]): void {
  hearts = next?.length ? new Set(next) : NO_HEARTS;
  for (const l of heartsHeard) l();
}

export const useLibraryHearts = (): ReadonlySet<string> =>
  useSyncExternalStore(
    (l) => {
      heartsHeard.add(l);
      return () => heartsHeard.delete(l);
    },
    () => hearts,
  );

export function useControl(): DisplayControl {
  return useSyncExternalStore(
    (l) => {
      heard.add(l);
      return () => heard.delete(l);
    },
    () => control,
  );
}

/** Whether this browser has a touch screen: an iPad's Safari says it is a Mac otherwise. */
export const touchScreen = (): boolean =>
  typeof navigator !== "undefined" && navigator.maxTouchPoints > 1;

/** How long a post waits for the app's answer: a tap made while the app is out of reach is given
 *  up, never left pending to land later on whatever is playing then. */
export const POST_MS = 4_000;

/** One verb to the app (`id`: the queue row playQueue plays, the preset playPreset plays). The
 *  answer says whether it was done, or why not (the screen asked the app, the app said not now,
 *  the source can't do it); null when the app couldn't be reached or didn't answer in POST_MS. */
/** The verbs a button or a key sends: all but a seek, which carries its point (seekTo), a
 *  playlist, which carries its own id (playPlaylist, deletePlaylist), the queue's, its name
 *  (saveQueue), a track moved in it, where to (moveQueue), the sleep timer, its length (sleepIn), and a heart, what it is on (setHeart). */
export type ButtonVerb = Exclude<
  DisplayVerb,
  | "seek"
  | "favorite"
  | "unfavorite"
  | "playPlaylist"
  | "deletePlaylist"
  | "playAlbum"
  | "playTrack"
  | "queueAlbum"
  | "queueTrack"
  | "saveQueue"
  | "moveQueue"
  | "playFavorite"
  | "playStation"
  | "switchSource"
  | "sleep"
>;

export const steer = (verb: ButtonVerb, id?: number): Promise<DisplayControlAnswer | null> =>
  post({ verb, ...(id != null ? { id } : {}) });

/** A turn's steps of the volume in one post (display/volumeAsk): `count` steps up or down, held to
 *  the volume limit by main as every step is. */
export const stepVolume = (up: boolean, count: number): Promise<DisplayControlAnswer | null> =>
  post({ verb: up ? "volumeUp" : "volumeDown", count });

/** A seek to a point in the playing track (step four), in seconds from its start: one for each
 *  lift of a finger, never a stream during a drag (components/media/Waveform's PageSeekBar). */
export const seekTo = (secs: number): Promise<DisplayControlAnswer | null> =>
  post({ verb: "seek", secs });

/** What plays, or an album or a track of the library, made one of the app's favorites (`on`) or
 *  taken off them: which of the two is said, never a toggle. */
export const setHeart = (
  on: boolean,
  heart: DisplayHeartAsk,
): Promise<DisplayControlAnswer | null> => post({ verb: on ? "favorite" : "unfavorite", heart });

/** One of the app's playlists, by its id: the window's Play, which replaces the queue. */
export const playPlaylist = (id: string): Promise<DisplayControlAnswer | null> =>
  post({ verb: "playPlaylist", id });

/** One of the app's playlists deleted, by its id, once the page has asked (DeletePlaylistCard). */
export const deletePlaylist = (id: string): Promise<DisplayControlAnswer | null> =>
  post({ verb: "deletePlaylist", id });

/** An album of the library, from the Liner Notes Album tab: the window's Play, which replaces the
 *  queue. */
export const playAlbum = (album: DisplayLibraryAsk): Promise<DisplayControlAnswer | null> =>
  post({ verb: "playAlbum", album });

/** A track of the library, from its own page in Liner Notes: the window's Play now, which keeps the
 *  queue. */
export const playTrack = (track: DisplayLibraryAsk): Promise<DisplayControlAnswer | null> =>
  post({ verb: "playTrack", track });

/** An album of the library, from the Liner Notes Album tab, added to the end of the queue. */
export const queueAlbum = (album: DisplayLibraryAsk): Promise<DisplayControlAnswer | null> =>
  post({ verb: "queueAlbum", album });

/** A track of the library, from its own page in Liner Notes, added to the end of the queue. */
export const queueTrack = (track: DisplayLibraryAsk): Promise<DisplayControlAnswer | null> =>
  post({ verb: "queueTrack", track });

/** A track of the queue moved to just below another, or just above it. */
export const moveQueue = (
  id: number,
  beside: number,
  below: boolean,
): Promise<DisplayControlAnswer | null> => post({ verb: "moveQueue", id, beside, below });

/** The queue kept as one of the app's playlists, by the name it was given here. */
export const saveQueue = (playlistName: string): Promise<DisplayControlAnswer | null> =>
  post({ verb: "saveQueue", playlistName });

/** How long an add the app took waits to be seen in the queue: the streamer's wake, the search for
 *  the track or album and the queue's write come after the app's "done". */
const JOIN_MS = 30_000;
/** And where the queue is too long for its end to be on this screen, so nothing would be seen. */
const UNSEEN_MS = 2_500;

/** What the queue this screen was sent holds, before an add (joined). */
export const queueHeld = (): ReadonlySet<number> => new Set((control.queue ?? []).map((r) => r.id));

/** WHETHER AN ADD REACHED THE QUEUE: a row of it that wasn't there before, by the streamer's own ids,
 *  on a line from the app: a track's by its title, an album's by the album it names; false once
 *  JOIN_MS pass with none. */
export function joined(
  of: Pick<MediaNode, "title" | "isContainer">,
  had: ReadonlySet<number>,
): Promise<boolean> {
  const seesEnd = had.size <= QUEUE_AFTER;
  const there = (): boolean =>
    (control.queue ?? []).some(
      (r) =>
        !had.has(r.id) &&
        (of.isContainer
          ? playingIsAlbum(r.album, of.title)
          : nameKey(r.title) === nameKey(of.title)),
    );
  return new Promise((resolve) => {
    const end = (is: boolean): void => {
      heard.delete(look);
      clearTimeout(cap);
      resolve(is);
    };
    const look = (): void => {
      if (there()) end(true);
    };
    const cap = setTimeout(() => end(!seesEnd), seesEnd ? JOIN_MS : UNSEEN_MS);
    heard.add(look);
    look();
  });
}

/** One of the app's favorites, by its key: the window's Favorites screen's own play. */
export const playFavorite = (key: string): Promise<DisplayControlAnswer | null> =>
  post({ verb: "playFavorite", favorite: key });

/** A station of the directory, by its id there: the window's Radio's own play. */
export const playStation = (id: string): Promise<DisplayControlAnswer | null> =>
  post({ verb: "playStation", station: id });

/** One of the streamer's inputs, by its id: Device › Sources' own switch. */
export const switchSource = (id: string): Promise<DisplayControlAnswer | null> =>
  post({ verb: "switchSource", source: id });

/** The app's sleep timer, for one of the window's lengths or to the end of the track: its action
 *  and its fade are the app's own settings. */
export const sleepIn = (minutes: SleepChoice): Promise<DisplayControlAnswer | null> =>
  post({ verb: "sleep", minutes });

/** Whether the app did what a post asked: not for a refusal, nor for a post it never answered. */
export const wasDone = (answer: DisplayControlAnswer | null): boolean =>
  answer != null && "done" in answer;

/** How long a press waits before asking once more after a busy answer. */
export const BUSY_RETRY_MS = 600;

/** A PRESS'S ASK (0.18.0): asked once more after a busy answer (the screen's cap is a few seconds
 *  wide), since a tap refused for it was lost with no sign. */
export async function pressed(
  send: () => Promise<DisplayControlAnswer | null>,
): Promise<DisplayControlAnswer | null> {
  const first = await send();
  if (!first || !("refused" in first) || first.refused !== "busy") return first;
  await new Promise((r) => setTimeout(r, BUSY_RETRY_MS));
  return send();
}

/** What a press that wasn't done says, or null: busy after its second ask, or no answer at all. A
 *  refusal for what the screen may do is its own line's (heard over the control line), and
 *  "nothing to do" (a step up at the volume limit) needs no word. And one whose work is out of sight
 *  says what it did: the queue saved, by its playlist's name. */
export function pressWord(answer: DisplayControlAnswer | null): string | null {
  if (answer == null) return "TastyTunes didn't answer.";
  if ("done" in answer) return answer.saved ? `Saved as “${answer.saved}”` : null;
  if (answer.refused === "full") return answer.why;
  if (answer.refused === "busy") return "TastyTunes is busy. Try again in a moment.";
  return null;
}

async function post(what: {
  verb: DisplayVerb;
  id?: number | string;
  secs?: number;
  minutes?: SleepChoice;
  album?: DisplayLibraryAsk;
  track?: DisplayLibraryAsk;
  favorite?: string;
  station?: string;
  source?: string;
  count?: number;
  heart?: DisplayHeartAsk;
  beside?: number;
  below?: boolean;
  playlistName?: string;
}): Promise<DisplayControlAnswer | null> {
  try {
    const res = await fetch("/api/control", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json", "x-tastytunes": "control" },
      body: JSON.stringify({ ...what, touch: touchScreen() }),
      signal: AbortSignal.timeout(POST_MS),
    });
    const body = (await res.json().catch(() => null)) as DisplayControlAnswer | null;
    // the screen asked: it hears "asking" on its line too, but the tap's own answer is sooner
    if (body && "refused" in body && body.refused === "asking" && control.state === "ask")
      tell({ ...control, state: "asking" });
    return body;
  } catch {
    return null;
  }
}
