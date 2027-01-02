import type { SearchScope } from "@/lib/searchGroups";
import { create } from "zustand";
import { heldUnlessPlaying, sameHold } from "@/lib/linerHold";
import type { MediaRef } from "@/lib/mediaRef";
import { contentPlayId, PLAYING_SETTLE_MS } from "@shared/playingEntry";
import type { InfoList, InfoPage } from "@/lib/infoSteps";
import type { CoverOffer } from "@/lib/artistPictures";
import type { AlbumReleaseRef } from "@shared/model";
import { modalHasKeyboard } from "@/lib/keyboardOwner";
import type { DisplayScreens } from "@shared/displayControl";
import type { DisplayStatus, MenuCommand, PushMessage, Snapshot } from "@shared/ipc";
import type { StartedStation } from "@shared/playingHeart";
import type {
  AppSettings,
  ConnectionState,
  DiscoveredDevice,
  FirmwareStatus,
  FrameEntry,
  LinerTab,
  LogEntry,
  McpStatus,
  MediaIndexStatus,
  MediaServerInfo,
  MissedSchedule,
  NetRequestEntry,
  UpdateState,
  SleepTimer,
  MediaSearchAllGroup,
  MediaNode,
  AlbumDr,
  ListeningEvent,
} from "@shared/model";
import type {
  Favorite,
  RecentTrack,
  Playlist,
  PlaylistActivation,
  HeldState,
  MediaInfoTarget,
  ChosenPicture,
} from "@shared/model";
import type {
  Presets,
  QueueList,
  QueueListItem,
  SystemDisplay,
  SystemDisplaySpec,
  SystemInfo,
  SystemPower,
  SystemPowerSpec,
  SystemSources,
  ZoneAudio,
  ZoneAudioSpec,
  ZoneNowPlaying,
  ZonePlayState,
  ZoneState,
} from "@shared/smoip";
import {
  type ListeningRecordStats,
  DEFAULT_SETTINGS,
  FRAME_RING_SIZE,
  LOG_RING_SIZE,
  NET_RING_SIZE,
  type PlayStats,
  foldPlayEvent,
} from "@shared/model";
import { isRadioMetadata } from "@shared/smoip";
import { tt } from "./api";

/** What Liner Notes holds on: an album (its page's node; `group`, its MusicBrainz release group, for
 *  one the library doesn't have, its node a stand-in, and `artistMbid` its artist's id where their
 *  shelf was asked by it), or an artist by name (`mbid`, their MusicBrainz id, for one named in
 *  credits or a lineup: that person, never a namesake), or a track as its menu knows it, from
 *  wherever it was opened. */
export type LinerHold =
  | { album: MediaNode; group?: string; artistMbid?: string }
  | { artist: string; mbid?: string }
  | { track: MediaRef; from?: NotHeldAlbum };

/** The album a track was opened from, where the library doesn't have it: what its page was held by,
 *  so the track's own Album tab is that page still. */
export interface NotHeldAlbum {
  group: string;
  artist: string | null;
  artistMbid?: string | null;
  year?: string | null;
}

export type { LinerTab };

/** The tab Liner Notes opens on for what it was opened for: an album's way in, an artist's, a
 *  track's, or the one beside the playing track (Now Playing's book). Opened for nothing in
 *  particular it opens where it was left (setScreen). */
export const linerTabOf = (hold: LinerHold | null): LinerTab =>
  hold == null || "track" in hold ? "track" : "album" in hold ? "album" : "artist";

export type Screen =
  | "now-playing"
  | "liner-notes"
  | "queue"
  | "search"
  | "presets"
  | "library"
  | "radio"
  | "favorites"
  | "playlists"
  | "recently-played"
  | "device"
  | "settings";

/**
 * A Library spot as HISTORY remembers it — the Library's own snapshot shape
 * (folder, search view, lens). Back and forward restore one of these.
 */
export interface LibrarySpot {
  udn: string | null;
  path: Array<{ id: string; title: string; node?: MediaNode }>;
  mode: boolean;
  query: string;
  searchNow: { query: string; items: MediaNode[]; total: number } | null;
  crossNow: { query: string; groups: MediaSearchAllGroup[] } | null;
  lens: "albums" | "artists" | "tracks" | "releases" | null;
  /** The artist page open over the Artists lens (2026-10-11), by name. */
  artist?: string | null;
}

/**
 * One step of navigation history: the spot being LEFT — a screen, plus the
 * Library's snapshot when that screen was the Library. ONE STACK across
 * screens and within the Library: back undoes the most
 * recent navigation whatever kind it was — the browser rule, and the only one
 * people can predict. Two stacks (screen-level and folder-level) made ⌘← in an
 * album mean "parent folder" even when you had just arrived from the Queue.
 */
export interface NavEntry {
  screen: Screen;
  library?: LibrarySpot;
  /** Liner Notes as it was left (0.18.0): its tab and what it held, so Back walks its tabs and the
   *  albums and artists it was held on. */
  liner?: { tab: LinerTab; hold: LinerHold | null };
}

/** A Library destination planted by another screen (Favorites "open album"):
 *  the LibraryScreen consumes it on its next mount/reset and navigates there. */
export interface LibraryNodeTarget {
  serverUdn: string;
  objectId: string;
  /** Breadcrumb titles from root INCLUDING the target's own title — feeds the
   *  browse re-walk when the stored objectId has rotted. */
  titlePath: string[];
  title: string;
  /** A track to land on: scrolled to and flashed once the album's listing lands. */
  track?: string;
  /** The track's id and length, so of two tracks with its title the landing finds the one meant
   *  (components/library/landing; twin tracks, 0.12.0-rc.3). */
  trackId?: string | null;
  trackSecs?: number | null;
  /** The target's own class, for the stand-in node the Library lands on (an artist opened
   *  from Search landed as an album, with the album header's Play and heart, 2026-10-11);
   *  an album when unsaid. */
  upnpClass?: string;
  /** Planted by unified search: the Library shows a "Search" crumb that leads
   *  BACK to the Search screen, instead of stranding you in a browse tree you
   *  never navigated into. */
  fromSearch?: boolean;
  /**
   * The libraryResetNonce this target belongs to. The consuming effect keys
   * on nonce EQUALITY instead of consume-and-clear: StrictMode double-runs
   * mount effects in dev, and a cleared target made the second run reset to
   * the source list (the "lands on top-level Library" bug). A stale nonce
   * just means "ordinary reset".
   */
  nonce: number;
}

/** A NAME asked for from another screen's row (2026-09-02): the Library
 *  opens the Artists lens at the root, focused and revealed on that artist. */
export interface LibraryArtistTarget {
  /** The artist's page (2026-10-11; the Artists lens focused on them before). */
  artist: string;
  nonce: number;
}

/** A genre of an album's (Liner Notes): the Albums view, narrowed to it. */
export interface LibraryGenreTarget {
  /** Its key (shared/genres genreKey). */
  genre: string;
  nonce: number;
}

export type LibraryTarget = LibraryNodeTarget | LibraryArtistTarget | LibraryGenreTarget;

/** The station most recently streamed BY THIS APP this session — the only way
 *  Now Playing can heart a radio stream (play_state carries no URL). */
export type LastStation = StartedStation;

/** The album being played, analyzed while it plays (lib/albumOnPlay): told by its queue entry's
 *  album and artist, as the playing album is; the track being measured counted from 1, and how
 *  many. Shown where the album's DR will land, never in the Library's header (nobody asked). */
export interface AlbumPass {
  id: number;
  entry: {
    title: string | null;
    artist: string | null;
    album: string | null;
    duration: number | null;
  };
  at: number;
  of: number;
}

/** EXPERIMENT (0.7 exploration): the Analyze-audio sweep's live position. */
export interface AnalysisProgress {
  /** albumDrKey of the album under the needle. */
  key: string;
  album: string;
  /** The track being measured, counted from 1, so the first reads "1/12" ("0/12" felt like
   *  nothing had started); 0 until the first begins, and no count shows. */
  at: number;
  /** 0 while the sweep is still counting (browse in flight). */
  total: number;
  /** Sweeps waiting behind this one (the queue is global). */
  queued: number;
}

/**
 * The one transient-feedback slot (single toast, replace-don't-stack; news waits, see showNews).
 * Reserved for actions whose effect isn't visible from the current screen
 * and for failed fire-and-forget streamer writes — continuous state (volume,
 * transport, connection) has its own live surfaces and never toasts.
 */
export interface ToastData {
  /** Monotonic nonce so an identical replacement still restarts the timer. */
  id: number;
  /** "working": a wait the user is in the middle of (useDriveWaitToast). It has no timer;
   *  whoever showed it takes it down, or a newer toast replaces it. */
  kind: "success" | "error" | "working";
  text: string;
  action?: ToastAction;
}

/**
 * A toast's optional button, in two shapes on purpose.
 *
 * `screen` JUMPS to where the effect lives — the original doctrine, for an
 * effect you can't see from here. `undo` REVERSES what just happened: the
 * entry it left on the undo stack, which Cmd-Z runs too (lib/undoStep), so the
 * step outlives its toast and is never taken twice.
 *
 * An undo toast also gets a longer window than a plain confirmation (ToastHost)
 * — reading a confirmation is passive, taking an offer is a decision.
 */
export type ToastAction =
  /** `playlist`: which one Playlists opens on. */
  | { label: string; screen: Screen; playlist?: string; undo?: never }
  | { label: string; undo: () => void; screen?: never; playlist?: never };
let toastNonce = 0;
let playStatsLoading = false;
/** An undo's closure: it undoes, or refuses with the sentence the toast shows instead (one that has
 *  to ask first may refuse once it has, its sentence in place of "Undid"). */
type Undone = void | { refused: string };
export type UndoRun = () => Undone | Promise<Undone>;
/** What an undo acts on, where that can go: `streamer`, something kept on the streamer (a preset),
 *  so it goes when another is chosen; `queue`, its queue, so it goes with the queue too, once
 *  another queue has taken its place. */
export interface UndoScope {
  queue?: boolean;
  streamer?: boolean;
}
let undoNonce = 0;
/** The undo stack without the steps whose thing is gone, the Edit menu told of the one now on top. */
function stepsLeft<T extends { label: string }>(stack: T[], keep: (e: T) => boolean): T[] {
  const left = stack.filter(keep);
  if (left.length === stack.length) return stack;
  void tt.undoLabelSet(left[left.length - 1]?.label ?? null);
  return left;
}
/** Whether one queue took another's place: both have tracks, and not one entry in common. */
const anotherQueue = (was: QueueList | null, now: QueueList | null): boolean => {
  const before = new Set(was?.items?.flatMap((i) => (i.id != null ? [i.id] : [])));
  const items = now?.items ?? [];
  return (
    before.size > 0 && items.length > 0 && !items.some((i) => i.id != null && before.has(i.id))
  );
};
/** Monotonic id for search asks — see librarySearchTarget. */
let librarySearchSeq = 0;
/** Monotonic id for unified-search asks — see searchRequest. */
let searchSeq = 0;

interface PlayheadSync {
  secs: number;
  at: number; // Date.now() when received — the UI interpolates from here
}

interface TTState {
  screen: Screen;
  /** Bumped when the FRONT DOOR is asked for — "Library" re-invoked while
   *  already on the screen — and by openInLibrary, which plants a destination
   *  stamped with the new value. A bump means "don't restore the last
   *  position"; plain navigation back to the library no longer bumps. */
  libraryResetNonce: number;
  /** Navigation history — see NavEntry. Back pops navBackStack; forward pops navForwardStack. */
  navBackStack: NavEntry[];
  navForwardStack: NavEntry[];
  /** A Library spot to restore after back/forward landed on the Library (one-shot, by nonce). */
  navRestore: { nonce: number; spot: LibrarySpot } | null;
  /** true while the current screen was reached by Back/Forward — history restores, intent prepares (the Search box and the Library's search bar only take focus on intent). */
  arrivedByHistory: boolean;
  /** Record the spot being left by an in-Library move (the Library calls this). */
  navPush: (entry: NavEntry) => void;
  /**
   * WHERE THE LIBRARY IS (0.11.0 sweep, one home for what was a module variable in the
   * screen and a second copy in lib/navSpot): kept current by the screen as it moves, read
   * by history as the spot being left while the Library is the screen, and by the screen
   * on a return visit to restore where the last one left off. Session memory, never a
   * setting; nothing subscribes to it.
   */
  libraryLocation: LibrarySpot | null;
  setLibraryLocation: (spot: LibrarySpot) => void;
  goBack: () => void;
  goForward: () => void;
  clearNavRestore: () => void;
  connection: ConnectionState;
  /** The streamer the state below came from. Kept through a Disconnect, whose connection names
   *  none, so the next streamer connected is known for the same one or another. */
  stateHost: string | null;
  devices: DiscoveredDevice[];
  discovering: boolean;
  settings: AppSettings;

  playState: ZonePlayState | null;
  /**
   * THE playing queue id every surface reads (the Queue's row, the tray
   * panel, the mini's "next", the Library/Favorites/Playlists highlights):
   * the pointer, unless the readout has named a different single entry for
   * PLAYING_SETTLE_MS — then that entry (shared/playingEntry, contentPlayId).
   */
  effectivePlayId: number | null;
  /**
   * When the current radio station was tuned, as THIS APP observed it —
   * stamped on every station-identity change in the play-state pushes, so
   * it counts correctly whoever tuned the radio. The streamer reports NO
   * position during radio (live-probed 2026-08-30: /zone/position answers
   * empty, play_state carries no position field), so this stamp is the one
   * honest source for the bar's elapsed readout. Session truth; null off
   * radio.
   */
  stationTunedAt: number | null;
  nowPlaying: ZoneNowPlaying | null;
  zoneState: ZoneState | null;
  queue: QueueList | null;
  presets: Presets | null;
  systemInfo: SystemInfo | null;
  systemPower: SystemPower | null;
  /**
   * True only while systemPower was pushed DURING the current connection.
   * Same-host reconnects deliberately keep the last state (a blip must not
   * flash the UI empty), but the last power push before an eco power-off says
   * "standby" — and trusting it walled Now Playing with the sleeping face for
   * a beat after every power-on. A WALL needs current
   * certainty; the stale value stays readable for ordinary rows.
   */
  systemPowerFresh: boolean;
  /** A wake-on-intent is in flight (playing something from standby). */
  waking: boolean;
  /** What that wake asked for, by name, when its verb named it (a preset, a station); null
   *  otherwise and once the wake ends — the wake hold takes its own copy when it arms. */
  wakingFor: string | null;
  /** Last standby_mode seen from ANY device this session — survives the
   *  disconnect blanking so the ConnectGate can suggest eco standby. */
  lastStandbyMode: SystemPower["standby_mode"] | null;
  /** Read-only streamer firmware status (PASSIVE — shown, never acted on). */
  firmwareUpdate: FirmwareStatus | null;
  sources: SystemSources | null;
  /** Tone/EQ state, live-mirrored (the streamer pushes /zone/audio on change). */
  zoneAudio: ZoneAudio | null;
  /** Tone/EQ capability spec (null = this streamer has no tone controls). */
  audioSpec: ZoneAudioSpec | null;
  /** Front-panel display + power/standby state and capability specs (§10 controls). */
  systemDisplay: SystemDisplay | null;
  displaySpec: SystemDisplaySpec | null;
  powerSpec: SystemPowerSpec | null;
  playhead: PlayheadSync | null;

  frames: FrameEntry[];
  logs: LogEntry[];
  /** Outbound HTTP requests from the main process (diagnostics Requests tab). */
  netRequests: NetRequestEntry[];

  diagnosticsOpen: boolean;
  shortcutsOpen: boolean;
  /** The Tips window (overlays/TipsOverlay). */
  tipsOpen: boolean;
  infoOpen: boolean;
  /** The media Info modal's subject; null = closed. */
  mediaInfo: MediaInfoTarget | null;
  /** The list the Info modal was opened from, for its ‹ › (lib/infoSteps); null for a lone Info. */
  mediaInfoList: InfoList | null;
  /** The Info window's own history (lib/infoSteps): the pages behind the one shown and the
   *  pages gone back from. Emptied when Info closes. */
  mediaInfoBack: InfoPage[];
  mediaInfoForward: InfoPage[];
  /** The pictures chosen for artists, by name lowercased (main's artistChoices; lib/artistPictures
   *  keeps it current); null until first read. */
  artistChoices: Record<string, ChosenPicture> | null;
  /** The artist whose picture is being chosen (ArtistPictureHost), and the covers the caller
   *  offers when it has its own; null = closed. */
  pictureChooser: { name: string; covers?: readonly CoverOffer[] } | null;
  /** The album copy whose release is being chosen (AlbumReleaseHost); null = closed. */
  releaseChooser: AlbumReleaseRef | null;
  /** Bumped by each release choice: an open panel reads the album's tracks again. */
  releaseNonce: number;
  /** What the Liner Notes screen holds on, opened from an album's or an artist's page; null = it
   *  follows what is playing. Kept while another screen shows, for it to open on again (setScreen),
   *  and so read only while it is the screen. */
  linerHold: LinerHold | null;
  /** The Liner Notes tab shown: set by what opened the screen, then by the tab chosen. */
  linerTab: LinerTab;
  paletteOpen: boolean;
  displayMode: boolean;
  /** Lyrics drawer on the Now Playing screen (ephemeral, not persisted). */
  lyricsOpen: boolean;
  /** The Stream drawer on Now Playing (mutually exclusive with lyrics; overlays/StreamPanel). */
  streamOpen: boolean;
  /** Per-screen list filters — session only; always visible in the screen's header box. */
  screenFilters: {
    queue: string;
    presets: string;
    library: string;
    favorites: string;
    playlists: string;
    "recently-played": string;
  };
  /** True while the full-window ambient backdrop is showing — chrome goes transparent. */
  ambientWindowActive: boolean;
  /** Mini window only: cursor is over the window (pushed from main). */
  miniHover: boolean;
  /**
   * Tray panel only. It is HIDDEN rather than destroyed between uses, so the
   * renderer never remounts — `trayOpens` counts openings so an effect can
   * fire on each one (pick the right tab, scroll to the playing row), which a
   * bare boolean couldn't do for two opens in a row on the same tab.
   */
  trayPanelVisible: boolean;
  trayOpens: number;
  /** Live sleep timer, mirrored from the main process (arm via tt.setSleep). */
  sleep: SleepTimer | null;
  /** Local recently-played log, newest first (mirrored from the main process). */
  recents: RecentTrack[];
  /** The session's undo stack (Cmd-Z), newest last. UNDO-ONLY by design —
   *  redo doubles the closure engineering; the shape allows adding it later.
   *  Entries are exact-inverse closures; the toast Undo buttons and Cmd-Z
   *  consume the SAME entries, so they can never double-restore. */
  undoStack: Array<{ id: number; label: string; run: UndoRun } & UndoScope>;
  /** The nav-rail row a live drag is hovering (drag-to-rail) — the Nav
   *  reads it for the drop highlight; null outside a drag. */
  navDropTarget: Screen | null;
  /** True while any drag that could reach the rail is in flight — the Nav
   *  suppresses its hover treatments so only real targets ever light. */
  navDragActive: boolean;
  /** The listening record's truth row, pushed after every append. Null until
   *  the History tab's first fetch or the first push. */
  listeningStats: ListeningRecordStats | null;
  /** The record aggregated for the reading surfaces (0.8.0): null until the
   *  first surface asks (loadPlayStats), then kept live by folding each pushed
   *  play event with the shared fold. */
  playStats: PlayStats | null;
  loadPlayStats(): Promise<void>;
  /** The History Timeline's feedstock (0.8.0 round two): the record's years,
   *  and the years read so far — a year at a time, the newest on first visit.
   *  A pushed event lands in its year when that year is loaded. */
  history: {
    years: number[] | null;
    loaded: Record<number, ListeningEvent[]>;
    /** The record's streamers with line counts (lib/historyStreamers reads it); null until asked. */
    streamers: Array<{ streamer: string | null; count: number }> | null;
  };
  loadHistoryYears(): Promise<void>;
  loadHistoryStreamers(): Promise<void>;
  loadHistoryYear(year: number): Promise<void>;
  /** Local favorites, newest-hearted first (mirrored from the main process). */
  favorites: Favorite[];
  playlists: Playlist[];
  /** Live playlist-activation progress (null when idle). */
  playlistActivation: PlaylistActivation | null;
  /** What the streamer was doing when it last went to sleep (the standby face's offer). */
  held: HeldState | null;
  /** See LibraryTarget — set by Favorites, consumed by LibraryScreen. */
  libraryTarget: LibraryTarget | null;
  /** See LastStation — session-only, set by every in-app streamRadio play. */
  lastStation: LastStation | null;
  /** MCP server state, mirrored from the main process. */
  mcpStatus: McpStatus;
  /** Display on other screens' server (main/app/display): read when its card shows, then
   *  pushed as it starts, stops or fails; null until read. */
  displayStatus: DisplayStatus | null;
  /** ListenBrainz refuses this account's listens until its email is verified (main/lookups/
   *  scrobbler): read when Settings › Connections shows, then pushed. */
  lbEmailNeeded: boolean;
  /** The screens that asked to control playback, and the one being asked about (main/app/display):
   *  read when the prompt mounts, then pushed; null until read. */
  displayScreens: DisplayScreens | null;
  /** A wake schedule missed while the computer slept — offered, never fired.
   *  The Schedules tab shows it; the OS notification is the other surface. */
  missedSchedule: MissedSchedule | null;
  /** Local media-index state per known server (Settings + Library UI). */
  mediaIndex: MediaIndexStatus[];
  /** The media servers as main last listed them (null until it has). */
  mediaServers: MediaServerInfo[] | null;
  /** Self-update consent-flow state, mirrored from the main process. */
  update: UpdateState | null;
  /** One-shot deep link into a Settings tab (e.g. the nav update dot →
   *  Updates); SettingsScreen consumes and clears it. */
  settingsJump: string | null;
  jumpToSettingsTab: (tab: string) => void;
  clearSettingsJump: () => void;
  /** One-shot: Check for Updates… asked the feed, so Settings › Updates checks as it opens
   *  (UpdatesSection consumes and clears it, showing the check's outcome). */
  updateCheckAsk: boolean;
  clearUpdateCheckAsk: () => void;
  /** One-shot deep link into History's Timeline at a moment (the album
   *  header's "last played" fact); the Timeline consumes and clears it. */
  historyJump: { at: number; nonce: number } | null;
  jumpToHistory: (at: number) => void;
  clearHistoryJump: () => void;
  /**
   * One-shot ask: open the Library ready to search (palette / ⌘F).
   *
   * Carries its OWN id rather than pairing with the reset nonce as it used to.
   * ⌘F must not take the front-door path — resetting the browse tree under a
   * search means exiting the search drops you at the root instead of where you
   * were — so it no longer bumps that nonce, which leaves the nonce unable to
   * tell two consecutive ⌘F presses apart. The consumer claims an id once and
   * clears the ask (see clearLibrarySearchTarget), which is what keeps a stale
   * ask from re-firing on a later mount.
   */
  librarySearchTarget: { id: number; query?: string } | null;
  /** `query` seeds the search box (the Search→Library handoff: "See all N in
   *  the Library" brings the unified query along). Without it, ⌘F semantics —
   *  find-recall brings back the last search. */
  requestLibrarySearch: (query?: string) => void;
  clearLibrarySearchTarget: () => void;
  /**
   * One-shot ask: open the unified Search screen with its input focused.
   * Same id-and-clear contract as librarySearchTarget — a request made before
   * the screen mounts still lands, and it can't re-fire on a later mount.
   * `query` seeds the box (the Library→Search pivot: "Search everywhere for
   * <artist>"); without it the recalled query is merely selected.
   */
  searchRequest: { id: number; query?: string; scope?: SearchScope } | null;
  /** A pivot ("Search everywhere for X" from a ⋯ menu) is an ordinary
   *  navigation: the one history records where it left, so ⌘← returns there.
   *  (Until 2026-08-23 a parallel back-pointer recorded by the pivot did this.) */
  /** `scope` narrows the Search screen for now (a pivot's Everything, a link's one category),
   *  the remembered scope kept. */
  requestSearch: (query?: string, scope?: SearchScope) => void;
  clearSearchRequest: () => void;
  /** One-shot ask: open Playlists with this playlist selected (search results
   *  OPEN a playlist rather than playing it — containers open, leaves play). */
  playlistsJump: string | null;
  jumpToPlaylist: (id: string) => void;
  clearPlaylistsJump: () => void;

  toast: ToastData | null;
  showToast: (toast: Omit<ToastData, "id">) => void;
  /**
   * NEWS WAITS FOR AN UNDO OFFER (0.20.0): what the app says in its own time, long after anyone asked
   * (a library indexed, an analysis done), never takes the place of an offer to undo. It shows at once
   * with no offer up, else once the offer has gone, one after another. `make` is asked as its turn
   * comes, and may have nothing left to say (null). What someone does next still goes by showToast,
   * the newest in the one slot.
   */
  showNews: (make: () => Omit<ToastData, "id"> | null) => void;
  /** The news waiting its turn. */
  news: Array<() => Omit<ToastData, "id"> | null>;
  /** Push an undoable action; returns the entry id for a toast button to
   *  target. `label` names the ORIGINAL action, Title Case ("Move 3
   *  Tracks") — the menu shows "Undo <label>", the toast "Undid <label>". */
  pushUndo: (label: string, run: UndoRun, scope?: UndoScope) => number;
  /** Run and consume one undo entry — the top for Cmd-Z, a specific id for
   *  a toast button. False when there is nothing (left) to undo. */
  runUndo: (id?: number) => boolean;
  setNavDropTarget: (target: Screen | null) => void;
  setNavDragActive: (active: boolean) => void;
  dismissToast: () => void;
  /** In-app recall memory (see Snapshot.lastRecalledPresetId). */
  lastRecalledPresetId: number | null;
  /** Presets whose last recall came to nothing, as main decided it (main/device/recallWatch, 0.15.0):
   *  the Presets screen's repair chip. */
  deadPresets: number[];
  /** A recall again, or a repair: the chip goes. */
  clearDeadPreset: (id: number) => void;
  setScreen: (screen: Screen) => void;
  /** Opens Liner Notes holding on an album or an artist (their pages' way in), or following. */
  /** Liner Notes, held on an album or an artist, or (null) following the music; on `tab` where
   *  given (the palette's About the artist, the album, the track), else the one it opens on. */
  openLinerNotes: (hold: LinerHold | null, tab?: LinerTab) => void;
  /** Holds Liner Notes on something, on its own tab, or (null) has it follow the music again, on the
   *  tab it is on. */
  setLinerHold: (hold: LinerHold | null) => void;
  /** The screen letting go of a hold on its own (the album held began playing): no history step,
   *  the tab kept. */
  releaseLinerHold: () => void;
  setLinerTab: (tab: LinerTab) => void;
  setDiagnosticsOpen: (open: boolean) => void;
  /** The frame ring main answered when this window's drawer opened (diagnosticsWatch). */
  adoptFrames: (frames: FrameEntry[]) => void;
  setShortcutsOpen: (open: boolean) => void;
  setTipsOpen: (open: boolean) => void;
  setInfoOpen: (open: boolean) => void;
  /** Opens (or closes, with null) the Info modal; a list makes it step (lib/infoSteps), and any
   *  open without one is a lone Info. */
  setMediaInfo: (target: MediaInfoTarget | null, list?: InfoList | null) => void;
  setArtistChoices: (choices: Record<string, ChosenPicture>) => void;
  setPictureChooser: (chooser: { name: string; covers?: readonly CoverOffer[] } | null) => void;
  setReleaseChooser: (ref: AlbumReleaseRef | null) => void;
  bumpReleaseNonce: () => void;
  /** EXPERIMENT (0.7 exploration): the album-DR map (albumDrKey -> AlbumDr),
   *  loaded lazily by useAlbumDr and updated in place by Analyze audio. */
  albumDr: Record<string, AlbumDr>;
  /** Bumped when main remade the stored analyses' summaries (the rows' measured facts read
   *  again: useKnownStats). */
  analysisStatsEpoch: number;
  /** The last artist whose picture changed anywhere (main's artistPicture push), counted, so
   *  lib/artistPictures asks for it again in every window and on every second screen. */
  artistPictureChange: { name: string; n: number } | null;
  /** The last passing play whose cover was copied from the streamer (main's coverCaptured push),
   *  counted, so lib/bestArt asks again for that play in every window and on every second screen. */
  coverCaptured: { key: string; n: number } | null;
  setAlbumDr: (map: Record<string, AlbumDr>) => void;
  setAlbumDrEntry: (key: string, entry: AlbumDr) => void;
  /** EXPERIMENT: the running sweep's position (null = idle). */
  analysisProgress: AnalysisProgress | null;
  setAnalysisProgress: (p: AnalysisProgress | null) => void;
  /** The album being played, analyzed while it plays; null when no such pass runs. */
  albumPass: AlbumPass | null;
  setPaletteOpen: (open: boolean) => void;
  setDisplayMode: (on: boolean) => void;
  setLyricsOpen: (open: boolean) => void;
  setStreamOpen: (open: boolean) => void;
  setScreenFilter: (screen: keyof TTState["screenFilters"], text: string) => void;
  /** Navigate to the Library opened at a specific node (Favorites → album). */
  openInLibrary: (target: Omit<LibraryNodeTarget, "nonce">) => void;
  openArtistInLibrary: (artist: string) => void;
  openGenreInLibrary: (genre: string) => void;
  clearLibraryTarget: () => void;
  setLastStation: (st: LastStation) => void;
  setAmbientWindowActive: (on: boolean) => void;
  setSettings: (settings: AppSettings) => void;
  /** THE settings write path: round-trip through main, adopt the result. */
  saveSettings: (patch: Partial<AppSettings>) => Promise<void>;
  setQueueItems: (items: QueueListItem[]) => void;
  init: (snapshot: Snapshot) => void;
  applyPush: (msg: PushMessage) => void;
  /** Application-menu clicks forwarded from the main process (main window only). */
  applyMenu: (command: MenuCommand) => void;
}

/** The spot being left right now, as a history entry (the Library's snapshot rides along, and
 *  Liner Notes' tab and hold). */
const leaving = (s: {
  screen: Screen;
  libraryLocation: LibrarySpot | null;
  linerTab: LinerTab;
  linerHold: LinerHold | null;
}): NavEntry =>
  s.screen === "library" && s.libraryLocation
    ? { screen: "library", library: s.libraryLocation }
    : s.screen === "liner-notes"
      ? { screen: "liner-notes", liner: { tab: s.linerTab, hold: s.linerHold } }
      : { screen: s.screen };
/** The steps Back keeps: the oldest go past this many. */
const NAV_MAX = 100;
/** The back stack with one more step, the oldest let go past NAV_MAX. */
const withStep = (stack: readonly NavEntry[], entry: NavEntry): NavEntry[] =>
  [...stack, entry].slice(-NAV_MAX);

/** History push for a navigation to `screen` from state `s` — nothing for a same-screen re-invoke. */
const navTo = (
  s: {
    screen: Screen;
    navBackStack: NavEntry[];
    libraryLocation: LibrarySpot | null;
    linerTab: LinerTab;
    linerHold: LinerHold | null;
  },
  screen: Screen,
): Partial<{ navBackStack: NavEntry[]; navForwardStack: NavEntry[]; arrivedByHistory: boolean }> =>
  screen === s.screen
    ? {}
    : {
        navBackStack: withStep(s.navBackStack, leaving(s)),
        navForwardStack: [],
        arrivedByHistory: false,
      };
/** A step inside Liner Notes (another tab, another hold) as history, while the screen shows. */
const linerStep = (s: {
  screen: Screen;
  navBackStack: NavEntry[];
  libraryLocation: LibrarySpot | null;
  linerTab: LinerTab;
  linerHold: LinerHold | null;
}): Partial<{
  navBackStack: NavEntry[];
  navForwardStack: NavEntry[];
  arrivedByHistory: boolean;
}> =>
  s.screen === "liner-notes"
    ? {
        navBackStack: withStep(s.navBackStack, leaving(s)),
        navForwardStack: [],
        arrivedByHistory: false,
      }
    : {};
/** Liner Notes as it was left: what it held, unless that is who plays now, and the tab. */
const linerAsLeft = (
  s: Pick<TTState, "linerHold" | "linerTab" | "settings" | "playState" | "nowPlaying">,
): Pick<TTState, "linerHold" | "linerTab"> => ({
  linerHold: heldUnlessPlaying(s.linerHold, [s.playState, s.nowPlaying]),
  linerTab: s.linerHold ? s.linerTab : s.settings.linerTab,
});
let navRestoreSeq = 0;

// The pointer-vs-readout disagreement (shared/playingEntry) must PERSIST before
// the playing row moves: an ordinary boundary delivers the two as separate
// pushes and they disagree for a beat. The clock lives here, beside the one
// field it feeds; the timer re-derives once the window has passed.
let disagree: { key: string; since: number } | null = null;
let settleTimer: ReturnType<typeof setTimeout> | null = null;
/** What a play state is playing, for the playhead's sake: the queue entry, else the
 *  station or the title, else the source alone (a cast reporting nothing). */
function trackIdentity(ps: ZonePlayState | null | undefined): string {
  if (!ps) return "";
  const md = ps.metadata;
  return `${ps.queue_id ?? ""}|${md?.station ?? ""}|${md?.title ?? ""}|${md?.source ?? ""}`;
}

function settledPlayId(queue: QueueList | null, playState: ZonePlayState | null): number | null {
  const { raw, content } = contentPlayId(queue, playState);
  if (content == null) {
    disagree = null;
    return raw;
  }
  const key = `${raw}|${content}`;
  const now = Date.now();
  if (!disagree || disagree.key !== key) {
    disagree = { key, since: now };
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      settleTimer = null;
      const s = useStore.getState();
      useStore.setState({ effectivePlayId: settledPlayId(s.queue, s.playState) });
    }, PLAYING_SETTLE_MS + 50);
    return raw;
  }
  return now - disagree.since >= PLAYING_SETTLE_MS ? content : raw;
}

export const useStore = create<TTState>((set, get) => ({
  screen: "now-playing",
  libraryResetNonce: 0,
  navBackStack: [],
  navForwardStack: [],
  navRestore: null,
  arrivedByHistory: false,
  navPush: (entry) =>
    set((s) => ({ navBackStack: withStep(s.navBackStack, entry), navForwardStack: [] })),
  libraryLocation: null,
  setLibraryLocation: (spot) => set({ libraryLocation: spot }),
  goBack: () => {
    const s = get();
    const entry = s.navBackStack[s.navBackStack.length - 1];
    if (!entry) return;
    set({
      navBackStack: s.navBackStack.slice(0, -1),
      navForwardStack: [...s.navForwardStack, leaving(s)],
      screen: entry.screen,
      arrivedByHistory: true,
      navRestore: entry.library ? { nonce: ++navRestoreSeq, spot: entry.library } : null,
      ...(entry.liner ? { linerTab: entry.liner.tab, linerHold: entry.liner.hold } : {}),
    });
  },
  goForward: () => {
    const s = get();
    const entry = s.navForwardStack[s.navForwardStack.length - 1];
    if (!entry) return;
    set({
      navForwardStack: s.navForwardStack.slice(0, -1),
      navBackStack: withStep(s.navBackStack, leaving(s)),
      screen: entry.screen,
      arrivedByHistory: true,
      navRestore: entry.library ? { nonce: ++navRestoreSeq, spot: entry.library } : null,
      ...(entry.liner ? { linerTab: entry.liner.tab, linerHold: entry.liner.hold } : {}),
    });
  },
  clearNavRestore: () => set({ navRestore: null }),
  connection: { phase: "idle" },
  stateHost: null,
  devices: [],
  discovering: false,
  settings: DEFAULT_SETTINGS,

  playState: null,
  effectivePlayId: null,
  stationTunedAt: null,
  nowPlaying: null,
  zoneState: null,
  queue: null,
  presets: null,
  systemInfo: null,
  systemPower: null,
  systemPowerFresh: false,
  waking: false,
  wakingFor: null,
  lastStandbyMode: null,
  firmwareUpdate: null,
  sources: null,
  zoneAudio: null,
  audioSpec: null,
  systemDisplay: null,
  displaySpec: null,
  powerSpec: null,
  playhead: null,

  frames: [],
  logs: [],
  netRequests: [],

  diagnosticsOpen: false,
  shortcutsOpen: false,
  tipsOpen: false,
  infoOpen: false,
  mediaInfo: null,
  mediaInfoList: null,
  mediaInfoBack: [],
  mediaInfoForward: [],
  artistChoices: null,
  pictureChooser: null,
  releaseChooser: null,
  releaseNonce: 0,
  linerHold: null,
  linerTab: "track",
  paletteOpen: false,
  displayMode: false,
  lyricsOpen: false,
  streamOpen: false,
  screenFilters: {
    queue: "",
    presets: "",
    library: "",
    favorites: "",
    playlists: "",
    "recently-played": "",
  },
  ambientWindowActive: false,
  miniHover: false,
  trayPanelVisible: false,
  trayOpens: 0,
  sleep: null,
  recents: [],
  listeningStats: null,
  playStats: null,
  history: { years: null, loaded: {}, streamers: null },
  undoStack: [],
  navDropTarget: null,
  navDragActive: false,
  favorites: [],
  playlists: [],
  playlistActivation: null,
  held: null,
  libraryTarget: null,
  lastStation: null,
  mcpStatus: { running: false, url: null, error: null },
  displayStatus: null,
  lbEmailNeeded: false,
  displayScreens: null,
  missedSchedule: null,
  mediaIndex: [],
  mediaServers: null,
  update: null,
  settingsJump: null,
  jumpToSettingsTab: (tab) => {
    get().setScreen("settings");
    set({ settingsJump: tab });
  },
  clearSettingsJump: () => set({ settingsJump: null }),
  updateCheckAsk: false,
  clearUpdateCheckAsk: () => set({ updateCheckAsk: false }),
  historyJump: null,
  jumpToHistory: (at) => {
    get().setScreen("recently-played");
    if (get().settings.historyView !== "timeline")
      void get().saveSettings({ historyView: "timeline" });
    set((s) => ({ historyJump: { at, nonce: (s.historyJump?.nonce ?? 0) + 1 } }));
  },
  clearHistoryJump: () => set({ historyJump: null }),
  librarySearchTarget: null,
  requestLibrarySearch: (query) =>
    // Deliberately NOT setScreen('library'): from inside the Library that's the
    // front door, and a ⌘F shouldn't throw away where you were browsing.
    set((s) => ({
      ...navTo(s, "library"),
      screen: "library",
      librarySearchTarget: { id: ++librarySearchSeq, query },
    })),
  clearLibrarySearchTarget: () => set({ librarySearchTarget: null }),
  searchRequest: null,
  requestSearch: (query, scope) =>
    set((s) => ({
      ...navTo(s, "search"),
      screen: "search",
      searchRequest: { id: ++searchSeq, query, scope },
    })),
  clearSearchRequest: () => set({ searchRequest: null }),
  playlistsJump: null,
  jumpToPlaylist: (id) =>
    set((s) => ({
      ...navTo(s, "playlists"),
      screen: "playlists",
      playlistsJump: id,
    })),
  clearPlaylistsJump: () => set({ playlistsJump: null }),

  toast: null,
  showToast: (toast) => set({ toast: { ...toast, id: ++toastNonce } }),
  news: [],
  showNews: (make) => {
    const { toast, news, showToast } = get();
    if (toast?.action?.undo || news.length > 0) return set({ news: [...news, make] });
    const said = make();
    if (said) showToast(said);
  },
  loadPlayStats: async () => {
    if (get().playStats != null || playStatsLoading) return;
    playStatsLoading = true;
    try {
      const data = await tt.playStats();
      set({ playStats: data });
    } catch {
      // the record is unreadable or absent: the surfaces simply show no counts
    } finally {
      playStatsLoading = false;
    }
  },
  loadHistoryYears: async () => {
    try {
      const years = await tt.listeningYears();
      set((s) => ({ history: { ...s.history, years } }));
    } catch {
      set((s) => ({ history: { ...s.history, years: [] } }));
    }
  },
  loadHistoryStreamers: async () => {
    try {
      const streamers = await tt.listeningStreamers();
      set((s) => ({ history: { ...s.history, streamers } }));
    } catch {
      set((s) => ({ history: { ...s.history, streamers: [] } }));
    }
  },
  loadHistoryYear: async (year) => {
    if (get().history.loaded[year] != null) return;
    try {
      const r = await tt.listeningYear(year);
      set((s) => ({
        history: { ...s.history, loaded: { ...s.history.loaded, [year]: r.events } },
      }));
    } catch {
      // an unreadable year: the Timeline shows the years it has
    }
  },
  setNavDropTarget: (target) => {
    if (get().navDropTarget !== target) set({ navDropTarget: target });
  },
  setNavDragActive: (active) => {
    if (get().navDragActive !== active) set({ navDragActive: active });
  },
  pushUndo: (label, run, scope) => {
    const id = ++undoNonce;
    // Cap ~20: an undo stack is a pocket, not an archive.
    const undoStack = [...get().undoStack, { id, label, run, ...scope }].slice(-20);
    set({ undoStack });
    void tt.undoLabelSet(label);
    return id;
  },
  runUndo: (id) => {
    const stack = get().undoStack;
    const entry = id != null ? stack.find((e) => e.id === id) : stack[stack.length - 1];
    if (!entry) return false;
    const undoStack = stack.filter((e) => e !== entry);
    set({ undoStack });
    void tt.undoLabelSet(undoStack[undoStack.length - 1]?.label ?? null);
    const ran = entry.run();
    const refused = (r: Undone): boolean => {
      if (r) get().showToast({ kind: "error", text: r.refused });
      return r != null;
    };
    if (ran instanceof Promise) void ran.then(refused, () => {});
    else if (refused(ran)) return true;
    get().showToast({ kind: "success", text: `Undid ${entry.label}` });
    return true;
  },
  dismissToast: () => {
    // the slot is free: the first of the news that waited and still has something to say
    const waiting = [...get().news];
    let said: Omit<ToastData, "id"> | null = null;
    while (said == null && waiting.length > 0) said = waiting.shift()!();
    set({ toast: said ? { ...said, id: ++toastNonce } : null, news: waiting });
  },
  lastRecalledPresetId: null,
  deadPresets: [],
  /**
   * Library is the only screen with a memory to disturb, so it's the only one
   * with a rule here: asking for Library WHILE ALREADY THERE is the front door
   * and resets to the source list; ARRIVING from another screen picks up where
   * the last visit left off.
   *
   * This reverses the old rule (2026-07-17), which bumped on every navigation because
   * "Library means the front door" and there was no other way back to the top.
   * There are two now — re-clicking the nav row from inside the screen, and the
   * breadcrumb root — so the reset keeps its escape hatch while a browse tree
   * stops forgetting your place every time you glance at Now Playing.
   */
  setScreen: (screen) =>
    set((s) => ({
      // any plain navigation invalidates the pivot's back-link — browser
      // rules: going somewhere new kills the stale "back"
      // …and records the spot being left (history); a same-screen re-invoke
      // of the Library is its front-door reset, not a navigation
      ...navTo(s, screen),
      // the screen's own letter on a held Liner Notes follows the music again as a step Back
      // retraces, as any change of what it holds is
      ...(screen === "liner-notes" && s.linerHold != null ? linerStep(s) : {}),
      ...(screen === "library" && s.screen === "library"
        ? { screen, libraryResetNonce: s.libraryResetNonce + 1 }
        : { screen }),
      // Liner Notes reached any plain way (the rail, its letter, a link) opens where it was left, as
      // the Library does: what it held and its tab, else the music on the tab last read. Asked for
      // while it shows, it follows the music, keeping the tab being read
      ...(screen !== "liner-notes"
        ? {}
        : s.screen === "liner-notes"
          ? { linerHold: null }
          : linerAsLeft(s)),
    })),
  // a hold opens on its own tab (an album's on Album, an artist's on Artist), and a hold changed
  // from inside the screen (a sleeve, a name) shows its tab too
  openLinerNotes: (asked, tab) =>
    set((s) => {
      const linerTab = tab ?? linerTabOf(asked);
      const linerHold = heldUnlessPlaying(asked, [s.playState, s.nowPlaying]);
      // already here, another hold or tab is a step as setLinerHold's is, and the same one is none
      const same = sameHold(s.linerHold, linerHold) && s.linerTab === linerTab;
      return {
        ...(s.screen !== "liner-notes" ? navTo(s, "liner-notes") : same ? {} : linerStep(s)),
        screen: "liner-notes",
        linerHold,
        linerTab,
      };
    }),
  // a change of tab or of what the screen holds is a step Back retraces, as a screen is
  setLinerHold: (asked) =>
    set((s) => ({
      ...linerStep(s),
      linerHold: heldUnlessPlaying(asked, [s.playState, s.nowPlaying]),
      // going to what's playing keeps the tab being read, as it stays when the song changes
      linerTab: asked ? linerTabOf(asked) : s.linerTab,
    })),
  setLinerTab: (linerTab) =>
    set((s) => (linerTab === s.linerTab ? {} : { ...linerStep(s), linerTab })),
  // the screen letting go of a hold leaves no step, and takes back one that would now be the
  // screen as it is (held on the album that then began playing): Back never does nothing
  releaseLinerHold: () =>
    set((s) => {
      const top = s.navBackStack[s.navBackStack.length - 1];
      const same =
        top?.screen === "liner-notes" && top.liner?.hold == null && top.liner?.tab === s.linerTab;
      return { linerHold: null, ...(same ? { navBackStack: s.navBackStack.slice(0, -1) } : {}) };
    }),
  setDiagnosticsOpen: (diagnosticsOpen) => set({ diagnosticsOpen }),
  adoptFrames: (frames) => set({ frames: frames.slice(-FRAME_RING_SIZE) }),
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
  setTipsOpen: (tipsOpen) => set({ tipsOpen }),
  setInfoOpen: (infoOpen) => set({ infoOpen }),
  // replaces the page shown (a step, a lookup landing); closing empties the history
  setMediaInfo: (mediaInfo, list) =>
    set(
      mediaInfo
        ? { mediaInfo, mediaInfoList: list ?? null }
        : { mediaInfo: null, mediaInfoList: null, mediaInfoBack: [], mediaInfoForward: [] },
    ),
  setArtistChoices: (artistChoices) => set({ artistChoices }),
  setPictureChooser: (pictureChooser) => set({ pictureChooser }),
  setReleaseChooser: (releaseChooser) => set({ releaseChooser }),
  bumpReleaseNonce: () => set((s) => ({ releaseNonce: s.releaseNonce + 1 })),
  albumDr: {},
  analysisStatsEpoch: 0,
  artistPictureChange: null,
  coverCaptured: null,
  setAlbumDr: (albumDr) => set({ albumDr }),
  setAlbumDrEntry: (key, entry) => set((s) => ({ albumDr: { ...s.albumDr, [key]: entry } })),
  analysisProgress: null,
  setAnalysisProgress: (analysisProgress) => set({ analysisProgress }),
  albumPass: null,
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setDisplayMode: (displayMode) => {
    set({ displayMode });
    // main hears every change (the MCP bridge reports it and acts on it, 2026-09-14)
    tt.reportDisplayMode(displayMode);
  },
  // The two Now Playing drawers are mutually exclusive — opening one closes
  // the other here, so every opener (header buttons, future palette entries)
  // inherits the rule.
  setLyricsOpen: (lyricsOpen) =>
    set(lyricsOpen ? { lyricsOpen, streamOpen: false } : { lyricsOpen }),
  setStreamOpen: (streamOpen) =>
    set(streamOpen ? { streamOpen, lyricsOpen: false } : { streamOpen }),
  setScreenFilter: (screen, text) =>
    set((s) => ({ screenFilters: { ...s.screenFilters, [screen]: text } })),
  // The target is stamped with the nonce it belongs to — the consuming
  // effect matches on it (idempotent; see LibraryTarget.nonce).
  openInLibrary: (target) =>
    set((s) => ({
      ...navTo(s, "library"),
      libraryTarget: { ...target, nonce: s.libraryResetNonce + 1 },
      screen: "library",
      libraryResetNonce: s.libraryResetNonce + 1,
    })),
  openArtistInLibrary: (artist) =>
    set((s) => ({
      ...navTo(s, "library"),
      libraryTarget: { artist, nonce: s.libraryResetNonce + 1 },
      screen: "library",
      libraryResetNonce: s.libraryResetNonce + 1,
    })),
  openGenreInLibrary: (genre) =>
    set((s) => ({
      ...navTo(s, "library"),
      libraryTarget: { genre, nonce: s.libraryResetNonce + 1 },
      screen: "library",
      libraryResetNonce: s.libraryResetNonce + 1,
    })),
  clearLibraryTarget: () => set({ libraryTarget: null }),
  setLastStation: (lastStation) => set({ lastStation }),
  setAmbientWindowActive: (ambientWindowActive) => set({ ambientWindowActive }),
  clearDeadPreset: (id) =>
    set((s) =>
      s.deadPresets.includes(id) ? { deadPresets: s.deadPresets.filter((x) => x !== id) } : s,
    ),
  setSettings: (settings) => set({ settings }),
  saveSettings: async (patch) => {
    const settings = await tt.setSettings(patch);
    set({ settings });
  },
  setQueueItems: (items) => set((s) => (s.queue ? { queue: { ...s.queue, items } } : {})),

  init: (snap) =>
    set({
      connection: snap.connection,
      stateHost: "host" in snap.connection ? snap.connection.host : null,
      devices: snap.devices,
      discovering: snap.discovering,
      settings: snap.settings,
      playState: snap.playState,
      effectivePlayId: settledPlayId(snap.queue, snap.playState),
      // Opened mid-broadcast: count from app start — honest for what the
      // app has observed.
      stationTunedAt: isRadioMetadata(snap.playState?.metadata) ? Date.now() : null,
      nowPlaying: snap.nowPlaying,
      zoneState: snap.zoneState,
      lastRecalledPresetId: snap.lastRecalledPresetId,
      queue: snap.queue,
      presets: snap.presets,
      systemInfo: snap.systemInfo,
      systemPower: snap.systemPower,
      // Snapshot power is main's live cache — fresh exactly when the snapshot
      // describes a connection that is up right now.
      systemPowerFresh: snap.connection.phase === "connected" && snap.systemPower != null,
      // The eco hint needs the standby mode even when systemPower arrives via
      // the boot snapshot rather than a push (fresh launches).
      ...(snap.systemPower?.standby_mode != null
        ? { lastStandbyMode: snap.systemPower.standby_mode }
        : {}),
      firmwareUpdate: snap.firmwareUpdate,
      sources: snap.sources,
      zoneAudio: snap.zoneAudio,
      audioSpec: snap.audioSpec,
      systemDisplay: snap.systemDisplay,
      displaySpec: snap.displaySpec,
      powerSpec: snap.powerSpec,
      sleep: snap.sleep,
      recents: snap.recents,
      favorites: snap.favorites,
      playlists: snap.playlists,
      playlistActivation: snap.playlistActivation,
      held: snap.held,
      mcpStatus: snap.mcpStatus,
      missedSchedule: snap.missedSchedule,
      mediaIndex: snap.mediaIndex,
      // a position the streamer answers empty (radio, a blind cast) is no playhead
      playhead:
        snap.position?.position != null ? { secs: snap.position.position, at: Date.now() } : null,
      frames: snap.frames,
      logs: snap.logs,
      netRequests: snap.netRequests,
    }),

  applyPush: (msg) =>
    set((s) => {
      switch (msg.kind) {
        case "connection": {
          // Connecting to a DIFFERENT device blanks the previous streamer's
          // state — its queue/presets otherwise linger until the new device's
          // pushes land. Same-host reconnects keep state: brief drops must
          // not flash the UI empty, and fresh pushes overwrite anyway. A Disconnect
          // between the two changes neither (stateHost).
          const prevHost = s.stateHost;
          const nextHost = "host" in msg.state ? msg.state.host : null;
          if (msg.state.phase === "connecting" && prevHost != null && nextHost !== prevHost) {
            return {
              // the steps of its queue and its presets were the other streamer's
              undoStack: stepsLeft(s.undoStack, (e) => !e.queue && !e.streamer),
              connection: msg.state,
              stateHost: nextHost,
              playState: null,
              stationTunedAt: null,
              nowPlaying: null,
              zoneState: null,
              queue: null,
              presets: null,
              systemInfo: null,
              systemPower: null,
              systemPowerFresh: false,
              firmwareUpdate: null,
              sources: null,
              zoneAudio: null,
              audioSpec: null,
              systemDisplay: null,
              displaySpec: null,
              powerSpec: null,
              sleep: null,
              playhead: null,
            };
          }
          const stateHost = nextHost ?? prevHost;
          return msg.state.phase === "connected"
            ? { connection: msg.state, stateHost }
            : { connection: msg.state, stateHost, systemPowerFresh: false };
        }
        case "devices":
          return { devices: msg.devices, discovering: msg.discovering };
        case "playState": {
          const radioNow = isRadioMetadata(msg.data.metadata);
          const stationChanged =
            radioNow &&
            (!isRadioMetadata(s.playState?.metadata) ||
              msg.data.metadata?.station !== s.playState?.metadata?.station);
          return {
            playState: msg.data,
            effectivePlayId: settledPlayId(s.queue, msg.data),
            stationTunedAt: !radioNow
              ? null
              : stationChanged
                ? Date.now()
                : (s.stationTunedAt ?? Date.now()),
            // a push without a position keeps the playhead only while the track is the
            // same: a new track (or a source that reports no position at all, AirPlay
            // with no details) starts from nothing rather than counting on from the
            // last track's clock (2026-09-16: the bar read 1:15:42 under an AirPlay
            // session the streamer reported blank)
            playhead:
              msg.data.position != null
                ? { secs: msg.data.position, at: Date.now() }
                : trackIdentity(msg.data) === trackIdentity(s.playState)
                  ? s.playhead
                  : null,
          };
        }
        case "position":
          return {
            playhead:
              msg.data.position != null ? { secs: msg.data.position, at: Date.now() } : null,
          };
        case "nowPlaying":
          return { nowPlaying: msg.data };
        case "zoneState":
          return { zoneState: msg.data };
        case "queue":
          return {
            queue: msg.data,
            effectivePlayId: settledPlayId(msg.data, s.playState),
            // another queue in its place (an album played, a playlist): its steps would put a track
            // of the old one among the new
            ...(anotherQueue(s.queue, msg.data)
              ? { undoStack: stepsLeft(s.undoStack, (e) => !e.queue) }
              : {}),
          };
        case "presets":
          return { presets: msg.data };
        case "systemInfo":
          return { systemInfo: msg.data };
        case "systemPower":
          return {
            systemPower: msg.data,
            systemPowerFresh: true,
            lastStandbyMode: msg.data?.standby_mode ?? s.lastStandbyMode,
          };
        case "waking":
          return { waking: msg.waking, wakingFor: msg.waking ? (msg.asked ?? null) : null };
        case "firmwareUpdate":
          return { firmwareUpdate: msg.data };
        case "sources":
          return { sources: msg.data };
        case "zoneAudio":
          return { zoneAudio: msg.data };
        case "audioSpec":
          return { audioSpec: msg.data };
        case "systemDisplay":
          return { systemDisplay: msg.data };
        case "displaySpec":
          return { displaySpec: msg.data };
        case "powerSpec":
          return { powerSpec: msg.data };
        case "frame": {
          const frames = [...s.frames, msg.entry];
          if (frames.length > FRAME_RING_SIZE) frames.splice(0, frames.length - FRAME_RING_SIZE);
          return { frames };
        }
        case "notice":
          return { toast: { kind: "error", text: msg.text, id: ++toastNonce } };
        case "log": {
          const logs = [...s.logs, msg.entry];
          if (logs.length > LOG_RING_SIZE) logs.splice(0, logs.length - LOG_RING_SIZE);
          return { logs };
        }
        case "miniHover":
          return { miniHover: msg.hovered };
        case "trayPanel":
          return {
            trayPanelVisible: msg.visible,
            trayOpens: msg.visible ? s.trayOpens + 1 : s.trayOpens,
          };
        case "sleep":
          return { sleep: msg.sleep };
        case "recalledPreset":
          return { lastRecalledPresetId: msg.id };
        case "presetRecallDead":
          return s.deadPresets.includes(msg.id) ? {} : { deadPresets: [...s.deadPresets, msg.id] };
        // recalled again from anywhere: the window's mark goes too (its own click clears at once)
        case "presetDeadCleared":
          return s.deadPresets.includes(msg.id)
            ? { deadPresets: s.deadPresets.filter((x) => x !== msg.id) }
            : {};
        case "recents":
          return { recents: msg.data };
        case "albumDr":
          return { albumDr: { ...s.albumDr, [msg.key]: msg.entry } };
        case "analysisStats":
          return { analysisStatsEpoch: s.analysisStatsEpoch + 1 };
        case "coverCaptured":
          return { coverCaptured: { key: msg.key, n: (s.coverCaptured?.n ?? 0) + 1 } };
        case "artistPicture":
          // asked again by lib/artistPictures, which watches this
          return {
            artistPictureChange: { name: msg.name, n: (s.artistPictureChange?.n ?? 0) + 1 },
          };
        case "listening":
          return { listeningStats: msg.data };
        case "playStats":
          // a re-seed (the record was cleared): the Timeline re-reads too
          return { playStats: msg.data, history: { years: null, loaded: {}, streamers: null } };
        case "playEvent": {
          // the Timeline: a new line lands in its year when that year is loaded
          const y = new Date(msg.event.at).getFullYear();
          const loadedYear = s.history.loaded[y];
          let history = s.history;
          // the census (streamers) re-reads on the listening push that follows every append
          if (loadedYear)
            history = {
              ...history,
              loaded: { ...s.history.loaded, [y]: [...loadedYear, msg.event] },
            };
          // a year the list hasn't (the record's first play, or the first past New Year with the
          // app left running) joins it, and the views read its file as they do any other; a list
          // nobody has asked for stays unasked
          if (history.years != null && !history.years.includes(y))
            history = { ...history, years: [...history.years, y].sort((a, b) => a - b) };
          const cur = s.playStats;
          if (!cur) return { history };
          // fold into a copy: the surfaces select by reference
          const next: PlayStats = {
            tracks: { ...cur.tracks },
            variants: { ...cur.variants },
            recent: [...cur.recent],
            since: cur.since,
            albumRuns: { ...cur.albumRuns },
          };
          foldPlayEvent(next, msg.event);
          return { playStats: next, history };
        }
        case "favorites":
          return { favorites: msg.data };
        case "mcpStatus":
          return { mcpStatus: msg.status };
        case "displayStatus":
          return { displayStatus: msg.status };
        case "lbEmailNeeded":
          return { lbEmailNeeded: msg.needed };
        case "displayScreens":
          return { displayScreens: msg.screens };
        case "scheduleMissed":
          return { missedSchedule: msg.missed };
        case "mediaIndex":
          return { mediaIndex: msg.statuses };
        case "mediaServers":
          return { mediaServers: msg.servers };
        case "updateState":
          return { update: msg.state.phase === "idle" ? null : msg.state };
        case "netRequest": {
          // start + settle arrive as separate pushes for the same id — upsert
          const idx = s.netRequests.findIndex((e) => e.id === msg.entry.id);
          const netRequests =
            idx >= 0
              ? s.netRequests.map((e, i) => (i === idx ? msg.entry : e))
              : [...s.netRequests, msg.entry];
          if (netRequests.length > NET_RING_SIZE)
            netRequests.splice(0, netRequests.length - NET_RING_SIZE);
          return { netRequests };
        }
        case "menu":
          return {}; // routed to applyMenu in main.tsx; nothing to merge here
        case "playlists":
          return { playlists: msg.data };
        case "playlistActivation":
          return { playlistActivation: msg.state };
        case "held":
          return { held: msg.held };
        case "settings":
          // settings changed outside the renderer (an MCP tool edited
          // schedules) — adopt wholesale, same as a snapshot would
          return { settings: msg.settings };
      }
    }),

  applyMenu: (command) => {
    const s = get();
    switch (command.id) {
      case "undo": {
        // The Edit menu owns Cmd-Z app-wide; route it here: a focused text
        // box keeps NATIVE text undo, everything else hits the app's stack.
        const el = document.activeElement;
        if (el instanceof HTMLElement && el.matches("input, textarea, [contenteditable]")) {
          document.execCommand("undo");
          break;
        }
        s.runUndo();
        break;
      }
      case "about":
        s.setInfoOpen(true);
        break;
      case "palette":
        s.setPaletteOpen(!s.paletteOpen);
        break;
      // ⌘I from the menu (lib/infoHotkey; lazy, as the hotkey's module reads the store)
      case "info":
        void import("@/lib/infoHotkey").then((m) => m.toggleInfo());
        break;
      case "shortcuts":
        s.setShortcutsOpen(!s.shortcutsOpen);
        break;
      case "tips":
        s.setTipsOpen(!s.tipsOpen);
        break;
      case "displayMode":
        s.setDisplayMode(!s.displayMode);
        break;
      // an agent asks for a state, not a toggle (set_display_mode)
      case "displayModeOn":
        s.setDisplayMode(true);
        break;
      case "displayModeOff":
        s.setDisplayMode(false);
        break;
      case "toggleNav":
        // Same round-trip as Nav's collapse button: persist, then adopt.
        void tt
          .setSettings({ navCollapsed: !s.settings.navCollapsed })
          .then((next) => get().setSettings(next));
        break;
      case "screen":
        s.setScreen(command.screen as Screen);
        break;
      case "lyrics":
        s.setScreen("now-playing");
        s.setLyricsOpen(true);
        break;
      // Settings › Updates, from the menus, the tray and the system's notice; Check for Updates…
      // also asks the feed (the section runs the check, so its outcome shows there)
      case "updates":
        s.jumpToSettingsTab("updates");
        if (command.check) set({ updateCheckAsk: true });
        break;
      // an agent's analyze_album: the album's Analyze audio (its sweep queue and busy guard, so a
      // repeated delivery is one run), the album found in the index main named it from
      case "analyzeAlbum":
        void Promise.all([import("@/lib/audioAnalysis"), tt.mediaIndexPools()]).then(
          ([m, pools]) => {
            const album = pools
              .find((p) => p.udn === command.serverUdn)
              ?.albums.find((n) => n.id === command.albumId);
            if (album) void m.analyzeAlbum(album, command.serverUdn, []);
          },
        );
        break;
      // View › Back/Forward (⌘[ ⌘]): the Info window's own pages while it is open, nothing
      // behind another modal, else the app's (lib/keyboardOwner, lib/infoSteps)
      case "navBack":
        if (s.mediaInfo) void import("@/lib/infoSteps").then((m) => m.infoBack());
        else if (!modalHasKeyboard()) s.goBack();
        break;
      case "navForward":
        if (s.mediaInfo) void import("@/lib/infoSteps").then((m) => m.infoForward());
        else if (!modalHasKeyboard()) s.goForward();
        break;
    }
  },
}));

// WHAT LINER NOTES WAS LEFT ON LASTS A SITTING: a streamer waking begins another, and the screen then
// opens on what plays rather than on last night's search. One being read as it wakes stays.
useStore.subscribe((s, was) => {
  if (s.systemPower === was.systemPower || s.screen === "liner-notes" || !s.linerHold) return;
  if (was.systemPower && was.systemPower.power !== "ON" && s.systemPower?.power === "ON")
    useStore.setState({ linerHold: null });
});
