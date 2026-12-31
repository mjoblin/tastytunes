import {
  canSleepAtTrackEnd,
  SLEEP_DURATIONS,
  sleepActionOf,
  sleepTimerFor,
  type SleepAction,
  type SleepTimer,
} from "./model";
import type { QueueListItem, RepeatMode, ZoneNowPlaying, ZonePlayState } from "./smoip";

/**
 * CONTROLS ON THE OTHER SCREENS (0.17.0, Display on other screens): what a screen may ask of the
 * streamer and the app, and what it is told it may do. Shared by the display server (main/servers/
 * displayServer, the one write route) and the page (display/PageTransport).
 *
 * - A FIXED LIST OF VERBS, the system's media commands (shared/transport MediaCommand) with a
 *   seek to a point in the playing track (step four, its seconds), a volume step up or down,
 *   playing a track already in the queue (the queue view, step two: view and select), and with
 *   their own switch the controls that start music (step three): a preset, one of the app's
 *   playlists (and stopping one on its way into the queue), an album of the library from the Liner
 *   Notes Album tab (0.18.0: the window's Play, or from one of its tracks), Wake, picking up where
 *   it left off;
 *   and under that switch, standby and the app's own sleep timer (one of the window's lengths or
 *   the end of the track, the action and the fade the app's own settings).
 * - AND THE HEART (0.20.0): what plays, or an album or a track of the library, made a favorite of the
 *   app's or taken off its favorites, from any screen allowed to control.
 * - THE QUEUE, BUILT FROM THE COUCH (0.20.0): a track of the library added to its end, one of its
 *   tracks taken out (a swipe and a tap, so never by a missed one) or moved by its grip, and the whole
 *   of it kept as one of the app's playlists. And one of those deleted, by a swipe, a tap and the
 *   answer to a question. Nothing else is reachable: no level, no preset's edits, nothing in a
 *   playlist's own tracks or name, no settings.
 * - Each screen is told where it stands (DisplayControl), over its own line of the live channel,
 *   so it draws only what it may do.
 */

/** What a screen may ask for. Play and pause are a TV remote's own keys; the buttons send toggle.
 *  "ask" only asks the app to allow the screen (the page's Ask to control playback), changing
 *  nothing; any other verb from a screen not yet allowed asks too, and is not done. */
export const DISPLAY_VERBS = [
  "ask",
  "toggle",
  "play",
  "pause",
  "next",
  "previous",
  "stop",
  "seek",
  "shuffle",
  "repeat",
  "volumeUp",
  "volumeDown",
  "mute",
  "unmute",
  "favorite",
  "unfavorite",
  "playQueue",
  "removeQueue",
  "moveQueue",
  "saveQueue",
  "playPreset",
  "playPlaylist",
  "stopPlaylist",
  "deletePlaylist",
  "playAlbum",
  "playTrack",
  "queueAlbum",
  "queueTrack",
  "playFavorite",
  "playStation",
  "switchSource",
  "wake",
  "resume",
  "standby",
  "sleep",
  "sleepCancel",
] as const;
export type DisplayVerb = (typeof DISPLAY_VERBS)[number];

export const isDisplayVerb = (v: unknown): v is DisplayVerb =>
  typeof v === "string" && (DISPLAY_VERBS as readonly string[]).includes(v);

/** The most volume steps one post may carry (volumeUp and volumeDown's `count`): a finger's turn
 *  between two posts of the ring (display/volumeAsk), never a jump to a level. */
export const VOLUME_COUNT_MAX = 10;

/** What a verb carries, past the route's checks: `id`, the queue row or the preset (a whole
 *  number); `secs`, where a seek goes; `playlist`, the playlist's own id; `minutes`, the sleep
 *  timer's length; `album`, the album to play or to add to the queue (playAlbum, queueAlbum);
 *  `track`, the track (playTrack, queueTrack); `favorite`, a favorite's own key (playFavorite); `station`, a station's id in the directory (playStation); `source`, an input's
 *  id (switchSource); `heart`, what is made a favorite or taken off them (favorite, unfavorite);
 *  `count`, how many steps a volumeUp or volumeDown takes (1 to VOLUME_COUNT_MAX, 1 when not
 *  said); `beside` and `below`, the queue's row a moved one was let go next to and on which side of
 *  it (moveQueue); `playlistName`, what the queue's playlist is called (saveQueue). */
export interface DisplayVerbArgs {
  id?: number;
  count?: number;
  secs?: number;
  playlist?: string;
  minutes?: SleepChoice;
  album?: DisplayLibraryAsk;
  track?: DisplayLibraryAsk;
  favorite?: string;
  /** A station of the directory by its id there (playStation). */
  station?: string;
  /** An input by the streamer's id for it (switchSource). */
  source?: string;
  heart?: DisplayHeartAsk;
  beside?: number;
  below?: boolean;
  playlistName?: string;
}

/** What a screen's heart is for: what plays, by the key its line gave it (DisplayControl heart), so
 *  a tap made as the track changes never lands on the next one; or an album or a track of the
 *  library, by its server and its index id. */
export type DisplayHeartAsk =
  { playing: string } | ({ kind: "album" | "track" } & DisplayLibraryAsk);

/** A library copy's key among a screen's hearts (the display server's hearts line). */
export const libraryHeartKey = (server: string, id: string): string => `${server}|${id}`;

/** An album or a track of the library as a screen names it: its server and its index id, as the
 *  Liner Notes screen holds it. Main acts only on one its index knows. */
export interface DisplayLibraryAsk {
  server: string;
  id: string;
}

/** Plain text of a sane length: something in it, no line break or other control character. */
const isPlain = (v: unknown, max: number): v is string =>
  typeof v === "string" &&
  v.length > 0 &&
  v.length <= max &&
  ![...v].some((c) => c.charCodeAt(0) < 32);

/** An album or a track out of a page's post, a server and an id of plain text of a sane length and
 *  nothing else of it, or null for anything else. */
export function libraryAsk(v: unknown): DisplayLibraryAsk | null {
  if (typeof v !== "object" || v == null) return null;
  const { server, id } = v as Record<string, unknown>;
  return isPlain(server, 256) && isPlain(id, 1024) ? { server, id } : null;
}

/** What a heart is for out of a page's post, only its own fields, or null for anything else. */
export function heartAsk(v: unknown): DisplayHeartAsk | null {
  if (typeof v !== "object" || v == null) return null;
  const { playing, kind } = v as Record<string, unknown>;
  if (isPlain(playing, 2048)) return { playing };
  const of = libraryAsk(v);
  return of && (kind === "album" || kind === "track") ? { kind, ...of } : null;
}

/** A sleep timer's length as a screen may ask for it: one of the window's (SLEEP_DURATIONS), in
 *  minutes, or "track" for the end of the playing track. */
export type SleepChoice = number | "track";

export const isSleepChoice = (v: unknown): v is SleepChoice =>
  v === "track" || (typeof v === "number" && SLEEP_DURATIONS.some((d) => d.minutes === v));

/** A favorite's key as a screen may send it (shared/model favoriteKey: its kind and its content,
 *  a station's address or an album's names, and its copy): plain text of a sane length. Main plays
 *  only a favorite it holds under that key. */
export const isFavoriteKey = (v: unknown): v is string => isPlain(v, 2048);

/** A station's id as a screen may send it: the directory's (a UUID), letters, digits and dashes.
 *  Main plays only a station a directory answer handed a screen. */
export const isStationId = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9A-Za-z-]{1,64}$/.test(v);

/** A playlist's id as a screen may send it: the app's own (a UUID), letters, digits and dashes. */
export const isPlaylistId = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9A-Za-z-]{1,64}$/.test(v);

/** The longest name a screen may give a playlist: its field takes no more. */
export const PLAYLIST_NAME_MAX = 200;
/** A playlist's name as a screen may send it: plain text with something in it. */
const isPlaylistName = (v: unknown): v is string =>
  isPlain(v, PLAYLIST_NAME_MAX) && v.trim() !== "";

/** An input's id as a screen may send it: the streamer's own word (MEDIA_PLAYER, TV), plain text of
 *  a sane length. Main switches only to an input the streamer offers. */
export const isSourceId = (v: unknown): v is string => isPlain(v, 64);

/** The switch a verb needs in Settings, past Playback controls: volume and mute their own, the
 *  controls that start music (and end the evening) theirs, none for the rest. */
export type DisplaySwitch = "volume" | "presets";

/** What the page may post beside its verb, as it came. */
type VerbBody = Readonly<Record<string, unknown>>;

export interface DisplayVerbRule {
  /** What the verb carries, out of the page's post, or null when what it needs isn't there or
   *  isn't its shape. Anything else the post holds is left behind. */
  takes(body: VerbBody): DisplayVerbArgs | null;
  /** Which of a screen's two budgets a post counts against. */
  rate: "control" | "volume";
  needs: DisplaySwitch | null;
}

const nothing = (): DisplayVerbArgs => ({});
/** A queue row or a preset, by its id: a whole number. */
const isRow = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v);
const row = ({ id }: VerbBody): DisplayVerbArgs | null => (isRow(id) ? { id } : null);
/** A turn of the ring's steps, one when not said. */
const steps = ({ count = 1 }: VerbBody): DisplayVerbArgs | null =>
  typeof count === "number" &&
  Number.isSafeInteger(count) &&
  count >= 1 &&
  count <= VOLUME_COUNT_MAX
    ? { count }
    : null;

const steering: DisplayVerbRule = { takes: nothing, rate: "control", needs: null };
const starting: DisplayVerbRule = { takes: nothing, rate: "control", needs: "presets" };
/** One of the app's playlists, by its own id. */
const listed: DisplayVerbRule = {
  ...starting,
  takes: ({ id }) => (isPlaylistId(id) ? { playlist: id } : null),
};
const volume: DisplayVerbRule = { takes: steps, rate: "volume", needs: "volume" };
/** Made a favorite or taken off them, never a toggle, so a screen a moment behind can't do the
 *  other. No switch past Playback controls: it neither starts music nor changes the volume. */
const hearting: DisplayVerbRule = {
  ...steering,
  takes: ({ heart }) => {
    const ask = heartAsk(heart);
    return ask && { heart: ask };
  },
};

/** An album or a track of the library, played or added to the queue: adding wakes the streamer as
 *  playing does. */
const albumed: DisplayVerbRule = {
  ...starting,
  takes: ({ album }) => {
    const of = libraryAsk(album);
    return of && { album: of };
  },
};
const tracked: DisplayVerbRule = {
  ...starting,
  takes: ({ track }) => {
    const of = libraryAsk(track);
    return of && { track: of };
  },
};

/** EVERY VERB'S RULES, ONE LINE EACH: what it takes, its budget and its switch, so a new verb
 *  can't be written without all three. The display server reads the first two at the door and
 *  main (app/display steer) the third before it acts. */
export const DISPLAY_VERB_RULES: Record<DisplayVerb, DisplayVerbRule> = {
  ask: steering,
  toggle: steering,
  play: steering,
  pause: steering,
  next: steering,
  previous: steering,
  stop: steering,
  // a point in the track, in seconds from its start
  seek: {
    ...steering,
    takes: ({ secs }) =>
      typeof secs === "number" && Number.isFinite(secs) && secs >= 0 ? { secs } : null,
  },
  shuffle: steering,
  repeat: steering,
  volumeUp: volume,
  volumeDown: volume,
  mute: { ...steering, needs: "volume" },
  unmute: { ...steering, needs: "volume" },
  favorite: hearting,
  unfavorite: hearting,
  playQueue: { ...steering, takes: row },
  removeQueue: { ...steering, takes: row },
  // by its neighbor, never a place in the count: a screen has a part of a long queue, a moment late
  moveQueue: {
    ...steering,
    takes: ({ id, beside, below }) =>
      isRow(id) && isRow(beside) && typeof below === "boolean" ? { id, beside, below } : null,
  },
  // the app's playlists are what it adds to, so it is with the switch that shows them
  saveQueue: {
    ...starting,
    takes: ({ playlistName }) => (isPlaylistName(playlistName) ? { playlistName } : null),
  },
  playPreset: { ...starting, takes: row },
  playPlaylist: listed,
  stopPlaylist: starting,
  // with the switch that shows them, whose words in Settings say it
  deletePlaylist: listed,
  playAlbum: albumed,
  playTrack: tracked,
  queueAlbum: albumed,
  queueTrack: tracked,
  playFavorite: {
    ...starting,
    takes: ({ favorite }) => (isFavoriteKey(favorite) ? { favorite } : null),
  },
  playStation: { ...starting, takes: ({ station }) => (isStationId(station) ? { station } : null) },
  // an input can start playing as it is switched to (a TV that is on), so it is with these
  switchSource: { ...starting, takes: ({ source }) => (isSourceId(source) ? { source } : null) },
  wake: starting,
  resume: starting,
  standby: starting,
  sleep: { ...starting, takes: ({ minutes }) => (isSleepChoice(minutes) ? { minutes } : null) },
  sleepCancel: starting,
};

/**
 * Where a screen stands:
 * - off: the app's switch is off, so no screen has buttons;
 * - ask: its first tap asks in the app;
 * - asking: the app is asking ("Allow this screen to control playback?");
 * - declined: "Not now", and it doesn't ask again for a while (Settings can still allow it);
 * - allowed.
 */
export type DisplayControlState = "off" | "ask" | "asking" | "declined" | "allowed";

export interface DisplayControl {
  state: DisplayControlState;
  /** The streamer's volume, for a screen allowed to change it, where there is one to change (an
   *  absolute level in Pre-Amp mode, steps alone on Control Bus), and the app's volume limit (the
   *  level it goes no louder than, null for none), and whether it is muted (0.18.0: mute and unmute
   *  ride on the volume's switch); null otherwise. */
  volume: {
    percent: number | null;
    step: number | null;
    limit: number | null;
    muted?: boolean;
  } | null;
  /** The next track in the queue, by name, for a screen allowed to control; null otherwise or
   *  when the queue doesn't know it. */
  next: { title: string; artist: string | null } | null;
  /** What plays as a favorite (0.20.0, shared/playingHeart), for a screen allowed to control: its
   *  key, which the heart sends back, whether it is one, and the library's copy of its album that
   *  plays (libraryHeartKey), null where the library hasn't it; null otherwise, and for what can't
   *  be one. Absent from a line before it. */
  heart?: { key: string; on: boolean; album: string | null } | null;
  /** The library's favorites (0.20.0), each copy by its key (libraryHeartKey), for a screen allowed
   *  to control: what Liner Notes lights its hearts by. Sent on a line of its own (the display
   *  server's hearts event), never in the control line. */
  hearts?: readonly string[] | null;
  /** The queue around the playing track (queueWindow), for a screen allowed to control while the
   *  queue has anything, parked while another source plays (a row's play takes the streamer back
   *  to it, as the window's Queue does); null otherwise. Pictures by the display server's id,
   *  never by address. */
  queue: DisplayQueueRow[] | null;
  /** The presets, for a screen allowed to control with Presets, playlists and power on; null otherwise. */
  presets: DisplayPresetRow[] | null;
  /** The app's playlists, under the same switch, while the streamer is on (loading one doesn't
   *  wake it); null otherwise. */
  playlists: DisplayPlaylistRow[] | null;
  /** The queue's shuffle and repeat (0.18.0), for a screen allowed to control while the queue is
   *  what plays: each as the streamer has it, and whether its source offers it; null otherwise. */
  modes?: DisplayModes | null;
  /** The station directory may be browsed and a station played (0.18.0, playStation): under the
   *  same switch, while the app is connected and its Radio directory is on; absent or false
   *  otherwise. */
  radio?: boolean;
  /** The app's favorites (0.18.0), under the same switch, while the app is connected (a play
   *  wakes the streamer, as the window's does); null otherwise. Absent from a line before them. */
  favorites?: DisplayFavoriteRow[] | null;
  /** The streamer's inputs (0.20.0), under the same switch, while it is on and has more than one to
   *  choose from; null otherwise. Absent from a line before them. */
  sources?: DisplaySourceRow[] | null;
  /** An album, or a track, may be played from Liner Notes (playAlbum, playTrack), either added to the
   *  queue there (queueAlbum, queueTrack) and the queue kept as a playlist (saveQueue): under the same switch,
   *  while the app is connected (a play wakes the streamer, as the window's does); absent or false
   *  otherwise. */
  albums?: boolean;
  /** With Presets, playlists and power on, while the streamer isn't playing for the page: "ready", the app is
   *  connected to a streamer in standby, so Wake works; "unreachable", the app isn't connected (in
   *  Cambridge's default Eco standby the streamer leaves the network), so the screen says so and
   *  draws no button that does nothing; null otherwise. */
  wake: "ready" | "unreachable" | null;
  /** What TastyTunes holds to pick up where it left off (with Presets, playlists and power on), or null. */
  resume: { title: string; detail: string | null } | null;
  /** With Presets, playlists and power on, while the streamer is connected and on: standby, which
   *  the page sends only for a press held long enough (display/PageTransport). */
  standby: boolean;
  /** The app's sleep timer, under the same switch and while the streamer is on; null otherwise. */
  sleep: DisplaySleep | null;
  /** This screen's short code (screenCode), which the page shows while it asks; absent before the
   *  page has heard its first line, and for a screen without an id. */
  code?: string | null;
  /** The app's clock as the line went out (ms since the epoch): the page counts the sleep timer's
   *  time left from it, since a TV's or an old tablet's own clock can be minutes off. Added as the
   *  line is written (servers/displayFeed clockedLine), never part of what a screen is told again
   *  for, and absent on a line the page made for itself. */
  now?: number;
}

/** The app's sleep timer as a screen sees it: set and cancelled from there, its action and its
 *  fade only ever the app's own settings. */
export interface DisplaySleep {
  /** What happens when it runs out: the armed timer's own, else the app's setting (sleepAction). */
  action: SleepAction;
  /** "End of track" is offered (the window's rule, shared/model canSleepAtTrackEnd). */
  endOfTrack: boolean;
  /** Armed: when it runs out (ms since the epoch, by the app's clock), or null for the end of the
   *  track; null when it isn't armed. */
  armed: { firesAt: number | null } | null;
}

/** One preset as a screen sees it: view and select, nothing edited. */
export interface DisplayPresetRow {
  /** Its slot: the only thing a screen sends back (playPreset). */
  id: number;
  name: string;
  art: string | null;
  /** What its cover is looked for by where that is gone (shared/savedFaces), as the window's. */
  artKey?: string | null;
  /** Playing now (shared/litPresets, the window's own rule). */
  lit: boolean;
  /** Its last recall came to nothing (main/device/recallWatch). */
  dead: boolean;
}

/** One of the app's playlists as a screen sees it: played or deleted, nothing in it edited. */
export interface DisplayPlaylistRow {
  /** Its id: the only thing a screen sends back (playPlaylist, deletePlaylist). */
  id: string;
  name: string;
  /** Its first picture (the menu bar panel's row), by the display server's id on the wire. */
  art: string | null;
  /** That track's key (playKey), by which its cover is looked for where that is gone. */
  artKey?: string | null;
  tracks: number;
  /** Its running time, where its tracks know theirs; null otherwise. */
  secs: number | null;
  /** On its way into the queue (the app loads a playlist a track at a time), how far. */
  loading: { done: number; total: number } | null;
}

/** One of the streamer's inputs as a screen sees it (0.20.0): chosen, never renamed. */
export interface DisplaySourceRow {
  /** The streamer's id for it: the only thing a screen sends back (switchSource). */
  id: string;
  name: string;
  /** What it is, by the streamer's word (stream.radio, digital.usb): its icon. */
  class: string;
  /** Another input has its name, so its id is shown too. */
  twin: boolean;
  /** The one the streamer is on. */
  active: boolean;
}

/** Shuffle and repeat as a screen sees them (0.18.0), where what plays offers either (the queue, a
 *  disc): a tap on one steps it the window's way, from what the streamer has (shuffle on and off;
 *  repeat off, all, one). */
export interface DisplayModes {
  /** Whether the queue is what they order: the two stand over its rows only then, a disc's being
   *  no order of the queue kept under it. */
  queue: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  canShuffle: boolean;
  canRepeat: boolean;
}

/** One of the app's favorites as a screen sees it (0.18.0): view and select. No heart to take away
 *  on its row, on purpose: a tap that missed its Play would lose a favorite, and the row with it. */
export interface DisplayFavoriteRow {
  /** Its key (favoriteKey): the only thing a screen sends back (playFavorite). */
  key: string;
  kind: "station" | "album" | "track";
  /** A station's name, an album's or a track's title. */
  title: string;
  /** An album's artist; a track's artist and album; nothing for a station. */
  detail: string | null;
  /** A cover, or a station's icon, by the display server's id on the wire. */
  art: string | null;
  /** A track's key (playKey), or an album's with no title, by which its row takes the library's cover
   *  where the one saved is gone, else its album's from elsewhere, as the window's does; null for a
   *  station. */
  artKey?: string | null;
  /** Playing now, by the window's Favorites rule. */
  playing: boolean;
  /** In no library of the app's (shared/model favoritesOutside): its row says so. */
  outside?: boolean;
  /** Nothing to play it by: outside, and not in the queue either. */
  rests?: boolean;
}

/** One track of the queue as a screen sees it. */
export interface DisplayQueueRow {
  /** The streamer's queue id: the only thing a screen sends back (playQueue). */
  id: number;
  title: string;
  artist: string | null;
  album: string | null;
  duration: number | null;
  art: string | null;
  playing: boolean;
  /** Where the queue stands while another source plays (radio, AirPlay): the row it will pick up
   *  from, marked as the window's Queue marks it, never as playing. */
  parked: boolean;
}

/** A queue this long or shorter goes to a screen whole (an album, a playlist, an evening's
 *  worth): a window of a few rows before the playing track left a screen near an album's end
 *  with four rows and nothing to scroll back to. */
export const QUEUE_ALL = 300;
/** A longer one (a whole library played, thousands of tracks) goes as a window around the playing
 *  track: this many before it and after. A screen hears its line again only when it changes. */
export const QUEUE_BEFORE = 100;
export const QUEUE_AFTER = 200;
/** The streamer's preset slots (1 to 99): every preset goes to a screen. */
export const PRESETS_MAX = 99;
/** The playlists a screen is sent, at most (the app's own, in their order). */
export const PLAYLISTS_SENT = 200;
/** The favorites a screen is sent, at most (the newest hearted first, the app's own order). */
export const FAVORITES_SENT = 300;
/** The most pictures one control line can name: the queue's rows, every preset, the playlists,
 *  the favorites. The
 *  display server keeps its picture ids by this (servers/displayPictures MAX_ART_IDS): a cap of its
 *  own (200) once fell under a whole queue's 300 rows and dropped covers a screen still showed. */
export const LINE_PICTURES_MAX =
  Math.max(QUEUE_ALL, QUEUE_BEFORE + 1 + QUEUE_AFTER) +
  PRESETS_MAX +
  PLAYLISTS_SENT +
  FAVORITES_SENT;

/** The queue a screen is sent: whole up to QUEUE_ALL, else the window around `playId` (from the
 *  start without one). */
export function queueWindow(
  items: readonly QueueListItem[],
  playId: number | null,
  /** Whether the queue is what plays: else its row at `playId` is parked, not playing. */
  audible = true,
  /** The performer the library knows for a compilation's track (shared/queuePerformer), as the
   *  window's Queue names it; null where the streamer's own name stands. */
  performerOf: (md: QueueListItem["metadata"]) => string | null = () => null,
): DisplayQueueRow[] {
  const at = playId == null ? -1 : items.findIndex((i) => i.id === playId);
  const whole = items.length <= QUEUE_ALL;
  const from = whole ? 0 : Math.max(0, at - QUEUE_BEFORE);
  const to = whole ? items.length : Math.min(items.length, Math.max(at, 0) + QUEUE_AFTER + 1);
  const rows: DisplayQueueRow[] = [];
  for (const item of items.slice(from, to)) {
    if (item.id == null) continue;
    const md = item.metadata;
    rows.push({
      id: item.id,
      title: md?.title ?? md?.name ?? "—",
      artist: performerOf(md) ?? md?.artist ?? null,
      album: md?.album ?? null,
      duration: md?.duration ?? null,
      art: md?.art_url ?? null,
      playing: audible && item.id === playId,
      parked: !audible && item.id === playId,
    });
  }
  return rows;
}

/** What the app knows when a screen asks for standby or the sleep timer. */
export interface PowerFacts {
  /** The app is connected to the streamer and it is on. */
  on: boolean;
  /** The app's sleep action as stored (settings.sleepAction). */
  action: unknown;
  playState: ZonePlayState | null;
  nowPlaying: ZoneNowPlaying | null;
  /** The sleep timer as armed now, or null. */
  timer: SleepTimer | null;
}

/** Standby and the sleep timer as a screen with Presets, playlists and power is told of them: both
 *  offered while the streamer is on (a sleeping one has Wake instead), the timer as it stands. */
export function powerLine(f: PowerFacts): Pick<DisplayControl, "standby" | "sleep"> {
  if (!f.on) return { standby: false, sleep: null };
  return {
    standby: true,
    sleep: {
      action: f.timer?.action ?? sleepActionOf(f.action),
      endOfTrack: canSleepAtTrackEnd(f.playState, f.nowPlaying),
      armed: f.timer ? { firesAt: f.timer.firesAt } : null,
    },
  };
}

/** What a screen's standby or sleep timer verb comes to: standby, a timer armed (the app's own
 *  action, as the window arms it) or cancelled, or null with nothing to do (the streamer not on,
 *  the end of a track where none is offered, no timer to cancel). */
export function powerVerb(
  verb: "standby" | "sleep" | "sleepCancel",
  minutes: SleepChoice | undefined,
  f: PowerFacts,
  now: number,
): { standby: true } | { sleep: SleepTimer | null } | null {
  if (verb === "sleepCancel") return f.timer ? { sleep: null } : null;
  if (!f.on) return null;
  if (verb === "standby") return { standby: true };
  if (minutes == null || !isSleepChoice(minutes)) return null;
  if (minutes === "track" && !canSleepAtTrackEnd(f.playState, f.nowPlaying)) return null;
  return { sleep: sleepTimerFor(minutes, sleepActionOf(f.action), f.playState, now) };
}

/** What the route answers: done, or why not. */
export type DisplayControlAnswer =
  /** `saved`: the name of the playlist the queue was kept as (saveQueue). */
  | { done: true; saved?: string }
  | { refused: DisplayControlState | "busy" | "nothing" | "volume" | "presets" }
  /** An album whose media server is off the network, and the library's name to say it with. */
  | { refused: "away"; library: string }
  /** No room for another playlist, or in one, and the app's sentence for it (saveQueue). */
  | { refused: "full"; why: string };

/** A screen as Settings lists it, and as the app asks about it. */
export interface DisplayScreen {
  /** The browser's own id (the tt_screen cookie). */
  id: string;
  /** Its device and browser ("iPad · Safari"). */
  name: string;
  /** When it first asked, ms since the epoch. */
  firstSeen: number;
  allowed: boolean;
}

export interface DisplayScreens {
  screens: DisplayScreen[];
  /** The screen the app is asking about now, oldest first; null when none asks. */
  asking: DisplayScreen | null;
}

/**
 * A screen's short code: three digits from its id, the same each time. The page shows it while the
 * screen asks, and the app's prompt and Settings' list show it beside the name, so two screens of
 * one kind (two iPads in Safari) can be told apart: so only where another screen the app knows
 * shares the name (twinned). A check by eye, not a secret, and not unique.
 */
/** Whether another of these screens shares this one's name (two iPads in Safari): the one case its
 *  short code tells anything, so the one case it is shown. */
export function twinned(id: string, screens: readonly DisplayScreen[]): boolean {
  const name = screens.find((s) => s.id === id)?.name;
  return name != null && screens.some((s) => s.id !== id && s.name === name);
}

export function screenCode(id: string): string {
  const n = Number.parseInt(id.slice(0, 8), 16);
  return String(Number.isFinite(n) ? n % 1000 : 0).padStart(3, "0");
}

/** A device's kind by its browser's own words, the first that matches. */
const DEVICES: Array<[RegExp, string]> = [
  [/iPad/, "iPad"],
  [/iPhone/, "iPhone"],
  [/SMART-TV|SmartTV|Tizen|Web0S|webOS|NetCast|BRAVIA|AFT[A-Z]|CrKey|GoogleTV|Android TV/i, "TV"],
  [/Android.*Mobile/, "Android phone"],
  [/Android/, "Android tablet"],
  [/CrOS/, "Chromebook"],
  [/Macintosh/, "Mac"],
  [/Windows/, "Windows PC"],
  [/Linux/, "Linux computer"],
];
/** A browser by its own words, the first that matches (the ones built on Chrome or Safari name
 *  themselves before the engine they are built on). */
const BROWSERS: Array<[RegExp, string]> = [
  [/DuckDuckGo|Ddg\//, "DuckDuckGo"],
  [/SamsungBrowser/, "Samsung Internet"],
  [/Silk\//, "Silk"],
  [/Edg(e|A|iOS)?\//, "Edge"],
  [/OPR\/|Opera/, "Opera"],
  [/Vivaldi/, "Vivaldi"],
  [/Firefox\/|FxiOS/, "Firefox"],
  [/Chrome\/|CriOS|Chromium/, "Chrome"],
  [/Safari\//, "Safari"],
];

/**
 * A screen's name from its browser: its device's kind and the browser's name, enough to tell the
 * iPad from the TV. An iPad's Safari says it is a Mac unless asked otherwise, so the page says
 * whether it has a touch screen (`touch`). A name is only a label: a page can say anything.
 */
export function screenName(userAgent: string, touch = false): string {
  let device = DEVICES.find(([re]) => re.test(userAgent))?.[1] ?? "Screen";
  if (device === "Mac" && touch) device = "iPad";
  const browser = BROWSERS.find(([re]) => re.test(userAgent))?.[1];
  return browser ? `${device} · ${browser}` : device;
}
