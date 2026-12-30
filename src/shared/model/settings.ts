// The persisted settings (AppSettings) and their defaults: the domain par excellence. Read
// defaults from DEFAULT_SETTINGS, never restate them.

import type { LinerHintId } from "../linerHints";
import type { McpSettings } from "./mcp";
import type { Schedule, SleepAction } from "./schedules";
import type { AlbumKind, ReleasesBy, ReleasesSpan } from "./lookups";

// ---------------------------------------------------------------------- settings

export type Theme = "dark" | "light";
/** Stored preference: an explicit theme, or follow the OS. */
export type ThemePreference = Theme | "system";

/** The display face ("money font") — a curated, bundled set. The array is the
 *  single source of truth for valid ids (persist.ts shows an unknown value as
 *  the default, keeping it in the file; the renderer builds its labelled picker
 *  from the same ids). */
export const DISPLAY_FONT_IDS = [
  "fraunces",
  "unbounded",
  "newsreader",
  "hanken",
  "instrument-serif",
  "schibsted",
  "instrument-sans",
] as const;
export type DisplayFont = (typeof DISPLAY_FONT_IDS)[number];
/** The accent, the color of what you click and choose (0.16.0; gold stays for the brand and what's
 *  playing): a curated three, sand by default, gold itself for one color throughout, or the playing
 *  album's own color. The array is the
 *  single source of truth for valid ids (persist.ts shows an unknown value as the default, keeping
 *  it in the file; the Appearance row is built from the same ids; styles.css draws each color). */
export const ACCENT_IDS = ["sand", "gold", "sage", "teal", "art"] as const;
export type AccentChoice = (typeof ACCENT_IDS)[number];
/** Display mode's SCENE: what fills the screen (0.8.0). Sleeve is the art
 *  face; most of the rest are abstract scenes drawn from the track's feature
 *  strip and its timed lyrics; Hi-Fi and Turntable draw the player itself
 *  and need no analysis, so they draw for any source (0.10.0); shuffle draws a
 *  fresh scene each track. */
export const DISPLAY_SCENE_IDS = [
  "sleeve",
  "tide",
  "terrain",
  "orbit",
  "type",
  "survey",
  "conduit",
  "confluence",
  "pit",
  "roll",
  "sea",
  "terminal",
  "refrain",
  "panel",
  "turntable",
  "gallery",
  "shuffle",
] as const;
export type DisplayScene = (typeof DISPLAY_SCENE_IDS)[number];
/** The Sleeve's text sizes, in percent, smallest first (Show's four A's): a few steps rather than
 *  a free slider, each a layout tested on a phone, a small tablet, a large one and the window. */
export const DISPLAY_TEXT_SIZES = [90, 100, 115, 130] as const;
export type DisplayTextSize = (typeof DISPLAY_TEXT_SIZES)[number];
/** A scene's declared setting value (slider, toggle or select). */
export type SceneSettingValue = number | boolean | string;
/** How a collection screen lays out its items. */
export type ScreenLayout = "rows" | "cards";
/** The queue alone adds an album-grouped reading view (cover once, tracks beneath). */
export type QueueLayout = ScreenLayout | "albums";
/** Motion effects: follow the OS Reduce Motion setting, or force on/off. */
export type MotionMode = "system" | "on" | "off";
export type AmbientArtMode = "off" | "now-playing" | "all";
export type AlignH = "left" | "center" | "right";
export type AlignV = "top" | "center" | "bottom";

/**
 * A streamer this app has actually connected to — the device book behind
 * multi-streamer households. Keyed by UDN (identity), because the ADDRESS is
 * only a hint: every sweep or connect that sees the device again refreshes
 * `host` and `lastSeenAt` in place, so a DHCP reassignment self-heals. The
 * book never ages by clock — a summer-house streamer seen twice a year is
 * exactly what it exists to remember; the only exits are the LRU cap and the
 * user's explicit Forget.
 */
export interface KnownDevice {
  udn: string;
  host: string;
  friendlyName: string;
  model: string;
  lastSeenAt: number;
}

/** LRU cap on the device book — nobody owns eight streamers; churners get
 *  least-recently-seen eviction for free. */
export const KNOWN_DEVICES_MAX = 8;

/** How stale a book entry's lastSeenAt may grow before a sighting writes it again: the book shows
 *  it by the day, and a sweep every ten seconds wrote settings.json and pushed the settings to
 *  every window for a timestamp nobody could see change. */
export const SEEN_REFRESH_MS = 60 * 60 * 1000;

type Sighting = Omit<KnownDevice, "lastSeenAt">;

const sameAs = (d: KnownDevice, seen: Sighting): boolean =>
  d.host === seen.host && d.friendlyName === seen.friendlyName && d.model === seen.model;

/** The book after a connection to `dev`: it goes first, the rest newest-seen first (the caller
 *  caps it). Null when it is already first, unchanged, and seen within SEEN_REFRESH_MS: nothing
 *  worth a write. */
export function bookAfterConnect(
  book: readonly KnownDevice[],
  dev: Sighting,
  now: number,
): KnownDevice[] | null {
  const first = book[0];
  if (first?.udn === dev.udn && sameAs(first, dev) && now - first.lastSeenAt < SEEN_REFRESH_MS)
    return null;
  const rest = book.filter((d) => d.udn !== dev.udn).sort((a, b) => b.lastSeenAt - a.lastSeenAt);
  return [{ ...dev, lastSeenAt: now }, ...rest];
}

/** The book after a sweep: each known streamer it saw is refreshed IN PLACE (a new address, name
 *  or model at once, the time only once SEEN_REFRESH_MS old); strangers are not learned here.
 *  Null when nothing changed. */
export function bookAfterSweep(
  book: readonly KnownDevice[],
  seen: readonly { udn?: string | null; host: string; friendlyName?: string; model?: string }[],
  now: number,
): KnownDevice[] | null {
  let changed = false;
  const next = book.map((d) => {
    const s = seen.find((x) => x.udn != null && x.udn === d.udn);
    if (!s) return d;
    const fresh: Sighting = {
      udn: d.udn,
      host: s.host,
      friendlyName: s.friendlyName || d.friendlyName,
      model: s.model || d.model,
    };
    if (sameAs(d, fresh) && now - d.lastSeenAt < SEEN_REFRESH_MS) return d;
    changed = true;
    return { ...fresh, lastSeenAt: now };
  });
  return changed ? next : null;
}

/**
 * How long a failing reconnect keeps the benefit of the doubt. Under this,
 * the loss reads as a blip (Wi-Fi hiccup, reboot) and the app just retries;
 * past it, the device is treated as GONE — the connect gate un-walls into
 * the full surface and the single-candidate auto-connect may act. Eco
 * standby powers the network interface down, so an eco-configured device
 * skips the doubt entirely at the gate.
 */
export const RECONNECT_GRACE_MS = 15_000;

/** A screen's width: px, or as wide as the window, whatever that comes to. */
export type ScreenWidth = number | "window";
/** How wide each screen of rows or words starts in the window: as wide as reads well, or the window's
 *  own. Each can be dragged to a width of its own (the screenWidths setting). */
export const SCREEN_WIDTHS = {
  linerNotes: 820,
  radio: 672,
  favorites: 672,
  history: 672,
  historyStats: 768,
  search: 672,
  settings: 672,
  device: 672,
  queue: "window",
  playlists: "window",
  presets: "window",
} satisfies Record<string, ScreenWidth>;
export type ScreenWidthKey = keyof typeof SCREEN_WIDTHS;

/** The Liner Notes screen's tabs (0.18.0, a tab a subject): the artist, the album, the track
 *  playing, and the Gallery. */
export type LinerTab = "artist" | "album" | "track" | "gallery";

export interface AppSettings {
  lastHost: string | null;
  /** Every streamer ever connected — see KnownDevice. */
  knownDevices: KnownDevice[];
  mediaKeys: boolean;
  /** The media keys for another app's play on the streamer too (AirPlay, cast, Spotify Connect, a
   *  streaming app): off, TastyTunes claims the Mac's Now Playing only for its own plays (the
   *  queue, radio, a preset recalled from it), so the keys stay with the app driving the
   *  streamer. On, for owners who cast from a phone and want the Mac's keys anyway. macOS, with
   *  the Now Playing helper (main/app/nowPlaying). */
  mediaKeysExternal: boolean;
  volumeLimitPercent: number | null;
  /** A system notification on each track change while no window is in front (main/device/
   *  trackNotifier): off by default (0.17.0), since a controller sits behind other windows most of
   *  the time and an album would be a dozen of them; Now Playing in Control Center, the menu bar
   *  panel and the mini player say what is playing more quietly. The scheduler's missed-alarm
   *  notice is not this switch's. */
  notifications: boolean;
  /**
   * A TastyTunes icon in the system tray / menu bar, with a context menu that
   * reaches the streamer without opening a window. Companion to the main
   * window, never a replacement — see main/app/tray.ts.
   *
   * Default OFF, and deliberately a knob rather than a heuristic (the usual
   * "a better default beats a new knob" rule was checked): a permanent icon in
   * someone's menu bar has no defensible default and, unlike a toast, can't be
   * discovered and dismissed.
   */
  tray: boolean;
  /**
   * The "TastyTunes is still running" notice has been shown once. Internal
   * one-shot state, not a preference — there is no UI for it. Closing the last
   * window with a tray icon present leaves the app alive, and silently
   * surviving a close is how apps earn a reputation for being un-quittable.
   */
  trayCloseNoticeShown: boolean;
  /** The one-time line on Now Playing pointing to Fullscreen Display mode has been dismissed,
   *  or Display mode opened (0.10.0, the first five minutes). Internal one-shot state, not a
   *  preference: there is no row for it. */
  displayHintSeen: boolean;
  /** Settings › Connections has been opened, so its tab no longer carries the mark that says no key
   *  has been added there (0.19.0). Internal one-shot state: there is no row for it. */
  connectionsSeen: boolean;
  /** The Liner Notes hints put away with their × (shared/linerHints), each back once what it asks
   *  for is switched on and off again. */
  linerHintsHidden: LinerHintId[];
  /** Where Now Playing's tip line is in its turn (playback/TipLine): the next showing's line, a
   *  count the line reads modulo the rotation, so lines added later keep a place. */
  tipNext: number;
  /** The held state (HeldState.at) whose offer on the standby face was dismissed: that
   *  standby's offer stays away across restarts, and the next standby brings a new one.
   *  Internal state, not a preference: there is no row for it. */
  resumeDismissedAt: number | null;
  theme: ThemePreference;
  displayFont: DisplayFont;
  /** Blurred album-art backdrop, over the whole window with its vignette (0.16.0: the coverage
   *  and vignette choices retired into this one, the whole window and the vignette their defaults). */
  ambientArt: AmbientArtMode;
  /** The accent's color, or "art" for the playing album's (a cover with no color shows sand). */
  accent: AccentChoice;
  /** Preset grid: base card width in px. */
  presetCardSize: number;
  /** Preset grid: gap between cards in px. */
  presetGap: number;
  /** Preset grid: stretch cards to fill each row (true) or keep them exact-size (false). */
  presetFillRows: boolean;
  /** The Library's album cards carry a format line under their names: the status lamp's glyph,
   *  the format, and DR once measured (0.13.0-rc.4; on by default,
   *  for listeners who choose by format). */
  albumCardFormat: boolean;
  /** The Tracks view's cards carry the same line, each track's own format and DR, with a switch
   *  of its own (0.13.0-rc.4). */
  trackCardFormat: boolean;
  /** Now Playing content placement. */
  nowPlayingAlignH: AlignH;
  nowPlayingAlignV: AlignV;
  /** Left nav reduced to icons only. */
  navCollapsed: boolean;
  /**
   * Screens hidden from the left nav. A hide-set (not a visible-list) so
   * screens added in future app versions default to visible. Persisted as
   * plain ids; the renderer sanitizes on use (drops unknown ids, never hides
   * 'now-playing'). Nav-only — hidden screens stay fully reachable via their
   * keyboard shortcut and the command palette.
   */
  navHidden: string[];
  /**
   * Nav tools hidden from the left nav's pinned bottom cluster (Commands,
   * Mini player). A hide-set (not a visible-list) so tools added in future app
   * versions default to visible. Persisted as plain ids; the renderer sanitizes
   * on use (drops unknown ids). Separate from navHidden — tool ids and screen
   * ids are different id-spaces. Nav-only: Commands stays on the palette
   * shortcut, the mini player stays in the palette and the View menu.
   */
  navHiddenTools: string[];
  /**
   * The user's own nav-rail order — screen ids, top to bottom. `[]` means the
   * registry's curated default, which is what almost everyone keeps.
   *
   * An ORDER, unlike navHidden's hide-set, can't default-by-omission, so the
   * sanitizer carries the rule instead: an id missing from a stored order is
   * inserted at its REGISTRY position, never appended. That is what stops a
   * screen added in a future version from landing below Device for everyone
   * who has ever touched this list. Hidden screens keep their slot here —
   * hidden means decluttered, not deleted, and unhiding restores position.
   *
   * Nav-rail screens only: the pinned bottom cluster (Commands, Mini player,
   * Settings) is fixed. KEYS DO NOT TRAVEL WITH POSITION — see the registry
   * header in lib/screens.ts.
   */
  navOrder: string[];
  /** Auto-scroll to the current queue row / playing preset. */
  followQueue: boolean;
  followPresets: boolean;
  /** Per-screen cards ⇄ rows layout. Card sizing shares the presetCard* settings. */
  queueLayout: QueueLayout;
  presetsLayout: ScreenLayout;
  libraryLayout: ScreenLayout;
  /** The Tracks view's own Rows or Cards (0.13.0-rc.4: albums and
   *  tracks keep separate display settings, with a button to match the other). An older file
   *  without it takes libraryLayout, the choice the Tracks view followed before (main's load). */
  lensTracksLayout: ScreenLayout;
  /** The Artists view's own Rows or Cards (0.16.0): rows are its three columns, cards a grid of
   *  artists. Before, it followed the albums' choice, so turning one turned the other. An older
   *  file without it takes libraryLayout, the choice the Artists view followed (main's load). */
  lensArtistsLayout: ScreenLayout;
  /** An artist's page's own Rows or Cards for its albums (0.16.0), one choice for every artist's
   *  page: a few albums read well as cards where the Albums view's hundreds may want rows. An
   *  older file without it takes libraryLayout, the choice the page followed (main's load). */
  artistPageLayout: ScreenLayout;
  /** Album-grid sort in the Library (tracks always sort by track number). */
  librarySort: "server" | "title" | "artist" | "year";
  librarySortReversed: boolean;
  /**
   * VIEW DEFAULTS PERSIST: a control that shapes how a
   * screen presents — sort, partition, layout, a hide-this-kind toggle — is
   * the user naming their preferred default view, so it lives here. What
   * stays session-only is workspace state: filter text, selections, scroll,
   * queries. The five below joined under that rule; anything similar added
   * later belongs here too.
   */
  /** Albums lens sort (the native album grid above keeps librarySort), by title by default; by
   *  artist, each artist's albums run earliest first. */
  lensAlbumsSort:
    | "title"
    | "artist"
    | "added"
    | "year"
    | "dr"
    | "loudness"
    | "lastPlayed"
    | "plays"
    | "wholeListens";
  lensAlbumsSortReversed: boolean;
  /** Artists lens: hide artists that only have loose tracks. */
  lensArtistsAlbumsOnly: boolean;
  /** Artists lens sort (0.13.0 round 12, the third way the lenses differed): by name with the
   *  A-Z rail, the most played first, or the newest arrival first (an artist's newest album). */
  lensArtistsSort: "name" | "plays" | "added";
  lensArtistsSortReversed: boolean;
  /** The artist page's album order (0.13.0-rc.4: the page's order, newest
   *  first, was hidden behind the year each card cut off): by year, newest first, or by title. */
  artistPageSort: "year" | "title";
  artistPageSortReversed: boolean;
  /** Albums lens partition: everything, artist albums only, or compilations only. */
  lensAlbumsKind: "all" | "albums" | "compilations";
  /** Tracks lens sort — the third lens (2026-09-01), every track across the
   *  ready indexes; DR sorts newest-analysis-first once the sweep has run. */
  lensTracksSort:
    | "title"
    | "artist"
    | "album"
    | "year"
    | "duration"
    | "dr"
    | "loudness"
    | "tempo"
    | "lastPlayed"
    | "plays";
  lensTracksSortReversed: boolean;
  playlistsSort: "updated" | "created" | "played" | "name" | "length";
  playlistsSortReversed: boolean;
  /** Favorites kind partition (All / Stations / Albums / Tracks). */
  favoritesKind: "all" | "station" | "album" | "track";
  searchSort: "relevance" | "name";
  searchSortReversed: boolean;
  /**
   * The Search screen's scope (0.16.0, one Search): "everything", or one category's id (library,
   * presets, favorites, playlists, radio), one at a time; a plain id sanitized on use
   * (lib/searchGroups sanitizeScope). It replaced the hidden-categories set.
   */
  searchScope: string;
  /** Remembered sleep-timer action (pause vs standby). The countdown itself is not persisted. */
  sleepAction: SleepAction;
  /** Recently Played: collapse continuous sessions (radio/AirPlay/…) to one row, vs a row per song. */
  recentsGrouped: boolean;
  /** The History screen's section (0.8.0): the device log, or the record's Timeline. */
  historyView: "recent" | "timeline" | "stats" | "rediscover" | "elsewhere";
  /** The Timeline's unit (0.8.0): sessions collapsed to a line each, or every play. */
  historyTimelineMode: "sessions" | "plays";
  /** Motion effects (hover growth, eqbars, smooth scrolling). */
  motion: MotionMode;
  /** Check GitHub releases for a newer version on launch and every few hours. */
  updateCheck: boolean;
  /** "Not now" on an offered update: the nav's Update button steps back to a dot for that
   *  version until the date. Internal state, not a preference: there is no row for it. */
  updateSnooze: { version: string; until: number } | null;
  /** The version a system notification last announced, so each version is announced once.
   *  Internal state, not a preference. */
  updateNotified: string | null;
  /** Lyrics panel on Now Playing — fetches from LRCLIB on demand when opened. */
  /**
   * Waveforms drawn from each track's audio file, read from the local media
   * server (EXPERIMENT, 0.7 exploration). The master is the fetch off-switch;
   * the seek-bar sub-toggle exists because restyling permanent chrome is a
   * different question from wanting waveform information (the tray-icon
   * precedent); displayWaveform is display mode's own in-mode button.
   */
  waveforms: boolean;
  waveformSeekBar: boolean;
  waveformNowPlaying: boolean;
  displayWaveform: boolean;
  /** What the Now Playing hero's art box shows: Sleeve is the art (the
   *  default), any other id a display-mode scene run small in its place
   *  while an analyzed track plays. Chosen from the tile, never Settings;
   *  remembered apart from the fullscreen view's displayScene. */
  nowPlayingScene: DisplayScene;
  /** The scenes' words in the Now Playing tile, as on the wall. Off by default: the lyric
   *  line beside the art already carries them, and a third copy in a smaller face beside
   *  the app's own is the redundancy the tile avoids. A fact about the host, not a scene,
   *  so one switch of the tile's, the scenes' own Words settings staying the wall's. */
  nowPlayingSceneWords: boolean;
  /** The Now Playing art's size, dragged from the box's corner, as a SHARE of the room it
   *  has (the smaller of the hero's height less the waveform under it, and its width less
   *  the text column's), so a size dragged on a large monitor still fits a small window.
   *  Null is the automatic size: three tiers by window width, and the detent the drag
   *  snaps back to. */
  nowPlayingArtShare: number | null;
  /** The picture's size in the Library's album and artist headers, dragged from its corner
   *  (0.11.0, after the artist page): one size for both, so moving between an artist
   *  and their albums keeps the picture still, and apart from Now Playing's, whose room is the
   *  whole hero (a fit, not a preference). Pixels, clamped at draw time to the header's cap, so
   *  a size dragged on a large monitor comes back there and still fits a small window. Null is
   *  the default size, the detent the drag snaps back to. */
  libraryHeaderArt: number | null;
  /** EVIDENCE, not preference: flips true the first time an analysis is
   *  served (stored or read back) and never clears. The playback bar's
   *  taller geometry keys on the setting AND this — a household with no
   *  local media server never pays 16px for a waveform it can't have. A
   *  settings flag rather than a cache probe, so Clear cached lookups
   *  can't shrink the bar. */
  waveformSeen: boolean;
  lyrics: boolean;
  /** Inline flavor: current synced line under the Now Playing track details. */
  lyricsLine: boolean;
  /** The current lyric line beyond Now Playing, each place its own switch, off by default: a third
   *  line under the title and artist in the playback bar (left empty on Now Playing, which shows
   *  its own), in the mini player, and in the menu bar panel. While a place's switch is on, the
   *  line's room is kept whether or not a lyric is showing, so nothing moves with the song. */
  lyricsLineBar: boolean;
  lyricsLineMini: boolean;
  lyricsLinePanel: boolean;
  /** Current synced line in full-screen display mode (toggled from its chrome). */
  displayLyrics: boolean;
  /** Display mode's scene (its in-mode picker, Tab cycles). */
  displayScene: DisplayScene;
  /** Each scene's own settings, by scene id, over the scene's declared defaults. */
  displaySceneSettings: Record<string, Record<string, SceneSettingValue>>;
  /** Display mode's sync nudge in ms, added to the shown clock: the streamer reports its
   *  position about once a second and the pipeline has its own latency, so the scenes'
   *  hits and words may sit a constant offset from what is heard. In-mode, remembered. */
  displaySyncMs: number;
  /** How much lull a DROP needs (lib/features DROP_TIERS): loose, normal (three seconds of
   *  chill or one of near silence), strict; or off, no drops on any scene, for someone who
   *  doesn't like how they look. Taste and genre, so it is in-mode. */
  displayDrops: "off" | "loose" | "normal" | "strict";
  /** A finish over every display-mode scene: plain, or a cathode glass (scanlines, a slight
   *  curve, phosphor glow, a vignette). Taste, so it is in-mode; never on the picker's tiles.
   *  Cathode by default. */
  displayFinish: "plain" | "cathode";
  /** The Cathode glass: how much the picture bows (deep is about twice a real tube, gentle
   *  about life), and whether it overscans so the picture meets the frame at the edges and
   *  only the corners fall behind the glass. In-mode, beside Finish. */
  displayCathodeCurve: "gentle" | "deep";
  displayCathodeFill: boolean;
  /** The wall's corners (they can spoil the mood of a fullscreen display):
   *  the track's name at the bottom left and the time at the bottom right, each its own
   *  switch, on by default; a shelf display often wants the clock without the title. In-mode,
   *  beside Finish. The tile has no corners. */
  displayCornerTitle: boolean;
  displayCornerClock: boolean;
  /** The track's progress along the bottom (the waveform, or the line where there is none): off
   *  for a scene that should fill the screen alone. On by default. In-mode, beside the corners. */
  displayProgress: boolean;
  /** The Sleeve's format chips under the title (the codec, the rate, the depth): off for a sleeve
   *  that is only the art, the title and the artist. On by default. In-mode, beside Progress. */
  displayFormat: boolean;
  /** The source the streamer is playing from (its own name for the input: Qobuz, AirPlay, Media
   *  Player), the Sleeve's first chip, before the format, as Now Playing wears it above its
   *  title. On by default. In-mode, beside Format. */
  displaySource: boolean;
  /** The size of the Sleeve's words, in percent: the title, the artist and the lyric line, one of
   *  DISPLAY_TEXT_SIZES. A screen across a room, or eyes that want more, reads them larger; 100 is
   *  the size the screen gives them by itself. In-mode, under Show (a screen may keep its own). */
  displayTextSize: DisplayTextSize;
  /** The glass's flicker (an accessibility concern): the cathode finish
   *  breathes a mains hum into the brightness at ten hertz, three percent either way, which
   *  sits in the band photosensitive people are warned about; its own switch, off by default
   *  (0.17.0: a second screen shows the finish all evening to people who chose nothing, so the
   *  flicker is opted into), and off under the system's reduced-motion setting whatever it says.
   *  In-mode, in the Finish row. */
  displayCathodeFlicker: boolean;
  /** Shuffle: the order it walks the scenes (sequential is the picker's alphabetical order,
   *  random, the default, never repeats the one before), how many tracks each scene stays for ("album"
   *  changes when the album does), and the scenes left out of the rotation, by id (the sleeve
   *  is out unless asked in). In-mode, on the Shuffle tile. */
  displayShuffleOrder: "sequential" | "random";
  displayShuffleEvery: 1 | 2 | 3 | "album";
  displayShuffleExclude: string[];
  /** The listening record: a local, append-only play log (history/<year>.jsonl
   *  in userData). On by default — a diary can't be backfilled. */
  listeningRecord: boolean;
  /** The record's READING surfaces (0.8.0): last played in album headers, play
   *  counts and the Played filter in the Library, the resume offer on Now
   *  Playing. Off hides them all; the record itself keeps logging. */
  showListeningHistory: boolean;
  /** The Recent list (the History screen's Recent view, the tray panel's Recent tab): the
   *  last tracks and stations played, a local log SEPARATE from the listening record. It had
   *  no switch of its own and its only control sat under Behavior as "Recently played"
   *  (the terminology pass, 2026-09-17); now it lives beside the record and can be stopped. */
  recents: boolean;
  /** Album art from the audio files themselves (0.8.0): when a media server
   *  sends small artwork, the full picture is read from the file's own tags for
   *  the big surfaces. Reads from the media server over the local network. */
  artFromFiles: boolean;
  /** Scrobble listens to ListenBrainz (needs a user token; radio is never scrobbled). The token,
   *  from listenbrainz.org/settings, is the secrets store's lbToken since 0.13.0, never here. */
  lbEnabled: boolean;
  /** Tracks hearted here are marked as loved at ListenBrainz, and a heart taken back is taken back
   *  there (0.20.0; needs the same token). */
  lbHearts: boolean;
  /** Artist bio panel on Now Playing (MusicBrainz + Wikipedia, on demand). */
  artistInfo: boolean;
  /** Fill covers the media server doesn't have (MusicBrainz identifies the
   *  album, the Cover Art Archive supplies the image). Its own switch,
   *  independent of the context panel. */
  albumArtLookup: boolean;
  /** The Library's New releases (0.19.0, lookups/newReleases): the lists of everything new, from
   *  ListenBrainz, compared here with what is played. */
  newReleases: boolean;
  /** Whose they are, as last chosen; null until a choice, main picking the ones that suit. */
  newReleasesBy: ReleasesBy | null;
  /** How far back the ones already out reach in the Library's view of them. */
  newReleasesSpan: ReleasesSpan;
  /** Radio's big pictures show the playing song's own cover, the station having announced it
   *  as "Artist - Song", in place of the station's logo; the small ones keep the logo, and a
   *  song with no strict match keeps it everywhere (lookups/radioCover). Asked only with
   *  albumArtLookup on, which governs whether any request goes out. */
  radioCovers: boolean;
  /** An album's rating by MusicBrainz's users in Liner Notes (0.20.0): on; off, no rating is shown on
   *  any screen or told to an agent, for a listener who'd rather not know. Asks for nothing of its
   *  own, on or off (main/lookups/albumStanding). */
  albumRatings: boolean;
  /**
   * Look stations up in the radio-browser.info directory. OFF means the app
   * never contacts it — not from the Radio screen, not from unified search,
   * not from an agent. Favorited stations still play: a favorite carries its
   * own stream URL and needs no directory at all.
   */
  radioDirectory: boolean;
  /** Scheduled actions (alarms) — fire only while the app is running. */
  schedules: Schedule[];
  /** Countdown sleep timers ramp the volume down before firing (pre-amp mode only). */
  sleepFade: boolean;
  /**
   * Per-preset volume overrides (feature 10): recalling the preset through
   * TastyTunes also sets this volume. Keyed via presetVolumeKey (device udn +
   * preset id) so multi-streamer homes never cross-apply.
   */
  presetVolumes: Record<string, number>;
  /**
   * The name of the preset each presetVolumes level was set for, by the same key. A level holds for
   * the preset now in its slot only when the names agree (presetVolumeHolds), so a preset moved,
   * replaced or deleted (here or in another app) never lends its level to other music; main moves
   * a level to its preset's new slot by this name, and drops it once no preset has the name.
   */
  presetVolumeNames: Record<string, string>;
  /**
   * queueContentHash of the queue at save time for queue presets saved
   * through this app, keyed via presetVolumeKey(udn, slot). Lets the
   * Presets screen recognize a saved queue exactly (all tracks, in order)
   * even when the recall happened elsewhere or before this launch. Local to
   * this machine; presets saved by other controllers have no entry and fall
   * back to collage-fingerprint matching.
   */
  queueSignatures: Record<string, string>;
  /** MCP server for local AI agents. */
  mcp: McpSettings;
  /** Display on other screens (main/servers/displayServer): the app's Display mode served to any
   *  browser on the local network, off by default, on its own port; the address carries a token
   *  (the secrets store's displayToken). */
  displayServer: { enabled: boolean; port: number };
  /** Controls on the other screens (main/app/display, shared/displayControl): whether a screen
   *  showing Display on other screens may steer what is playing (previous, play or pause, next),
   *  each screen approved once in the app. Off by default, and apart from the switch above:
   *  turning on viewing never grants control. */
  displayControl: boolean;
  /** Under displayControl: whether an allowed screen may also step the volume, one step a tap,
   *  under the volume limit. Off by default. */
  displayControlVolume: boolean;
  /** Under displayControl: whether an allowed screen may play presets, wake the streamer from
   *  standby and pick up where it left off, the controls that start music; and put it in standby
   *  or set the sleep timer. Off by default. */
  displayControlPresets: boolean;
  /** Where the agent tools' exports go (main/app/exportsFolder): chosen in a dialog when the Exports
   *  group is first switched on, null until then. Set only by that dialog. */
  agentExportFolder: string | null;
  /** Last-visited Settings tab (id from the Settings screen's tab rail). */
  /** Media indexes build/rebuild themselves (off = only from the Libraries buttons). */
  mediaIndexAuto: boolean;
  settingsTab: string;
  /**
   * Last-visited tray-panel tab. Remembered across opens on the same
   * precedent as `settingsTab` — you reach for the same one repeatedly, and
   * re-picking it every time is friction the panel can't afford at its size.
   *
   * Overridden by a heuristic, not a knob: opening on Queue with nothing
   * playing is an empty box, so an idle streamer opens on Presets.
   */
  trayTab: string;
  /**
   * Tray-panel list density: `detailed` carries album art and an artist line,
   * `compressed` is one line per row with no art — roughly double the rows in
   * the same space.
   *
   * WHY THIS IS SEPARATE FROM THE MAIN WINDOW'S LAYOUT SETTINGS, and the rule
   * for anything added later: **preferences travel between surfaces, fit does
   * not.** `followQueue` ("should the list chase the music?") is a preference —
   * it means the same thing in both places, so the panel honours the app's
   * setting rather than growing its own. Density is a question about how much
   * fits in a 380px window, which has no bearing on a 1180px one; sharing it
   * would force one answer onto two very different surfaces. The design
   * already applied this rule once, ruling that the panel must not inherit
   * `presetCardSize`/`presetGap`.
   */
  trayRowDensity: "detailed" | "compressed";
  /** Tray-panel presets: art tiles or rows. Separate from `presetsLayout` for
   *  the same reason as the density above — it's fit, not preference. */
  trayPresetsLayout: ScreenLayout;
  /** Last-selected diagnostics-drawer tab (smoip | requests). */
  diagnosticsTab: string;
  /** Height (px) of the diagnostics drawer, drag-resizable from its top edge. */
  diagnosticsHeight: number;
  /** The kinds of album the Liner Notes screen's artist albums show (0.18.0), the same for every
   *  artist: studio albums at first. */
  linerAlbumKinds: AlbumKind[];
  /** Liner Notes' lyrics opened whole (0.19.0), or the few lines around the one being sung. */
  linerLyricsOpen: boolean;
  /** The Liner Notes band chart's rows (0.18.0): a row a member, or a row an instrument with its
   *  players in turn. */
  linerBandChartBy: "member" | "instrument";
  /** The tab Liner Notes was left on (0.20.0), which it opens on when it is opened for nothing in
   *  particular. A second screen keeps its own (display/pageSettings). */
  linerTab: LinerTab;
  /** Last-selected Device-screen tab (tabs appear only on tone-capable streamers). */
  deviceTab: "streamer" | "sources" | "tone";
  /** Width (px) of the Now Playing drawers (lyrics/artist), drag-resizable. */
  panelWidth: number;
  /** The width each screen was dragged to; none kept, SCREEN_WIDTHS'. */
  screenWidths: Partial<Record<ScreenWidthKey, ScreenWidth>>;
  /** Remembered mini-player window position. */
  miniBounds: { x: number; y: number } | null;
  /** Remembered main-window bounds — reopened at this size/position. */
  mainBounds: { x: number; y: number; width: number; height: number } | null;
  /** The main window's zoom, 1 its own size (the View menu; app/windowZoom). */
  mainZoom: number;
  /**
   * Artist per device preset, keyed by presetVolumeKey(udn, presetId) —
   * recorded when TastyTunes saves an album/track preset from the Library.
   * LOCAL-ONLY: /presets/list carries NO artist field and firmware-derived
   * names are just the album title, so this is what lets the Presets filter
   * match "iron" against an Iron Maiden album preset. Presets saved by other
   * controllers have no entry (nothing to record from). Same lifecycle trade
   * as queueSignatures: entries are keyed by slot, moved with a move made in
   * TastyTunes and dropped with a delete made here (main/device/presetSlots).
   */
  presetArtists: Record<string, string>;
  /**
   * A station's logo by its name (nameKey), kept when the app starts a station from the radio
   * directory or the favorites (0.18.0-rc.2): the streamer takes a stream with no picture, so it
   * reports none for the station and a preset saved from it has none. The state main passes on
   * carries it where the streamer gave no picture (main/device/stationLogos); the most recent
   * LOGOS_MAX kept.
   */
  stationLogos: Record<string, string>;
  /**
   * Each media server's own Recently added list, as the reader set it (0.13.0 round 9): a
   * container chosen in the Library (a folder's ⋯, Use as Recently added), with the titles of
   * the folders down to it so an id the server re-mints is found again, or "off" (Settings ›
   * Libraries). A server absent here uses the list found by its name. Keyed by server udn.
   */
  recentlyAddedLists: Record<string, { id: string; title: string; titlePath: string[] } | "off">;
  /**
   * User-saved EQ gain-sets (7 gains, dB). LOCAL by design: the firmware has
   * no preset storage — the official app's EQ presets are client-side too
   * (confirmed on the wire: tapping/saving one produces zero device traffic),
   * so its presets and ours can't see each other. Applying = one multi-band
   * user_eq_bands frame.
   */
  eqPresets: Array<{ name: string; gains: number[] }>;
}

/** The card grids' size and gap, in px: the View options menu's sliders. */
export const CARD_SIZE_RANGE = { min: 120, max: 280 } as const;
export const CARD_GAP_RANGE = { min: 8, max: 40 } as const;

export const DEFAULT_SETTINGS: AppSettings = {
  lastHost: null,
  knownDevices: [],
  mediaKeys: true,
  mediaKeysExternal: false,
  volumeLimitPercent: null,
  notifications: false,
  // ON by default (once the panel feature-completed):
  // the panel is the app's reach-without-a-window face, and a default-off
  // switch buried mid-list meant most installs would never meet it. Existing
  // installs that TOUCHED the toggle keep their stored value; only settings
  // files without the key pick up the new default.
  tray: true,
  trayCloseNoticeShown: false,
  displayHintSeen: false,
  connectionsSeen: false,
  linerHintsHidden: [],
  tipNext: 0,
  resumeDismissedAt: null,
  theme: "dark",
  displayFont: "fraunces",
  ambientArt: "all",
  accent: "sand",
  presetCardSize: 160,
  presetGap: 12,
  presetFillRows: true,
  albumCardFormat: true,
  trackCardFormat: true,
  nowPlayingAlignH: "left",
  nowPlayingAlignV: "top",
  navCollapsed: false,
  navHidden: [],
  navHiddenTools: [],
  navOrder: [],
  followQueue: true,
  followPresets: false,
  queueLayout: "rows",
  presetsLayout: "cards",
  libraryLayout: "cards",
  lensTracksLayout: "cards",
  lensArtistsLayout: "cards",
  artistPageLayout: "cards",
  librarySort: "server",
  librarySortReversed: false,
  lensAlbumsSort: "title",
  lensAlbumsSortReversed: false,
  lensArtistsAlbumsOnly: false,
  lensArtistsSort: "name",
  lensArtistsSortReversed: false,
  artistPageSort: "year",
  artistPageSortReversed: false,
  lensAlbumsKind: "all",
  lensTracksSort: "title",
  lensTracksSortReversed: false,
  playlistsSort: "updated",
  playlistsSortReversed: false,
  favoritesKind: "all",
  searchSort: "relevance",
  searchSortReversed: false,
  searchScope: "everything",
  sleepAction: "standby",
  recentsGrouped: true,
  historyView: "recent",
  historyTimelineMode: "sessions",
  motion: "system",
  updateCheck: true,
  updateSnooze: null,
  updateNotified: null,
  waveforms: true,
  waveformSeekBar: true,
  waveformNowPlaying: false,
  displayWaveform: true,
  nowPlayingScene: "sleeve",
  nowPlayingSceneWords: false,
  nowPlayingArtShare: null,
  libraryHeaderArt: null,
  waveformSeen: false,
  lyrics: true,
  lyricsLine: true,
  lyricsLineBar: false,
  lyricsLineMini: false,
  lyricsLinePanel: false,
  displayLyrics: true,
  displayScene: "sleeve",
  displaySceneSettings: {},
  displaySyncMs: 0,
  displayDrops: "normal",
  displayFinish: "cathode",
  displayCathodeCurve: "deep",
  displayCathodeFill: false,
  displayCornerTitle: true,
  displayCornerClock: true,
  displayProgress: true,
  displayFormat: true,
  displaySource: true,
  displayTextSize: 100,
  displayCathodeFlicker: false,
  displayShuffleOrder: "random",
  displayShuffleEvery: 1,
  displayShuffleExclude: ["sleeve"],
  listeningRecord: true,
  showListeningHistory: true,
  recents: true,
  artFromFiles: true,
  lbEnabled: false,
  lbHearts: false,
  artistInfo: true,
  albumArtLookup: true,
  newReleases: true,
  newReleasesBy: null,
  newReleasesSpan: "month",
  radioCovers: true,
  albumRatings: true,
  radioDirectory: true,
  schedules: [],
  sleepFade: true,
  presetVolumes: {},
  presetVolumeNames: {},
  queueSignatures: {},
  displayServer: { enabled: false, port: 8556 },
  displayControl: false,
  displayControlVolume: false,
  displayControlPresets: false,
  agentExportFolder: null,
  mcp: {
    enabled: false,
    bind: "localhost",
    port: 8555,
    disabledClusters: [],
    enabledClusters: [],
    disabledTools: [],
  },
  mediaIndexAuto: true,
  settingsTab: "appearance",
  trayTab: "queue",
  // COMPRESSED by default: the panel's job is a
  // glance's worth of list in a corner of the screen, and the flat rows fit
  // ~11 where the floating ones fit 6. The detailed skin stays one chip away.
  trayRowDensity: "compressed",
  trayPresetsLayout: "cards",
  diagnosticsTab: "smoip",
  diagnosticsHeight: 288,
  linerAlbumKinds: ["studio"],
  linerLyricsOpen: false,
  linerBandChartBy: "member",
  linerTab: "track",
  deviceTab: "streamer",
  panelWidth: 400,
  screenWidths: {},
  miniBounds: null,
  mainBounds: null,
  mainZoom: 1,
  presetArtists: {},
  stationLogos: {},
  recentlyAddedLists: {},
  eqPresets: [],
};
