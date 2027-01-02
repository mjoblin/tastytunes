// The typed contract between main, preload, and renderer: what may be said,
// on which channel, in which direction.
//
// Two neighbours split out of here 2026-07-26 (in two passes), when this file
// had grown to ~1,600 lines and a contract change meant reading past a
// 490-line tool catalogue to find it:
//   · model/        — the app's own DOMAIN: everything that would still mean
//                     something with the IPC layer deleted (collections,
//                     settings, media browser, schedules, diagnostics…) plus
//                     the content-identity helpers, a module per domain behind
//                     one barrel since the 0.11.0 sweep. This file imports FROM
//                     it and must never import back, so the contract stays free
//                     of domain churn.
//   · mcpCatalog.ts — the MCP tool catalogue (it too leans on model, not here).
// smoip.ts is a different axis entirely — the STREAMER's wire types, which all
// three of these read and none of them own.
//
// What remains HERE is purely the conversation: channels (IPC), the preload
// surface (TastyTunesApi), the pushes (PushMessage), the commands
// (StreamerCommand), the boot snapshot, and the menu relay.

import type { LibraryGenres } from "./genres";
import type {
  PresetItem,
  Presets,
  QueueList,
  SystemInfo,
  SystemPower,
  SystemSources,
  SystemDisplay,
  SystemDisplaySpec,
  SystemPowerSpec,
  ZoneAudio,
  ZoneAudioSpec,
  ZoneNowPlaying,
  ZonePlayState,
  ZonePosition,
  ZoneState,
} from "./smoip";
import type { StreamingPlace, StreamingSubject } from "./streaming";
import type { DisplayScreens } from "./displayControl";
import type {
  BackupOpened,
  AlbumKind,
  AlbumInfo,
  NotesUnanswered,
  AppSettings,
  ArtistChoice,
  ArtistInfo,
  ArtistLogo,
  ChosenPicture,
  ConnectionState,
  ContentRef,
  DiscoveredDevice,
  DiscTracks,
  Favorite,
  FavoriteAct,
  FavoriteActed,
  FavoriteMedia,
  AlbumPlayed,
  AlbumStart,
  FirmwareStatus,
  FrameEntry,
  LogEntry,
  LyricsQuery,
  LyricsResult,
  McpStatus,
  MediaIndexPools,
  MediaIndexStatus,
  MediaNode,
  MediaItemAction,
  MediaSearchAllGroup,
  MediaServerInfo,
  MissedSchedule,
  NetRequestEntry,
  PictureOffer,
  Playlist,
  PlaylistActivation,
  HeldState,
  PlaylistItem,
  QueueRestoreResult,
  RadioStation,
  ListeningRecordStats,
  ListeningEvent,
  PlayStats,
  EmbeddedArt,
  EmbeddedArtQuery,
  KnownStats,
  RecentTrack,
  SleepTimer,
  TrackInfo,
  TopSong,
  TrackInfoQuery,
  AlbumRecord,
  DiscogsPressing,
  AlbumCreditGrid,
  AlbumPlaces,
  AlbumSingle,
  AlbumVersions,
  AlbumOfGroup,
  ArtistAlbum,
  NewRelease,
  NewReleases,
  ReleasesBy,
  ReleasesSpan,
  ArtistInfluences,
  AppearsOnAlbum,
  ArtistTie,
  CreditArtist,
  SoundsLike,
  WorkedWith,
  PersonAlbum,
  LineageLine,
  MemberBands,
  PictureCredit,
  AlbumReleasePick,
  AlbumNotesRef,
  AlbumReleaseRef,
  AlbumReleaseState,
  ReleaseListing,
  UpdateCheckResult,
  UpdateState,
  MediaInfoQuery,
  LookupPurpose,
  MediaInfoTarget,
  AudioAnalysis,
  AlbumDr,
} from "./model";

/** The one copy of the project URL — user agents, Help menu, release pages. */
export const REPO_URL = "https://github.com/mjoblin/tastytunes";
/** The connection recipes per client and what an agent can and cannot do, one page on the website. */
export const AGENTS_GUIDE_URL = "https://tastytunes.app/agents/";
/** The site's Help page at its section for a streamer that isn't found. */
export const STREAMER_HELP_URL = "https://tastytunes.app/help/#streamer";

/**
 * How main's large-queue refusal crosses IPC: an invoke rejection arrives as
 * a plain Error whose message wraps the original, so the count rides in the
 * message behind this token. Main throws it (LargeQueueError), the renderer's
 * tt wrapper reads it back with largeQueueCount and asks.
 */
export const LARGE_QUEUE_TOKEN = "TT_LARGE_QUEUE";
export function largeQueueCount(e: unknown): number | null {
  const m = new RegExp(`${LARGE_QUEUE_TOKEN}:(\\d+)`).exec(e instanceof Error ? e.message : "");
  return m ? Number(m[1]) : null;
}

/**
 * How main's "the server no longer has this" crosses IPC, the same way: a play or a preset save
 * of an id its server answered as gone (upnpBrowser's ObjectGoneError), after main has looked for
 * the same album or track under its current id and found none (0.13.0-rc.6). The caller says so
 * rather than leave a silent nothing.
 */
export const OBJECT_GONE_TOKEN = "TT_OBJECT_GONE";
export const objectGone = (e: unknown): boolean =>
  (e instanceof Error ? e.message : "").includes(OBJECT_GONE_TOKEN);

// -------------------------------------------------------- main -> renderer push

/**
 * An application-menu click that must run in the renderer. Sent to the main
 * window only (never the mini player); `screen` values are renderer Screen ids.
 */
export type MenuCommand =
  | { id: "undo" }
  | { id: "about" }
  | { id: "palette" }
  | { id: "info" }
  | { id: "shortcuts" }
  | { id: "tips" }
  | { id: "displayMode" }
  | { id: "displayModeOn" }
  | { id: "displayModeOff" }
  | { id: "toggleNav" }
  | { id: "navBack" }
  | { id: "navForward" }
  | { id: "screen"; screen: string }
  /** Now Playing with its full lyrics open: a click on the current lyric line in the mini player or
   *  the menu bar panel. */
  | { id: "lyrics" }
  /** Settings › Updates, from the menus and the tray; check: and ask the feed now. */
  | { id: "updates"; check?: boolean }
  /** An agent's analyze_album: the album's Analyze audio, run in the window (analysis decodes
   *  there), never raising one. */
  | { id: "analyzeAlbum"; serverUdn: string; albumId: string };

export type PushMessage =
  | { kind: "connection"; state: ConnectionState }
  | { kind: "devices"; devices: DiscoveredDevice[]; discovering: boolean }
  | { kind: "playState"; data: ZonePlayState }
  | { kind: "position"; data: ZonePosition }
  | { kind: "nowPlaying"; data: ZoneNowPlaying }
  | { kind: "zoneState"; data: ZoneState }
  | { kind: "queue"; data: QueueList }
  | { kind: "presets"; data: Presets }
  | { kind: "systemInfo"; data: SystemInfo }
  | { kind: "systemPower"; data: SystemPower }
  | { kind: "firmwareUpdate"; data: FirmwareStatus }
  | { kind: "sources"; data: SystemSources }
  | { kind: "zoneAudio"; data: ZoneAudio | null }
  | { kind: "audioSpec"; data: ZoneAudioSpec | null }
  | { kind: "systemDisplay"; data: SystemDisplay | null }
  | { kind: "displaySpec"; data: SystemDisplaySpec | null }
  | { kind: "powerSpec"; data: SystemPowerSpec | null }
  | { kind: "favorites"; data: Favorite[] }
  | { kind: "playlists"; data: Playlist[] }
  | { kind: "playlistActivation"; state: PlaylistActivation | null }
  | { kind: "held"; held: HeldState | null }
  | { kind: "frame"; entry: FrameEntry }
  | { kind: "log"; entry: LogEntry }
  | { kind: "recents"; data: RecentTrack[] }
  /** A passing play's cover was copied from the streamer (by its play key): a big surface showing
   *  a fallback for that play asks again (lib/bestArt). Second screens hear it too. */
  | { kind: "coverCaptured"; key: string }
  /** An album's DR, recorded by main the moment its last track was measured (2026-10-12). */
  | { kind: "albumDr"; key: string; entry: AlbumDr }
  | { kind: "analysisStats" }
  /** An artist's picture changed (chosen, reset, or its chosen copy kept): every window and every
   *  second screen asks for it again (lib/artistPictures). */
  | { kind: "artistPicture"; name: string }
  | { kind: "listening"; data: ListeningRecordStats }
  /** The record's aggregate, whole (after a clear) — the reading surfaces' seed. */
  | { kind: "playStats"; data: PlayStats }
  /** One line appended to the record — the renderer folds it into its stats. */
  | { kind: "playEvent"; event: ListeningEvent }
  /** Settings changed OUTSIDE the renderer (e.g. an MCP tool created a schedule). */
  | { kind: "settings"; settings: AppSettings }
  /** Wake-on-intent in flight: a play-shaped command is waking the streamer. `asked` names
   *  what the command asked for when the verb carries a name (a preset's, a station's), so a
   *  standby face can tell its arrival from the retained state's re-announcement (2026-09-15). */
  | { kind: "waking"; waking: boolean; asked?: string | null }
  /** Cursor is over the mini window (CSS :hover can't fire over drag regions). */
  | { kind: "miniHover"; hovered: boolean }
  /**
   * The tray panel opened or closed. It is HIDDEN rather than destroyed
   * between uses, so the renderer never remounts and would otherwise have no
   * idea it had been reopened — which is what the open-on-a-sensible-tab
   * heuristic and the scroll-to-the-playing-row both key off.
   */
  | { kind: "trayPanel"; visible: boolean }
  | { kind: "sleep"; sleep: SleepTimer | null }
  | { kind: "recalledPreset"; id: number | null }
  /** A preset recall came to nothing: main decided (main/device/recallWatch), the repair chip shows. */
  | { kind: "presetRecallDead"; id: number }
  /** A preset that had come to nothing was recalled again, from anywhere (a window, the tray, a
   *  schedule, an agent, a second screen): its mark goes everywhere at once (deviceManager). */
  | { kind: "presetDeadCleared"; id: number }
  | { kind: "mcpStatus"; status: McpStatus }
  /** Display on other screens started, stopped or failed (main/app/display); windows only. */
  | { kind: "displayStatus"; status: DisplayStatus }
  /** The screens allowed to control, and the one being asked about (main/app/display). */
  | { kind: "displayScreens"; screens: DisplayScreens }
  | { kind: "scheduleMissed"; missed: MissedSchedule | null }
  | { kind: "mediaIndex"; statuses: MediaIndexStatus[] }
  /** The media servers each time the app lists them (main/media/serverListing); windows only. */
  | { kind: "mediaServers"; servers: MediaServerInfo[] }
  /** A menu command; `delivery` marks the copies of one click sent to a window still loading
   *  (main/app/windows), which applies it once. */
  | { kind: "menu"; command: MenuCommand; delivery?: number }
  | { kind: "updateState"; state: UpdateState }
  /** ListenBrainz began or stopped refusing listens for an email not verified; windows only. */
  | { kind: "lbEmailNeeded"; needed: boolean }
  /** Something the windows should say (a save that failed, data/savedFiles saveFailed). */
  | { kind: "notice"; text: string }
  /** Sent when a request starts (pending) and again when it settles — upsert by id. */
  | { kind: "netRequest"; entry: NetRequestEntry };

// ------------------------------------------------------ renderer -> main actions

export type StreamerCommand =
  | { type: "play" }
  | { type: "pause" }
  | { type: "stop" }
  | { type: "togglePlayback" }
  | { type: "nextTrack" }
  | { type: "previousTrack" }
  | { type: "seek"; positionSecs: number }
  | { type: "playQueueId"; queueId: number }
  | { type: "setRepeat"; mode: "all" | "off" | "one" }
  | { type: "setShuffle"; mode: "all" | "off" }
  /** skipVolume: a schedule bringing its own volume mutes the preset's override. */
  | {
      type: "recallPreset";
      presetId: number;
      skipVolume?: boolean;
      /** The caller sees the preset already playing (it is lit), so a recall that changes nothing
       *  has not come to nothing (main/device/recallWatch). */
      alreadyPlaying?: boolean;
    }
  | { type: "power"; power: "ON" | "NETWORK" | "toggle" }
  /** Put the streamer back as it was when it went to sleep (see HeldState). */
  | { type: "resumeHeld" }
  | { type: "setMute"; mute: boolean }
  | { type: "setSource"; sourceId: string }
  | { type: "setVolumeStep"; step: number }
  | { type: "setVolumePercent"; percent: number }
  | { type: "volumeStepChange"; delta: number }
  | { type: "queueDelete"; id: number }
  /** Clear the whole queue (the Queue screen's Clear button). */
  | { type: "queueClear" }
  | { type: "queueMove"; id: number; from: number; to: number }
  | { type: "presetDelete"; presetId: number }
  | { type: "presetMove"; from: number; to: number }
  /** Rename an existing preset (lets album saves carry a custom name). */
  | { type: "presetRename"; slot: number; name: string }
  /** Play an internet-radio stream by direct URL (/stream/radio — url+name both required). */
  | {
      type: "streamRadio";
      url: string;
      name: string;
      /** The station's logo as the app showed it (the directory's or a favorite's): the streamer
       *  takes none with a stream, so main keeps it by the name (device/stationLogos). */
      art?: string | null;
      /** Its id in the directory, where it came from there: main keeps it with the station, for a
       *  second screen's heart (shared/playingHeart StartedStation). */
      directoryId?: string | null;
    }
  /** Save the CURRENT playback to a preset slot (/zone/save_preset — the
   *  "save what's playing" verb; track-level for media, the natural verb for radio). */
  | { type: "zoneSavePreset"; slot: number }
  /** Snapshot the current queue into a device preset (type MediaQueue).
   *  null slot = firmware picks the next free one; null name = firmware default. */
  | { type: "queueSavePreset"; slot: number | null; name: string | null }
  // ---- /zone/audio tone controls (feature-detected via audioCaps; writes are
  // ---- ATOMIC on the firmware, so each command is exactly one logical control)
  /** Master EQ enable — boolean ON WRITE (the read returns an object). */
  | { type: "setUserEq"; enabled: boolean }
  /** One band's gain, dB (clamped to EQ_GAIN_MIN..MAX) — a slider release. */
  | { type: "setEqBandGain"; index: number; gain: number }
  /** All 7 gains in one frame — the "Flat" reset (official-app preset shape). */
  | { type: "setEqBands"; gains: number[] }
  | { type: "setTiltEq"; enabled: boolean }
  | { type: "setTiltIntensity"; intensity: number }
  | { type: "setBalance"; balance: number }
  // ---- §10 device controls (feature-detected via the /spec probes)
  /** Front-panel brightness: off | dim | bright. */
  | { type: "setBrightness"; brightness: string }
  /** Standby the unit drops into: ECO_MODE | NETWORK. */
  | { type: "setStandbyMode"; mode: string }
  /** Idle seconds before auto power-down; 0 = never. */
  | { type: "setAutoPowerDown"; seconds: number };

// -------------------------------------------------------------- boot-time snapshot

export interface Snapshot {
  connection: ConnectionState;
  devices: DiscoveredDevice[];
  discovering: boolean;
  settings: AppSettings;
  playState: ZonePlayState | null;
  position: ZonePosition | null;
  nowPlaying: ZoneNowPlaying | null;
  zoneState: ZoneState | null;
  queue: QueueList | null;
  presets: Presets | null;
  systemInfo: SystemInfo | null;
  systemPower: SystemPower | null;
  firmwareUpdate: FirmwareStatus | null;
  sources: SystemSources | null;
  /** Tone/EQ state (/zone/audio) — null when the streamer doesn't push it. */
  zoneAudio: ZoneAudio | null;
  /** Tone/EQ capability spec, probed over HTTP at connect; null = no tone controls. */
  audioSpec: ZoneAudioSpec | null;
  /** Front-panel display state (/system/display); null on headless models. */
  systemDisplay: SystemDisplay | null;
  /** Display + power capability specs, probed at connect. */
  displaySpec: SystemDisplaySpec | null;
  powerSpec: SystemPowerSpec | null;
  sleep: SleepTimer | null;
  /**
   * The preset most recently recalled THROUGH THIS APP (renderer, palette,
   * MCP, schedules) — the firmware keeps no recall state at all (verified
   * live), so this is the only "which preset did I pick" signal. Null on
   * startup and after device switches; consumers must content-check it
   * against what's actually playing before trusting it.
   */
  lastRecalledPresetId: number | null;
  recents: RecentTrack[];
  /** Local favorites (stations, albums, tracks), newest-hearted first. */
  favorites: Favorite[];
  /** Stored playlists, newest-updated first. */
  playlists: Playlist[];
  /** An activation in flight, so a window opened or reloaded mid-run shows it
   *  rather than a stale idle button (the did-finish-load rule). */
  playlistActivation: PlaylistActivation | null;
  /** What the connected streamer was doing when it last went to sleep. */
  held: HeldState | null;
  mcpStatus: McpStatus;
  /** A wake missed while the machine slept, still worth offering. */
  missedSchedule: MissedSchedule | null;
  /** Local media-index state per known server. */
  mediaIndex: MediaIndexStatus[];
  frames: FrameEntry[];
  logs: LogEntry[];
  netRequests: NetRequestEntry[];
}

// ------------------------------------------------------------------- preload API

/** Open at login, as the system has it (main/app/loginItem): offered here ("yes"), shown but
 *  working only in the installed app ("installed-only", a development run), or not offered ("no",
 *  Linux); whether it is on; and whether macOS waits for the user to allow it in System Settings. */
export interface LoginItemState {
  available: "yes" | "installed-only" | "no";
  on: boolean;
  needsApproval: boolean;
}

/** The OS media keys (main/app/mediaKeys): the setting, whether the keys are bound, and whether
 *  macOS needs the Accessibility permission for them. Bound false with no permission needed is
 *  another app holding the keys. */
export interface MediaKeysState {
  on: boolean;
  bound: boolean;
  needsPermission: boolean;
  /** The system's own Now Playing carries the keys (main/app/nowPlaying): no permission, and its
   *  own buttons as well (the Mac's Control Center, Windows' and a Linux desktop's media controls). */
  system: boolean;
}

/** Display on other screens (main/app/display): whether it is serving, the address with its token
 *  that Settings shows, and why it couldn't start. */
export interface DisplayStatus {
  running: boolean;
  url: string | null;
  error: string | null;
  /** The saved address couldn't be read (data/secrets' unreadable): it is kept, the server waits,
   *  and Settings offers New address beside the error. */
  addressUnreadable: boolean;
}

/** Where the agent tools' exports go (main/app/exportsFolder): the folder chosen, and whether it
 *  is still there. */
export interface ExportFolderStatus {
  folder: string | null;
  usable: boolean;
}

export interface TastyTunesApi {
  getSnapshot(): Promise<Snapshot>;
  /** Cover Art Archive fallback for an album the server has no art for (null when off or unknown). */
  /** An album's cover from another library or the Cover Art Archive; `failed`, the album's own
   *  address that failed, is never offered back. */
  albumArt(
    artist: string,
    album: string,
    failed?: string | null,
  ): Promise<string | NotesUnanswered | null>;
  /** The same from what the app holds, asking no service: another library's, or what the archive
   *  answered before (NotesUnanswered: it must be asked, with albumArt). */
  albumArtHeld(
    artist: string,
    album: string,
    failed?: string | null,
  ): Promise<string | NotesUnanswered | null>;
  /** A radio song's own cover, the station having announced it as artist and song: null when
   *  either switch is off, nothing matched strictly, or there is no cover (lookups/radioCover). */
  radioCover(artist: string, song: string): Promise<string | null>;
  discover(): Promise<DiscoveredDevice[]>;
  connect(host: string): Promise<void>;
  disconnect(): Promise<void>;
  /** Start the built-in demo device and connect to it ("Try without a streamer"). */
  demoStart(): Promise<void>;
  command(cmd: StreamerCommand): Promise<void>;
  openExternal(url: string): Promise<void>;
  /** Whether the OS asks before an app reaches the local network (macOS 15 and later), so the
   *  welcome screen can say where to allow it. */
  localNetworkPrivacy(): Promise<boolean>;
  /** A surface that failed to render (components/chrome/SurfaceBoundary), for the diagnostics
   *  log: which surface and the error's message. */
  reportRenderError(surface: string, message: string): Promise<void>;
  getSettings(): Promise<AppSettings>;
  setSettings(patch: Partial<AppSettings>): Promise<AppSettings>;
  /** Open at login: the system's own login item (main/app/loginItem), read fresh each time. */
  getLoginItem(): Promise<LoginItemState>;
  /** Show the log file (main/app/logFile) in Finder or Explorer. */
  revealLogFile(): Promise<void>;
  /** What someone helping with a streamer that isn't found would ask for, as text to copy
   *  (main/app/diagnosticsText). */
  diagnosticsText(): Promise<string>;
  setLoginItem(on: boolean): Promise<LoginItemState>;
  /** The media keys as they stand, bound again first if they can be now (main/app/mediaKeys). */
  getMediaKeys(): Promise<MediaKeysState>;
  /** macOS: System Settings' Accessibility pane, where the media keys' permission is given. */
  openAccessibilitySettings(): Promise<void>;
  /** Display on other screens as it stands (main/app/display). */
  getDisplayStatus(): Promise<DisplayStatus>;
  /** A new address for Display on other screens: screens on the old one need the new one;
   *  keysSetAside when the saved keys couldn't be read and were set aside to make it. */
  displayNewAddress(): Promise<{ status: DisplayStatus; keysSetAside: boolean }>;
  /** The screens that asked to control playback, and the one being asked about now. */
  getDisplayScreens(): Promise<DisplayScreens>;
  /** Allow a screen to control playback, or not now (the prompt, or Settings' list). */
  displayScreenAllow(id: string, allowed: boolean): Promise<DisplayScreens>;
  /** Forget a screen: its next tap asks again. */
  displayScreenRemove(id: string): Promise<DisplayScreens>;
  /** The folder the agent tools export into (main/app/exportsFolder). */
  getExportFolder(): Promise<ExportFolderStatus>;
  /** The folder dialog: the only way the export folder is set. */
  chooseExportFolder(): Promise<ExportFolderStatus>;
  /** Open the export folder in Finder or Explorer. */
  revealExportFolder(): Promise<void>;
  /** Fetch album art via the main process (bypasses CORS) as a data URL. */
  fetchArt(url: string): Promise<{ dataUrl: string } | null>;
  /** The picture embedded in a track's audio file, for surfaces the server's
   *  small artwork can't fill. Null when off, unresolvable, or untagged. */
  embeddedArt(query: EmbeddedArtQuery): Promise<EmbeddedArt | null>;
  /** Look up lyrics via LRCLIB (main process, disk cached). null: LRCLIB answered, no lyrics;
   *  "unreachable": it was never really asked (a timeout, no network, a server error), nothing
   *  kept, so asking again is worth it. `force` bypasses the cache read — the user-driven refresh. */
  fetchLyrics(query: LyricsQuery, force?: boolean): Promise<LyricsResult | null | "unreachable">;
  /** Check the saved ListenBrainz token (null = network failure, not a verdict). */
  lbValidate(): Promise<{ valid: boolean; userName: string | null } | null>;
  /** Whether ListenBrainz last refused a listen because the account's email isn't verified, though
   *  its token checks out (main/lookups/scrobbler); pushed as it changes. */
  lbEmailNeeded(): Promise<boolean>;
  /** The secrets store (0.13.0 round 10, main/data/secrets): what Settings may know of the tokens,
   *  whether each is saved and its last four characters, and whether this system encrypts them. */
  secretsStatus(): Promise<{
    encrypted: boolean;
    lbToken: { saved: boolean; ends: string | null };
    /** `unreadable`: one is saved that couldn't be read (kept as it is; New token replaces it). */
    mcpToken: { saved: boolean; ends: string | null; unreadable: boolean };
    fanartKey: { saved: boolean; ends: string | null };
    discogsToken: { saved: boolean; ends: string | null };
  }>;
  /** Whether the reader's own fanart.tv key and Discogs token are saved, yes or no and nothing
   *  more (0.18.0-rc.2), for the Liner Notes hints that ask for one, in a window and on a second
   *  screen (a page read, shared/pageReads); the store's status, with how each one ends, stays a
   *  window's (secretsStatus). */
  keysSaved(): Promise<{ fanartKey: boolean; discogsToken: boolean }>;
  /** Save a personal fanart.tv key once fanart.tv takes it (refused: not saved; unreachable:
   *  saved, unchecked), or forget it (null). 0.13.0 round 11. */
  setFanartKey(key: string | null): Promise<"works" | "refused" | "unreachable" | "removed">;
  /** Save a personal Discogs token once Discogs takes it (refused: not saved; unreachable: saved,
   *  unchecked), or forget it (null). 0.18.0. */
  setDiscogsToken(token: string | null): Promise<"works" | "refused" | "unreachable" | "removed">;
  /** An artist's photos at fanart.tv, for the picture chooser; empty with no key or Liner notes off. */
  artistFanart(name: string): Promise<string[]>;
  /** An artist's logo to draw above their name (fanart.tv's with a key, else Wikidata's), asked
   *  when the artist's page or the Artist tab is open; null with none, or Liner notes off. */
  artistLogo(name: string, mbid?: string | null): Promise<ArtistLogo | null>;
  /** Save the ListenBrainz token once ListenBrainz takes it (into the store, never settings):
   *  refused, not kept; unreachable, kept unchecked; or forget it (null). */
  setLbToken(
    token: string | null,
  ): Promise<{ verdict: "works" | "refused" | "unreachable" | "removed"; userName: string | null }>;
  /** The MCP token itself, for a Copy the person pressed; nothing else asks for it. */
  mcpTokenReveal(): Promise<string>;
  /** A new MCP token: agents using the old one stop working until they have this one;
   *  keysSetAside when the saved keys couldn't be read and were set aside to make it. */
  mcpTokenNew(): Promise<{ keysSetAside: boolean }>;
  /** Consent step 1: start downloading the offered update. */
  updateDownload(): Promise<void>;
  /** Consent step 2: restart into the downloaded update now. */
  updateInstall(): Promise<void>;
  /** User-initiated release check (works with automatic checks off). */
  updateCheckNow(): Promise<UpdateCheckResult>;
  /** Artist bio via MusicBrainz + Wikipedia (main process, cached; null = no match;
   *  NotesUnanswered: MusicBrainz never answered, asked again later).
   *  `force` bypasses the cache read — the user-driven refresh. */
  fetchArtistInfo(
    artist: string,
    force?: boolean,
    mbid?: string | null,
  ): Promise<ArtistInfo | NotesUnanswered | null>;
  /** Pictures for artists by name, never fetched: the server's own picture when it is not an
   *  album's cover, else a known photo (with the artist lookups on), else a cover from the
   *  artist's own albums in the indexed libraries, else null. */
  artistPictures(names: string[]): Promise<Record<string, string | null>>;
  /** An artist's albums and tracks in the indexed libraries (the Artists lens's counts), or
   *  null when no index knows them. */
  artistFacts(name: string): Promise<{ albums: number; tracks: number } | null>;
  /** The pictures chosen for artists, by name lowercased (0.13.0): an artist with none, or with
   *  a Wikipedia image waiting for the artist lookups, is not in it. */
  artistChoices(): Promise<Record<string, ChosenPicture>>;
  /** Choose an artist's picture, or clear the choice (null): the default picture comes back. */
  setArtistChoice(name: string, choice: ArtistChoice | null): Promise<boolean>;
  /** The last choice made or cleared for an artist this session taken back, for the one before it. */
  takeArtistChoiceBack(name: string): Promise<boolean>;
  /** The images in an artist's Wikipedia article that may be chosen, each with its full size and
   *  file page where Wikipedia says (with the artist lookups on; cached; empty when the article
   *  has none or the artist has no article). */
  artistImages(name: string): Promise<PictureOffer[]>;
  /** The photos in the artist's Wikimedia Commons category that the article doesn't show, each
   *  with its size (0.14.0; with the artist lookups on; cached; empty when there is no category). */
  artistCommons(name: string): Promise<PictureOffer[]>;
  /** A picture file to choose: the system's open dialog, the file copied (and made no larger than
   *  it needs to be) into the app's data; null when cancelled or not a picture. */
  pickArtistPictureFile(): Promise<{ file: string; url: string } | "unreadable" | null>;
  /** Album details via MusicBrainz + Wikipedia (main process, cached; null = no match).
   *  `force` bypasses the cache read — the user-driven refresh. */
  /** An album's notes: a matched copy's (the ref names which copy) or a missing album's (the ref
   *  its group) by its release group, else by the names. Null is nothing on record;
   *  NotesUnanswered a search MusicBrainz never answered. */
  fetchAlbumInfo(
    artist: string,
    album: string,
    force?: boolean,
    ref?: AlbumNotesRef,
  ): Promise<AlbumInfo | NotesUnanswered | null>;
  /** Recording-level credits for the playing track via MusicBrainz (main
   *  process, cached; null = no match, NotesUnanswered = MusicBrainz never answered). `force`
   *  bypasses the cache read. */
  fetchTrackInfo(
    query: TrackInfoQuery,
    force?: boolean,
  ): Promise<TrackInfo | NotesUnanswered | null>;
  /** An album copy's release as the chooser opens on it, asking nothing (0.18.0, Liner Notes);
   *  null when no ready index holds the copy, or Liner notes is off. */
  albumRelease(ref: AlbumReleaseRef): Promise<AlbumReleaseState | null>;
  /** The releases the copy could be, as MusicBrainz lists them, kept thirty days (`fresh` asks for
   *  them again); null when it didn't answer with none kept, no ready index holds the copy, or
   *  Liner notes is off. */
  albumReleaseChoices(ref: AlbumReleaseRef, fresh?: boolean): Promise<ReleaseListing | null>;
  /** The record in hand for the Liner Notes screen: the copy's release (matched now when it has
   *  none) and its scans; null when no ready index holds the copy, or Liner notes is off. */
  albumRecord(ref: AlbumReleaseRef): Promise<AlbumRecord | null>;
  /** The copy's pressing as Discogs lists it (0.18.0): null with no Discogs token saved, a match
   *  that doesn't name the pressing, none at Discogs that is surely it, no answer, or Liner notes
   *  off. */
  discogsPressing(ref: AlbumReleaseRef): Promise<DiscogsPressing | null>;
  /** Who played on which track (0.18.0): the copy's matched release's credits as a grid, read
   *  from its kept answer; null with no match, no kept answer, no recording credited, or Liner
   *  notes off. */
  albumCredits(ref: AlbumReleaseRef): Promise<AlbumCreditGrid | null>;
  /** Where it was made (0.18.0): the places the copy's matched release and its recordings were
   *  made at, read from its kept answer; null with none known or Liner notes off. */
  albumPlaces(ref: AlbumReleaseRef): Promise<AlbumPlaces | null>;
  /** The singles from the copy's album (0.18.0): the artist's singles that are its tracks, near its
   *  year; null when MusicBrainz doesn't know the artist or Liner notes is off, NotesUnanswered when
   *  it didn't answer. */
  albumSingles(ref: AlbumReleaseRef): Promise<AlbumSingle[] | NotesUnanswered | null>;
  /** Every version of the copy's album (0.18.0): its matched release's group's releases, the
   *  library's copies of each; null with no match, no answer, or Liner notes off. */
  albumVersions(ref: AlbumReleaseRef): Promise<AlbumVersions | null>;
  /** Who an artist names as an influence and who names them (0.18.0), the library's marked; null
   *  when Wikidata doesn't know them, or Liner notes is off. */
  artistInfluences(name: string, mbid?: string | null): Promise<ArtistInfluences | null>;
  /** The library's albums closest in measured sound to the copy's (0.18.0), from the analysis
   *  store alone; null when the copy has too few tracks measured. */
  soundsLike(ref: AlbumReleaseRef): Promise<SoundsLike | null>;
  /** The library's albums' genres as MusicBrainz has them, by each copy's key, from what is kept,
   *  asking nothing: the ones known, none with Liner notes off. */
  libraryGenres(): Promise<LibraryGenres>;
  /** An artist's albums in order, as MusicBrainz lists their discography, each with the library's
   *  copy when it has one (0.18.0, Liner Notes step 4); null when MusicBrainz doesn't know them or
   *  Liner notes is off, NotesUnanswered when it didn't answer. */
  artistAlbums(name: string, mbid?: string | null): Promise<ArtistAlbum[] | NotesUnanswered | null>;
  /** An album the library doesn't have, by its MusicBrainz release group (Liner Notes);
   *  NotesUnanswered when MusicBrainz didn't answer. */
  albumOfGroup(group: string): Promise<AlbumOfGroup | NotesUnanswered | null>;
  /** Where an album, an artist or a track is on the four streaming services (shared/streaming): its
   *  page where MusicBrainz links one, else the service's search. Always the four. */
  streamingPlaces(subject: StreamingSubject): Promise<StreamingPlace[]>;
  /** The albums and EPs just out and on their way (0.19.0, the Library's New releases) by the
   *  artists played most, by the ones the library has albums by, or by the most popular ones;
   *  null leaves it to main, which picks the ones that suit. The ones out reach back `span`, 30
   *  days unsaid. Null with New releases off, NotesUnanswered when ListenBrainz didn't answer. */
  newReleases(
    by: ReleasesBy | null,
    span?: ReleasesSpan | null,
  ): Promise<NewReleases | NotesUnanswered | null>;
  /** The popular artists' alone, which say nothing of who is asking: what a second screen the owner
   *  hasn't allowed is shown. */
  popularReleases(span?: ReleasesSpan | null): Promise<NewReleases | NotesUnanswered | null>;
  /** What kind each of an artist's albums in the library is, by its copy's key, from what is already
   *  known (their matched releases, the artist's kept listing), asking nothing; empty with Liner
   *  notes off, and without the ones nothing is known of. */
  albumKinds(artist: string, copies: string[]): Promise<Record<string, AlbumKind>>;
  /** The other artists in the library this one has worked with, from the credits of the library's
   *  matched albums (asking nothing); null with Liner notes off. */
  artistWorkedWith(name: string): Promise<WorkedWith[] | null>;
  /** The library's albums by others that have songs of theirs, oldest first; empty for an artist on
   *  none. */
  artistAppearsOn(name: string): Promise<AppearsOnAlbum[]>;
  /** Who the artist's listeners also play (ListenBrainz, by their MusicBrainz id), the library's
   *  first, the shown ones with a picture; null with Liner notes off or no id or no answer. */
  similarArtists(name: string, mbid?: string | null): Promise<ArtistTie[] | null>;
  /** The artist's most-played songs as ListenBrainz counts everyone's plays (by their MusicBrainz
   *  id, with the listener's own token), each with the library's copy; null with Liner notes off, no
   *  token saved, no id or no answer. */
  artistTopSongs(name: string, mbid?: string | null): Promise<TopSong[] | null>;
  /** The artist's own new releases: what is out in the last 30 days and what is coming, the soonest
   *  first; null with New releases or Liner notes off, or none answered. */
  artistReleases(name: string, mbid?: string | null): Promise<NewRelease[] | null>;
  /** The other bands a band's members are or were in, or a person's own (MusicBrainz, a request a
   *  member), the library's first, with their pictures; incomplete where a member went unanswered.
   *  Null with Liner notes off, or none on record. */
  memberBands(name: string, mbid?: string | null): Promise<MemberBands | NotesUnanswered | null>;
  /** Who covered the song a recording performs (by the recording's MusicBrainz id), the library's
   *  first, the shown ones with a picture; null when it couldn't be asked, or Liner notes is off. */
  songCovers(recording: string): Promise<ArtistTie[] | null>;
  /** Who a shared credit's artist is on the playing album (Liner Notes' Artist tab): the artist and
   *  the others it names, or null for a credit of one artist, one not settled, or Liner notes off. */
  creditArtist(credit: string, album: string | null): Promise<CreditArtist | null>;
  /** Whether the library's artist of a name is the artist of a MusicBrainz id, by the library's
   *  albums matched to theirs: "theirs", "another" (a namesake), or null with nothing to go on, no
   *  albums of theirs listed, or Liner notes off. */
  libraryArtistIs(name: string, mbid: string): Promise<"theirs" | "another" | null>;
  /** For each person (a track's credits: the name as credited and their MusicBrainz id, which
   *  finds them rather than a namesake), the library's albums they are on or made, by the name as
   *  asked; names on nothing are left out; null with Liner notes off. */
  albumsOfPeople(
    people: Array<{ name: string; id: string | null }>,
  ): Promise<Record<string, PersonAlbum[]> | null>;
  /** A recording's lineage (remixes, samples, mash-ups), by its MusicBrainz id, asked when someone
   *  looks and kept; null when it couldn't be asked, or Liner notes is off. */
  trackLineage(recording: string): Promise<LineageLine[] | null>;
  /** A Wikimedia picture's author and license, asked when the Gallery shows it and kept; null for a
   *  picture from elsewhere, one with no credit, or with Liner notes off. */
  pictureCredit(url: string): Promise<PictureCredit | null>;
  /** An artist's backdrop at fanart.tv (0.18.0, step 6), the most liked, with who holds its
   *  copyright when fanart.tv knows; null with no fanart.tv key saved, none there, or Liner notes
   *  off. */
  artistBackdrop(
    name: string,
    mbid?: string | null,
  ): Promise<{ url: string; credit: string | null } | null>;
  /** A copy's disc art at fanart.tv (0.18.0, step 6): its matched release group's, disc 1's most
   *  liked; null with no key saved, no match, none there, or Liner notes off. */
  albumDiscArt(ref: AlbumReleaseRef): Promise<string | null>;
  /** A person's pick of the copy's release (a release, none, or matching again), kept as a
   *  choice that stands; the state after it, or why it couldn't be kept. */
  chooseAlbumRelease(
    ref: AlbumReleaseRef,
    pick: AlbumReleasePick,
  ): Promise<{ ok: true; state: AlbumReleaseState } | { ok: false; why: string }>;
  /** A disc's track list via MusicBrainz, by the release its cover came from (main process,
   *  cached; null = no match, or the disc's count fits none of the release's media). `count`
   *  and `secs` are the disc's own track count and length when the streamer has said. */
  fetchDiscTracks(
    releaseId: string,
    count: number | null,
    secs: number | null,
  ): Promise<DiscTracks | null>;
  /** EXPERIMENT (0.7 exploration): the playing track's raw audio bytes from
   *  its local media server, for renderer-side decode. Null on any miss. The bytes arrive as
   *  a Uint8Array (main sends a Buffer): the contract said ArrayBuffer until the typed
   *  handle held main's answer to it (0.11.0 sweep). */
  /** A track's bytes for the analysis decode; `tooLarge` when the file is past the size the
   *  decode can hold, `tooLong` when its samples would be (main/ipc/audio), each refused before
   *  it is downloaded. */
  expTrackAudio(
    serverUdn: string,
    objectId: string,
    opts?: { pace?: boolean },
  ): Promise<
    | Uint8Array
    | { tooLarge: { bytes: number; maxBytes: number } }
    | { tooLong: { secs: number; maxSecs: number } }
    | null
  >;
  /** A track's file opened to be read in pieces for the analysis (0.14.0, no size limit): its
   *  stream's id and declared length; "unanswered" when the server never answered; null when it
   *  wouldn't give it. */
  audioStreamOpen(
    serverUdn: string,
    objectId: string,
  ): Promise<{ id: number; bytes: number | null } | { error: "unanswered" } | null>;
  /** The stream's next piece: bytes, null at the end, or why there are none ("stalled": no byte
   *  arrived for twenty seconds; main/media/audioStream). */
  audioStreamRead(
    id: number,
  ): Promise<Uint8Array | null | { error: "stalled" | "failed" | "closed" }>;
  /** Stop reading a stream: its download ends. */
  audioStreamClose(id: number): Promise<void>;
  /** EXPERIMENT: a stored analysis by content key (null = none yet). */
  audioAnalysisGet(key: string): Promise<AudioAnalysis | null>;
  /** EXPERIMENT: persist a finished analysis under its content key. */
  audioAnalysisPut(key: string, analysis: AudioAnalysis): Promise<void>;
  /** The albums the window has queued or is measuring now, said whenever that changes, so an
   *  agent's export can tell a slow analysis from a finished one (main/app/analysisRuns). */
  analyzingAlbums(albums: Array<{ serverUdn: string; albumId: string }>): Promise<void>;
  /** EXPERIMENT: the whole album-DR map (albumDrKey -> AlbumDr). */
  albumDrMap(): Promise<Record<string, AlbumDr>>;
  /** EXPERIMENT: record an album's DR (written only when complete). */
  albumDrPut(key: string, entry: AlbumDr): Promise<void>;
  /** EXPERIMENT: the KNOWN DR per content key (cache-only, never a fetch) —
   *  the album modal's rows in one round trip. */
  audioDrMany(keys: string[]): Promise<Record<string, number>>;
  /** Cache-only DR and loudness for many content keys (the rows' cells and tooltips): an entry for
   *  every track measured, its figures null where it has none. */
  audioStatsMany(keys: string[]): Promise<Record<string, KnownStats>>;
  /** Each measured track's loudness strip (base64, a byte a frame), cache-only: the Album tab's
   *  shape of every track, on a second screen too (PAGE_READS). */
  audioLoudMany(keys: string[]): Promise<Record<string, string>>;
  /** Art URLs from the library index for content keys (playKey) — the History
   *  Timeline's rows, which the record itself stores no art for. */
  libraryArtByKeys(keys: string[]): Promise<Record<string, string | null>>;
  /** Open/close the mini player window. */
  toggleMini(): Promise<void>;
  /** Show and focus the main window. */
  /**
   * Bring the main window up, optionally ON A GIVEN SCREEN — the tray panel
   * needs "open the app where the thing I can't do from here lives" (its
   * disconnected face sends people to Device to connect). Same door the tray
   * MENU's items use; without the argument it's the plain "just show it".
   */
  showMain(screen?: string): Promise<void>;
  /** The main window on Now Playing with its full lyrics open (the current lyric line's click). */
  showLyrics(): Promise<void>;
  /** Arm or clear the sleep timer (lives in the main process). */
  setSleep(sleep: SleepTimer | null): Promise<void>;
  /** Act on a wake missed during sleep — runs it exactly as the tick would. */
  scheduleRunMissed(): Promise<void>;
  /** Another streamer's presets by its udn, for a schedule that names it; null when it can't be
   *  reached. */
  streamerPresets(udn: string): Promise<PresetItem[] | null>;
  /** Let it go: clears the offer without running anything. */
  scheduleDismissMissed(): Promise<void>;
  /** The local recently-played log, newest first. */
  getRecents(): Promise<RecentTrack[]>;
  /** The device log's hero-size copy of a transient cover (AirPlay, casts), by playKey; null when never captured. */
  recentCover(key: string): Promise<string | null>;
  /** Wipe the recently-played log. */
  clearRecents(): Promise<void>;
  /** Undo a clear: merges the snapshot back under anything logged since. */
  recentsRestore(list: RecentTrack[]): Promise<void>;
  /** Add a favorite (replaces any same-key entry); resolves to the new list. */
  favoriteAdd(fav: Favorite): Promise<Favorite[]>;
  /** Remove a favorite by its favoriteKey; resolves to the new list. */
  favoriteRemove(key: string): Promise<Favorite[]>;
  /** A media favorite found, by its id or by its content, and acted on (main/media/favoriteAct);
   *  its heart holds the id it was found under. A large album rejects as mediaQueueAdd does. */
  favoriteAct(fav: FavoriteMedia, act: FavoriteAct, confirmLarge?: boolean): Promise<FavoriteActed>;
  /** Stored playlists. Writes return the whole list, like the favorites verbs —
   *  except create, which returns the CREATED playlist: its stored name may
   *  have been uniquified, so reporting the outcome (toast text, an MCP reply
   *  with the id) must read the result, not echo the request. */
  playlistCreate(name: string, items: PlaylistItem[]): Promise<Playlist>;
  playlistRename(id: string, name: string): Promise<Playlist[]>;
  playlistDelete(id: string): Promise<Playlist[]>;
  /** Undo a delete: puts the playlist back verbatim — same id, name, timestamps
   *  and place in the collection. NOT a create (see restorePlaylist). */
  playlistRestore(playlist: Playlist): Promise<Playlist[]>;
  /** Undo a queue removal: re-resolve the track by content, re-add it, and move
   *  it back to `position`. Best-effort — see QueueRestoreResult. */
  queueRestore(ref: ContentRef, position: number): Promise<QueueRestoreResult>;
  /** Replace a playlist's items wholesale — reorder and remove both land here. */
  playlistSetItems(id: string, items: PlaylistItem[]): Promise<Playlist[]>;
  /** Append to a playlist (duplicates allowed — an ordered list, not a set). */
  playlistAppend(id: string, items: PlaylistItem[]): Promise<Playlist[]>;
  /** Replace the streamer's queue with a playlist. Resolves when the run ends. */
  playlistActivate(id: string): Promise<PlaylistActivation>;
  /** Stop an in-flight activation; the queue keeps whatever landed. */
  playlistActivateCancel(): Promise<void>;
  /** UPnP media servers known to the streamer (its own USB storage included). */
  mediaServers(): Promise<MediaServerInfo[]>;
  /** Browse a ContentDirectory container (objectId null = root). `titlePath` is
   *  the breadcrumb titles from root — used to re-resolve stale ids after the
   *  streamer's USB ids rot across a standby cycle. */
  mediaBrowse(
    serverUdn: string,
    objectId: string | null,
    titlePath: string[],
  ): Promise<MediaNode[]>;
  /** Whole-library search on a searchable server (title/artist/album contains). */
  mediaSearch(serverUdn: string, query: string): Promise<{ items: MediaNode[]; total: number }>;
  /** Cross-server search: every READY index at once, grouped by server.
   *  Index-only by design — live fallback stays per-server (no SOAP fan-out). */
  mediaSearchAll(query: string): Promise<MediaSearchAllGroup[]>;
  /** Every ready index's full pools — feeds the Artists/Albums lenses. */
  mediaIndexPools(): Promise<MediaIndexPools[]>;
  /** Queue a browsed item on the streamer (DIDL stays in the main process). A
   *  container over LARGE_QUEUE_TRACKS rejects with LARGE_QUEUE_TOKEN unless
   *  `confirmLarge`; the renderer's tt wrapper asks and calls again. */
  mediaQueueAdd(
    serverUdn: string,
    objectId: string,
    action: MediaItemAction,
    confirmLarge?: boolean,
  ): Promise<void>;
  /** The queue replaced with an album, playing from its first track or the one named
   *  (main/media/albumPlay): the one way a window plays an album. `titlePath` is the titles that
   *  lead to it from the server's root, for one no index holds. A large album rejects as
   *  mediaQueueAdd does. */
  mediaAlbumPlay(
    serverUdn: string,
    objectId: string,
    opts?: { from?: AlbumStart; titlePath?: string[] },
    confirmLarge?: boolean,
  ): Promise<AlbumPlayed>;
  /** Save a browsed item to a preset slot (1-99). */
  mediaPresetSave(serverUdn: string, objectId: string, slot: number): Promise<void>;
  /** What a preset slot last played on the connected streamer, by the listening record: the
   *  repair's way to a preset with no picture (listeningRecord.presetLastAlbum). */
  presetLastAlbum(
    slot: number,
  ): Promise<{ album: string; artist: string | null; artUrl: string | null } | null>;
  /** Find a track by CONTENT on any server (index first, live fallback) —
   *  the renderer-facing face of main's resolveContent. Null when nothing
   *  matches or the device is disconnected. */
  contentResolve(
    ref: ContentRef,
  ): Promise<{ serverUdn: string; serverName: string; objectId: string } | null>;
  /** Everything the library knows about a thing a list holds only a ref to
   *  (queue row, favorite, playlist item…): the index by id, then by content,
   *  then a live BrowseMetadata when the server and id are known. Null when
   *  nothing is found — the caller shows what it has. */
  mediaNodeInfo(query: MediaInfoQuery, purpose: LookupPurpose): Promise<MediaInfoTarget | null>;
  /** Station search against radio-browser.info (main process; name contains, by popularity). */
  /** Force a media-index (re)build for one server (also the only way to
   *  build one for a Browse-only server). */
  mediaIndexRebuild(serverUdn: string): Promise<void>;
  /** Remove the index of a server that is gone (main/media/mediaIndex removeIndex). */
  mediaIndexRemove(serverUdn: string): Promise<void>;
  /** A server's own Recently added list (0.13.0 round 9): a container chosen in the Library,
   *  "off", or null for the one found by its name; read again at once, with no walk. */
  setRecentlyAddedList(
    serverUdn: string,
    choice: { id: string; title: string; titlePath: string[] } | "off" | null,
  ): Promise<void>;
  /** The folders Settings › Libraries offers as a server's Recently added list, the one found by
   *  its name marked (main/media/recentList listRecentCandidates). */
  recentListCandidates(
    serverUdn: string,
  ): Promise<Array<{ id: string; title: string; titlePath: string[]; named: boolean }>>;
  /** The renderer tells main whether display mode is on (2026-09-14): the MCP bridge reports it
   *  in get_status and list_scenes, and set_display_mode asks the window through a menu command. */
  reportDisplayMode(on: boolean): void;
  radioSearch(query: string): Promise<RadioStation[]>;
  /** The directory's most-listened stations — the Radio screen's default rail. */
  radioTop(): Promise<RadioStation[]>;
  /** Stations for a curated category: any-of the given tags, popularity-ranked. */
  radioByTags(tags: string[]): Promise<RadioStation[]>;
  /** The listening record's truth row: events, bytes, since, health. */
  listeningStats(): Promise<ListeningRecordStats>;
  /** Delete the listening record's files (the UI confirms; no undo). */
  listeningClear(): Promise<ListeningRecordStats>;
  /** Save the whole record to one chosen file (the years concatenated — the
   *  per-line envelope makes that safe). Resolves to the written file's name
   *  and event count, or null if the save dialog was cancelled. */
  listeningExport(): Promise<{ file: string; events: number } | null>;
  /** A backup of the person's own things, saved where they say (main/data/backup); its file's name,
   *  or null when they cancelled. */
  backupSave(): Promise<string | null>;
  /** A backup file chosen and read: what it holds, or why it can't be restored; null when they
   *  cancelled. */
  backupOpen(): Promise<BackupOpened | null>;
  /** The backup last opened, restored. */
  backupRestore(): Promise<void>;
  /** The stats card's PNG to a file of the user's choosing (a save dialog; the harness's
   *  TASTYTUNES_TEST_SAVE_DIR writes without one); null when they cancel. */
  statsCardSave(png: Uint8Array, name: string): Promise<{ file: string } | null>;
  /** The record aggregated for the reading surfaces: per-track plays and last
   *  played, the most recent plays, when the record began. */
  playStats(): Promise<PlayStats>;
  /** The record's years (one file each), ascending — the Timeline loads a year at a time. */
  listeningYears(): Promise<number[]>;
  /** The streamers the record holds, by udn, with how many lines each played; null is the
   *  lines written before 0.8.0 named one. One walk over the files, no events crossing. */
  listeningStreamers(): Promise<Array<{ streamer: string | null; count: number }>>;
  /** One year's lines, in file order, with the unreadable-line count. */
  listeningYear(year: number): Promise<{ events: ListeningEvent[]; unreadable: number }>;
  /** Combined size of the on-disk lookup caches (lyrics, artist context). */
  /** The undo stack's top label (or null when empty) — the Edit menu's
   *  Undo item names its target from this, the Music.app pattern. */
  undoLabelSet(label: string | null): Promise<void>;
  /** The diagnostics drawer opened (true) or closed (false) in this window: the SMOIP frames
   *  are pushed only to windows whose drawer is open (0.11.0 sweep; every frame used to reach
   *  every window, the position tick once a second among them). Answers the ring so far. */
  diagnosticsWatch(on: boolean): Promise<FrameEntry[]>;
  lookupCacheStats(): Promise<{ entries: number; bytes: number }>;
  /** Wipe the lookup caches (memory + disk); resolves to the fresh stats. */
  clearLookupCaches(): Promise<{ entries: number; bytes: number }>;
  /** The album-art thumbnail cache (main/lookups/artThumbs): its size, and Clear. */
  artThumbsStats(): Promise<{ entries: number; bytes: number }>;
  clearArtThumbs(): Promise<{ entries: number; bytes: number }>;
  onPush(cb: (msg: PushMessage) => void): () => void;
}

export const IPC = {
  getSnapshot: "tt:getSnapshot",
  albumArt: "tt:albumArt",
  albumArtHeld: "tt:albumArtHeld",
  radioCover: "tt:radioCover",
  discover: "tt:discover",
  connect: "tt:connect",
  disconnect: "tt:disconnect",
  demoStart: "tt:demoStart",
  command: "tt:command",
  openExternal: "tt:openExternal",
  localNetworkPrivacy: "tt:localNetworkPrivacy",
  reportRenderError: "tt:reportRenderError",
  getSettings: "tt:getSettings",
  setSettings: "tt:setSettings",
  getLoginItem: "tt:getLoginItem",
  revealLogFile: "tt:revealLogFile",
  diagnosticsText: "tt:diagnosticsText",
  setLoginItem: "tt:setLoginItem",
  getMediaKeys: "tt:getMediaKeys",
  openAccessibilitySettings: "tt:openAccessibilitySettings",
  getDisplayStatus: "tt:getDisplayStatus",
  displayNewAddress: "tt:displayNewAddress",
  getDisplayScreens: "tt:getDisplayScreens",
  displayScreenAllow: "tt:displayScreenAllow",
  displayScreenRemove: "tt:displayScreenRemove",
  getExportFolder: "tt:getExportFolder",
  chooseExportFolder: "tt:chooseExportFolder",
  revealExportFolder: "tt:revealExportFolder",
  fetchArt: "tt:fetchArt",
  embeddedArt: "tt:embeddedArt",
  fetchLyrics: "tt:fetchLyrics",
  lbValidate: "tt:lbValidate",
  lbEmailNeeded: "tt:lbEmailNeeded",
  secretsStatus: "tt:secretsStatus",
  keysSaved: "tt:keysSaved",
  setLbToken: "tt:setLbToken",
  mcpTokenReveal: "tt:mcpTokenReveal",
  mcpTokenNew: "tt:mcpTokenNew",
  setFanartKey: "tt:setFanartKey",
  setDiscogsToken: "tt:setDiscogsToken",
  artistFanart: "tt:artistFanart",
  artistLogo: "tt:artistLogo",
  updateDownload: "tt:updateDownload",
  updateInstall: "tt:updateInstall",
  updateCheckNow: "tt:updateCheckNow",
  fetchArtistInfo: "tt:fetchArtistInfo",
  artistPictures: "tt:artistPictures",
  artistFacts: "tt:artistFacts",
  artistChoices: "tt:artistChoices",
  setArtistChoice: "tt:setArtistChoice",
  takeArtistChoiceBack: "tt:takeArtistChoiceBack",
  artistImages: "tt:artistImages",
  artistCommons: "tt:artistCommons",
  pickArtistPictureFile: "tt:pickArtistPictureFile",
  fetchAlbumInfo: "tt:fetchAlbumInfo",
  fetchTrackInfo: "tt:fetchTrackInfo",
  albumRelease: "tt:albumRelease",
  albumReleaseChoices: "tt:albumReleaseChoices",
  chooseAlbumRelease: "tt:chooseAlbumRelease",
  albumRecord: "tt:albumRecord",
  discogsPressing: "tt:discogsPressing",
  albumCredits: "tt:albumCredits",
  albumPlaces: "tt:albumPlaces",
  albumSingles: "tt:albumSingles",
  albumVersions: "tt:albumVersions",
  artistInfluences: "tt:artistInfluences",
  soundsLike: "tt:soundsLike",
  libraryGenres: "tt:libraryGenres",
  albumOfGroup: "tt:albumOfGroup",
  streamingPlaces: "tt:streamingPlaces",
  artistAlbums: "tt:artistAlbums",
  newReleases: "tt:newReleases",
  popularReleases: "tt:popularReleases",
  albumKinds: "tt:albumKinds",
  artistWorkedWith: "tt:artistWorkedWith",
  artistAppearsOn: "tt:artistAppearsOn",
  similarArtists: "tt:similarArtists",
  artistTopSongs: "tt:artistTopSongs",
  artistReleases: "tt:artistReleases",
  memberBands: "tt:memberBands",
  songCovers: "tt:songCovers",
  creditArtist: "tt:creditArtist",
  libraryArtistIs: "tt:libraryArtistIs",
  albumsOfPeople: "tt:albumsOfPeople",
  trackLineage: "tt:trackLineage",
  pictureCredit: "tt:pictureCredit",
  artistBackdrop: "tt:artistBackdrop",
  albumDiscArt: "tt:albumDiscArt",
  fetchDiscTracks: "tt:fetchDiscTracks",
  expTrackAudio: "tt:expTrackAudio",
  audioStreamOpen: "tt:audioStreamOpen",
  audioStreamRead: "tt:audioStreamRead",
  audioStreamClose: "tt:audioStreamClose",
  audioAnalysisGet: "tt:audioAnalysisGet",
  audioAnalysisPut: "tt:audioAnalysisPut",
  analyzingAlbums: "tt:analyzingAlbums",
  albumDrMap: "tt:albumDrMap",
  albumDrPut: "tt:albumDrPut",
  audioDrMany: "tt:audioDrMany",
  audioStatsMany: "tt:audioStatsMany",
  audioLoudMany: "tt:audioLoudMany",
  libraryArtByKeys: "tt:libraryArtByKeys",
  toggleMini: "tt:toggleMini",
  showMain: "tt:showMain",
  showLyrics: "tt:showLyrics",
  setSleep: "tt:setSleep",
  scheduleRunMissed: "tt:scheduleRunMissed",
  streamerPresets: "tt:streamerPresets",
  scheduleDismissMissed: "tt:scheduleDismissMissed",
  getRecents: "tt:getRecents",
  recentCover: "tt:recentCover",
  clearRecents: "tt:clearRecents",
  recentsRestore: "tt:recentsRestore",
  favoriteAdd: "tt:favoriteAdd",
  favoriteRemove: "tt:favoriteRemove",
  favoriteAct: "tt:favoriteAct",
  playlistCreate: "tt:playlistCreate",
  playlistRename: "tt:playlistRename",
  playlistDelete: "tt:playlistDelete",
  playlistRestore: "tt:playlistRestore",
  queueRestore: "tt:queueRestore",
  playlistSetItems: "tt:playlistSetItems",
  playlistAppend: "tt:playlistAppend",
  playlistActivate: "tt:playlistActivate",
  playlistActivateCancel: "tt:playlistActivateCancel",
  listeningStats: "tt:listeningStats",
  listeningClear: "tt:listeningClear",
  listeningExport: "tt:listeningExport",
  backupSave: "tt:backupSave",
  backupOpen: "tt:backupOpen",
  backupRestore: "tt:backupRestore",
  statsCardSave: "tt:statsCardSave",
  playStats: "tt:playStats",
  listeningYears: "tt:listeningYears",
  listeningStreamers: "tt:listeningStreamers",
  listeningYear: "tt:listeningYear",
  undoLabelSet: "tt:undoLabelSet",
  diagnosticsWatch: "tt:diagnosticsWatch",
  lookupCacheStats: "tt:lookupCacheStats",
  clearLookupCaches: "tt:clearLookupCaches",
  artThumbsStats: "tt:artThumbsStats",
  clearArtThumbs: "tt:clearArtThumbs",
  mediaServers: "tt:mediaServers",
  mediaBrowse: "tt:mediaBrowse",
  mediaSearch: "tt:mediaSearch",
  mediaSearchAll: "tt:mediaSearchAll",
  mediaIndexPools: "tt:mediaIndexPools",
  mediaQueueAdd: "tt:mediaQueueAdd",
  mediaAlbumPlay: "tt:mediaAlbumPlay",
  mediaPresetSave: "tt:mediaPresetSave",
  presetLastAlbum: "tt:presetLastAlbum",
  contentResolve: "tt:contentResolve",
  mediaNodeInfo: "tt:mediaNodeInfo",
  mediaIndexRebuild: "tt:mediaIndexRebuild",
  mediaIndexRemove: "tt:mediaIndexRemove",
  setRecentlyAddedList: "tt:setRecentlyAddedList",
  recentListCandidates: "tt:recentListCandidates",
  displayModeReport: "tt:displayModeReport",
  radioSearch: "tt:radioSearch",
  radioTop: "tt:radioTop",
  radioByTags: "tt:radioByTags",
  push: "tt:push",
} as const;

/**
 * THE CHANNEL TABLE IS THE CONTRACT'S INDEX (0.11.0 sweep): every invoked method of
 * TastyTunesApi has the channel `tt:<method>`, so main's handlers (app/guard handle) and
 * the preload (generated from this table) take their types from TastyTunesApi by name.
 * The two exceptions are the push stream (main → renderer) and the one-way display-mode
 * report (renderer → main, no answer).
 */
export type InvokeMethod = Exclude<keyof TastyTunesApi, "onPush" | "reportDisplayMode">;
/** The method a channel answers for: "tt:getSnapshot" → "getSnapshot". */
export type MethodOf<C extends string> = C extends `tt:${infer M}` ? M : never;
/** The channels the renderer invokes (everything but the push stream and the report). */
export const INVOKE_METHODS = (Object.keys(IPC) as Array<keyof typeof IPC>).filter(
  (k): k is InvokeMethod => k !== "push" && k !== "displayModeReport",
);
// the table and the API name the same methods: a method without a channel, or a channel
// without a method, fails to compile here
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const tableMatchesApi: Same<
  InvokeMethod,
  Exclude<keyof typeof IPC, "push" | "displayModeReport">
> = true;
void tableMatchesApi;
// …and every channel is its method's name under tt:, which is what MethodOf reads
const channelsAreNames: { readonly [K in keyof typeof IPC]: `tt:${K}` } = IPC;
void channelsAreNames;
