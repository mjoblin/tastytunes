import { nameKey } from "@shared/keys";
import { mbIdIn } from "./mbid";
import { isVersionNote } from "./versionNotes";
// SMOIP ("StreamMagic over IP") wire types, ported from PunyTunes' ts-rs-generated
// definitions (punytunes/src/types/generated/streammagic_payloads/). u64 fields that
// ts-rs mapped to bigint are plain numbers here — everything arrives via JSON.parse.

/** Every frame the streamer sends over ws://<host>:80/smoip. */
export interface SmoipFrame {
  path: string;
  type?: string;
  result?: number;
  message?: string;
  params?: {
    zone?: string;
    data?: unknown;
    [key: string]: unknown;
  };
}

// ---------------------------------------------------------------- /zone/play_state

export type ZonePlayStateState =
  "buffering" | "connecting" | "no_signal" | "not_ready" | "pause" | "play" | "ready" | "stop";

export interface ZonePlayStateMetadata {
  class: string | null;
  source: string | null;
  name: string | null;
  playback_source: string | null;
  track_number: number | null;
  duration: number | null;
  album: string | null;
  artist: string | null;
  title: string | null;
  art_url: string | null;
  sample_format: string | null;
  mqa: string | null;
  codec: string | null;
  lossless: boolean | null;
  sample_rate: number | null;
  bit_depth: number | null;
  encoding: string | null;
  station: string | null;
  bitrate: number | null;
  radio_id: number | null;
}

/**
 * Radio-ness of play-state metadata — THE copy, shared by recents recording
 * (deviceManager), the scrobbler's filter, and recents live-matching
 * (recentMatchesPlayState). These used to be three hand-mirrored expressions
 * held in sync by comments alone; a drift breaks recents or scrobbling
 * silently.
 */
export const isRadioMetadata = (
  md: Pick<ZonePlayStateMetadata, "class" | "station"> | null | undefined,
): boolean => md != null && (/radio/i.test(md.class ?? "") || md.station != null);

/**
 * The station name the device is playing right now, lowercased — or null when
 * radio isn't what's audible. NAME-matched because play_state carries no
 * stream URL; the same identity radio presets use. Shared by the Radio screen
 * and unified search so the two light the same row for the same stream.
 */
export function playingStationName(playState: ZonePlayState | null): string | null {
  const md = playState?.metadata;
  return isRadioMetadata(md) && (playState?.state === "play" || playState?.state === "buffering")
    ? (md?.station ?? md?.name) != null
      ? nameKey(md?.station ?? md?.name)
      : null
    : null;
}

/**
 * THE CD (0.10.0, an Evo CD owner's readouts on GitHub issue #1, 2026-09-26). A streamer with
 * the Evo CD transport reports a disc as the source CD: play_state's metadata class
 * "md.track.cd", now_playing's display class "digital.cd". Stopped with a disc in, play_state's
 * title is the disc's table of contents ("Tracks: 10 Length: 37:39") beside the album, the
 * artist and a Cover Art Archive picture whose address carries the MusicBrainz release id;
 * playing, now_playing names the track (line1), the artist (line2) and the album (line3),
 * gives the place as "1/10" in display.context and {position: 0, length: 10} in its queue,
 * and offers pause, play_pause, next, previous, seek, shuffle and repeat, never a track by
 * number. play_state while a disc plays has not been seen: it may carry no queue fields, and
 * its title may stay the table of contents, so readers take the place and the track's title
 * from now_playing when play_state has none.
 */
export const isCdPlayback = (
  md: Pick<ZonePlayStateMetadata, "class"> | null | undefined,
  display: { class: string | null } | null | undefined,
): boolean => md?.class === "md.track.cd" || display?.class === "digital.cd";

/** A disc's table of contents as the streamer titles a stopped disc ("Tracks: 10 Length:
 *  37:39", an hour's disc perhaps "1:12:30"); null for any other title. */
export function cdToc(title: string | null | undefined): { tracks: number; secs: number } | null {
  const m = /^\s*Tracks:\s*(\d+)\s+Length:\s*(?:(\d+):)?(\d+):(\d{2})\s*$/i.exec(title ?? "");
  if (!m) return null;
  const hours = m[2] ? Number(m[2]) : 0;
  return { tracks: Number(m[1]), secs: hours * 3600 + Number(m[3]) * 60 + Number(m[4]) };
}

/**
 * A WIRED INPUT: the TV's ARC, optical, coax, USB audio, the analog inputs. On the TV's input
 * play_state's class is "md.input" (the input's name, type and signal, no title) and
 * now_playing's the source's own (the sources list classes them digital.arc, digital.toslink,
 * digital.coax, digital.usb, analogue.rca and so on), its lines the input's name over its
 * description ("TV ARC" over "ARC"). Nothing reads those lines as a track: no notes, lyrics,
 * heart or search for a song the input never names. The CD is a digital class too and names its
 * tracks; Bluetooth is left to what it sends.
 */
export const isInputPlayback = (
  md: Pick<ZonePlayStateMetadata, "class"> | null | undefined,
  display: { class: string | null } | null | undefined,
): boolean =>
  md?.class === "md.input" ||
  [md?.class, display?.class].some(
    (c) => c != null && /^(?:digital|analogue)\.(?!cd$|bluetooth$)/.test(c),
  );

/** play_state's title as a track's name: null for a disc's table of contents, which names the
 *  disc, never a track, and for a wired input's name, so nothing records, scrobbles or announces
 *  either as one. */
export const trackTitle = (
  md: Pick<ZonePlayStateMetadata, "class" | "title"> | null | undefined,
): string | null =>
  md?.title != null &&
  !(md.class === "md.track.cd" && cdToc(md.title)) &&
  !isInputPlayback(md, null)
    ? md.title
    : null;

/** What a play is, by who drives it: radio; a play from the streamer's own queue (the Library and
 *  its USB drive; a queue_id is the tell); or a source another app or the streamer's own services
 *  drive (AirPlay, cast, Spotify Connect, TIDAL), with a title but no queue. Null for no title
 *  yet (an external play's title can lag) or an input with no metadata (Bluetooth, analog, the
 *  TV). ONE HOME: the listening record files plays by it, and the system's Now Playing decides by
 *  it whether to claim the media keys. */
export type PlayKind = "radio" | "queue" | "external";

export function playKindOf(ps: ZonePlayState | null | undefined): PlayKind | null {
  const md = ps?.metadata;
  if (md == null) return null;
  if (isRadioMetadata(md)) return "radio";
  const title = trackTitle(md);
  if (!title) return null;
  return ps?.queue_id != null ? "queue" : "external";
}

/** The MusicBrainz release a disc was found as, from its Cover Art Archive address
 *  (…/release/<id>/…); null for any other picture. */
export const cdReleaseId = (artUrl: string | null | undefined): string | null =>
  mbIdIn(artUrl, "release");

/** A name's words, lower-cased: its runs of letters and digits. */
const wordsOf = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** A station's ad break as its title says it, the whole of the title: "Advertisement" (The Hits
 *  sends it between songs, the last song's artist standing beside it or none), and its plain
 *  variants. Never a song, whatever artist stands beside it. */
const AD_BREAK = /^(?:advertisements?|adverts?|ad break|commercial break)$/i;

/**
 * A STATION'S OWN LINE, not a song (0.18.0-rc.4). A station that sends each song's artist apart
 * fills the time between songs with a line of its own in the title, the last song's artist still
 * standing beside it ("The Hits Hawkes Bay - All the Hits from the 90s 'til Now" on The Hits, the
 * artist the song before's), and it read as that artist's song: shown under the artist, logged as
 * a song heard, its cover looked up. Such a line opens with the station's name, word for word,
 * before a " - " of its own, and what follows is no version's note. Only for a station sending
 * an artist apart: one that packs "Artist - Song" into the title opens it with the artist, who may
 * share the station's first words (Capital Cities on Capital). An ad break's title
 * ("Advertisement", AD_BREAK) is the station's own line too, with or without an artist beside it.
 */
export function isStationLine(
  title: string | null | undefined,
  station: string | null | undefined,
  artist: string | null | undefined,
): boolean {
  if (title && AD_BREAK.test(title.trim())) return true;
  const name = wordsOf(station ?? "");
  if (!title || name.length === 0 || !artist?.trim()) return false;
  const i = title.indexOf(" - ");
  if (i <= 0) return false;
  const head = wordsOf(title.slice(0, i));
  if (head.length < name.length || name.some((w, k) => head[k] !== w)) return false;
  return !isVersionNote(title.slice(i + 3));
}

/**
 * A radio "title" that's absent, merely echoes the station's own name back, or is the station's
 * own line between songs (isStationLine) carries no real track — normalize it to null
 * (case/whitespace-insensitive, matching how recents entries are recorded AND matched). A record
 * of a radio song reads the same way (its title, station and artist).
 */
export const radioTrackTitle = (
  md: Pick<ZonePlayStateMetadata, "title" | "station" | "artist">,
): string | null => {
  const title = md.title ?? null;
  const station = md.station ?? null;
  if (title == null) return null;
  if (station != null && nameKey(title) === nameKey(station)) return null;
  if (isStationLine(title, station, md.artist)) return null;
  return title;
};

export interface ZonePlayState {
  state: ZonePlayStateState | null;
  position: number | null;
  presettable: boolean | null;
  queue_index: number | null;
  queue_length: number | null;
  queue_id: number | null;
  /** "off", "all" or "one" (see RepeatMode). */
  mode_repeat: string | null;
  mode_shuffle: string | null;
  metadata: ZonePlayStateMetadata | null;
}

/** The playing track, for telling one moment from the next: its queue entry, and its title for a
 *  source with no queue (two neighbors of the same length are still two tracks). */
export const playingTrackKey = (
  ps: Pick<ZonePlayState, "queue_id" | "metadata"> | null | undefined,
): string => `${ps?.queue_id ?? ""}|${ps?.metadata?.title ?? ""}`;

/** The streamer's repeat has three states (live-probed 2026-09-18, Evo 150, ARC 2.03): off,
 *  all (the queue) and one (the current track). FIRMWARE: "one" cannot be set by name, a
 *  mode_repeat of "one" answers 200 and lands on "all", over HTTP and the socket alike; only
 *  the toggle reaches it, stepping all → one → off → all. The device manager's setRepeat
 *  knows the way (dev/FIRMWARE-REPORTS.md). */
export type RepeatMode = "off" | "all" | "one";
/** What the streamer reports, anything unknown reading as off. */
export const repeatModeOf = (
  ps: Pick<ZonePlayState, "mode_repeat"> | null | undefined,
): RepeatMode => (ps?.mode_repeat === "all" ? "all" : ps?.mode_repeat === "one" ? "one" : "off");
/** A press steps the way the streamer's own toggle does: off, all, one, off. */
export const nextRepeatMode = (mode: RepeatMode): RepeatMode =>
  mode === "off" ? "all" : mode === "all" ? "one" : "off";

// ------------------------------------------------------- /zone/play_state/position

export interface ZonePosition {
  position: number;
}

// --------------------------------------------------------------- /zone/now_playing

export interface ZoneNowPlayingProgress {
  position: number | null;
  duration: number | null;
}

export interface ZoneNowPlayingDisplay {
  line1: string | null;
  line2: string | null;
  line3: string | null;
  format: string | null;
  mqa: string | null;
  playback_source: string | null;
  class: string | null;
  art_url: string | null;
  art_file: string | null;
  progress: ZoneNowPlayingProgress | null;
  context: string | null;
}

export interface ZoneNowPlayingQueue {
  length: number | null;
  position: number | null;
  shuffle: string | null;
  repeat: string | null;
}

export interface ZoneNowPlayingSource {
  id: string | null;
  name: string | null;
}

export interface ZoneNowPlaying {
  state: string | null;
  source: ZoneNowPlayingSource | null;
  display: ZoneNowPlayingDisplay | null;
  queue: ZoneNowPlayingQueue | null;
  controls: string[] | null;
}

// -------------------------------------------------------------------- /zone/state

export interface ZoneState {
  source: string | null;
  power: boolean | null;
  pre_amp_mode: boolean | null;
  pre_amp_state: string | null;
  mute: boolean | null;
  volume_step: number | null;
  volume_percent: number | null;
  volume_db: number | null;
  cbus: string | null;
}

// -------------------------------------------------------------------- /zone/audio

/**
 * The DSP/tone chain (7-band EQ, tilt, balance) — per-MODEL: newer streamers
 * (Evo 150, CXN100) expose it, older ones may not. Everything here is
 * feature-detected via /zone/audio/spec at connect (see audioCaps below);
 * never gate by model name.
 *
 * READ shape (captured live off the Evo 2026-07-19). The WRITE schema is
 * different: `user_eq` and `tilt_eq` are booleans on write (`tilt_intensity`
 * is its own write param), and bands write as the string param
 * `user_eq_bands="<idx>,<freq>,<filter>,<gain>,<q>"` (blank = keep,
 * multiple bands pipe-delimited). Writes are ATOMIC — one bad field rejects
 * the whole frame — so every logical control sends its own frame.
 */
export interface ZoneAudioBand {
  index: number;
  filter: string; // LOWSHELF / PEAKING / HIGHSHELF / … (see spec filters enum)
  freq: number;
  gain: number;
  q: number;
}

export interface ZoneAudio {
  volume_limit_percent: number | null;
  tilt_eq: { enabled: boolean; intensity: number } | null;
  user_eq: { enabled: boolean; bands: ZoneAudioBand[] } | null;
  balance: number | null;
  /** Observed "DSP" on the Evo; semantics unconfirmed — read-only for us. */
  pipeline: string | null;
}

// --------------------------------------------------------------- /zone/audio/spec

export interface AudioSpecRange {
  minimum?: number;
  maximum?: number;
  readonly?: boolean;
}

export interface ZoneAudioSpec {
  volume_limit_percent?: AudioSpecRange;
  pipeline?: { readonly?: boolean };
  tilt_eq?: AudioSpecRange;
  user_eq?: {
    bands?: number;
    filters?: { enum?: string[] };
    readonly?: boolean;
    always_on?: boolean;
  };
  balance?: AudioSpecRange;
}

/**
 * What the connected streamer's tone controls actually support — derived from
 * the spec, shown-only-when-writable. {endpoint absent, field missing,
 * readonly:true, fetch error} all collapse to "not supported" (the exact
 * negative shape on non-EQ hardware is unobserved — treat everything
 * non-positive as absence).
 */
export interface AudioCaps {
  userEq: boolean;
  tilt: boolean;
  balance: boolean;
  /** From the spec when it publishes a range; UI fallback −15..15. */
  tiltRange: { min: number; max: number };
  balanceRange: { min: number; max: number };
}

/**
 * The band-gain range is the ONE range the spec does NOT publish. −6..+3 dB is
 * the official app's client-side clamp (probed live: the firmware itself
 * stores out-of-range gains verbatim) — matching it keeps both apps' sliders
 * telling the same story, and Cambridge's boost ceiling reflects DSP headroom.
 */
export const EQ_GAIN_MIN = -6;
export const EQ_GAIN_MAX = 3;

/** The absolute step scale a model that reports volume_step without volume_percent is read on
 *  (0 to 30): the sliders map it, and the volume limit is held on it there. */
export const VOLUME_STEP_SCALE = 30;

export function audioCaps(spec: ZoneAudioSpec | null | undefined): AudioCaps | null {
  if (spec == null) return null;
  const range = (r: AudioSpecRange | undefined, fallbackMin: number, fallbackMax: number) => ({
    min: r?.minimum ?? fallbackMin,
    max: r?.maximum ?? fallbackMax,
  });
  const caps: AudioCaps = {
    userEq: spec.user_eq != null && spec.user_eq.readonly !== true,
    tilt: spec.tilt_eq != null && spec.tilt_eq.readonly !== true,
    balance: spec.balance != null && spec.balance.readonly !== true,
    tiltRange: range(spec.tilt_eq, -15, 15),
    balanceRange: range(spec.balance, -15, 15),
  };
  return caps.userEq || caps.tilt || caps.balance ? caps : null;
}

/**
 * Control-bus amp mode: the streamer drives an external Cambridge amp/receiver
 * over the Control Bus and can only send RELATIVE volume nudges
 * (volume_step_change) — never an absolute level. An ALLOWLIST of cbus values,
 * matching the two field-tested references (punytunes `isCbusAmpModeEnabled`,
 * vibin `streammagic.py`), NOT an "anything not off/none" denylist.
 */
export const isCbusMode = (z: Pick<ZoneState, "cbus"> | null | undefined): boolean =>
  z?.cbus === "amplifier" || z?.cbus === "receiver";

/**
 * The device's active source id. Zone state is authoritative; now_playing is
 * the fallback for the beat where only one feed has updated during a source
 * switch. Screens used to disagree on precedence, so the queue's "audible"
 * highlight and the presets/sources highlight could briefly point at
 * different sources.
 */
export const activeSourceId = (
  zoneState: { source: string | null } | null,
  nowPlaying: { source: { id: string | null } | null } | null,
): string | null => zoneState?.source ?? nowPlaying?.source?.id ?? null;

/**
 * A SOURCE PLAYING BLIND: the streamer plays an input (the TV's, a turntable's) or an AirPlay session
 * whose track it doesn't report, so there is no title to show and "Nothing playing" would be wrong.
 * Its source's id, for a surface to name it by; null while a title is known, while nothing plays, and
 * for the queue, whose title is only a moment away.
 */
export function blindSourceId(
  playState: { state?: string | null } | null,
  zoneState: { source: string | null } | null,
  nowPlaying: { source: { id: string | null } | null } | null,
): string | null {
  const state = playState?.state;
  if (state !== "play" && state !== "buffering" && state !== "connecting") return null;
  const id = activeSourceId(zoneState, nowPlaying);
  return id === "MEDIA_PLAYER" ? null : id;
}

/** What a surface with one line for the title says of a source playing blind: its name. */
export const blindSourceName = (
  playState: Parameters<typeof blindSourceId>[0],
  zoneState: Parameters<typeof blindSourceId>[1],
  nowPlaying: { source: { id: string | null; name?: string | null } | null } | null,
): string | null =>
  blindSourceId(playState, zoneState, nowPlaying) != null
    ? (nowPlaying?.source?.name ?? "Playing")
    : null;

/** A track change under way with its title alone: one queue played over another gives the new title a
 *  moment before its artist and its album, still buffering. What counts tracks waits for the rest. */
export const titleAlone = (
  ps: {
    state?: string | null;
    metadata?: { artist?: string | null; album?: string | null } | null;
  } | null,
): boolean => ps?.state === "buffering" && !ps.metadata?.artist && !ps.metadata?.album;

/**
 * Pre-amp mode: the streamer holds an absolute volume it can set. Requires
 * pre_amp_mode AND pre_amp_state === "on" — matching punytunes
 * (`isPreAmpModeEnabled`); a mode-enabled-but-not-"on" pre-amp can't take an
 * absolute level. (Live-confirmed safe on an Evo 150: pre_amp_mode
 * true, pre_amp_state "on".)
 */
export const isPreAmpMode = (
  z: Pick<ZoneState, "pre_amp_mode" | "pre_amp_state"> | null | undefined,
): boolean => z?.pre_amp_mode === true && z.pre_amp_state === "on";

// -------------------------------------------------------------------- /queue/list

export interface QueueListItemMetadata {
  class: string | null;
  source: string | null;
  name: string | null;
  title: string | null;
  art_url: string | null;
  track_number: number | null;
  duration: number | null;
  genre: string | null;
  album: string | null;
  artist: string | null;
}

export interface QueueListItem {
  id: number | null;
  position: number | null;
  metadata: QueueListItemMetadata | null;
}

/**
 * Order-sensitive FNV-1a over title/artist/album rows — the ONE hash under
 * both queueContentHash and playlistContentHash (@shared/ipc). Those two are
 * compared for EQUALITY (a stored playlist recognising itself in the live
 * queue), so they must never drift apart; sharing the core is what enforces
 * that. Durations and art URLs are deliberately excluded — they drift between
 * a save and a later recall.
 */
export function contentRowsHash(
  rows: Array<{ title?: string | null; artist?: string | null; album?: string | null }>,
): string {
  let h = 0x811c9dc5;
  const mix = (s: string): void => {
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  };
  for (const r of rows) {
    mix(`${r.title ?? ""}\x00${r.artist ?? ""}\x00${r.album ?? ""}\x01`);
  }
  return `${rows.length}:${h.toString(16)}`;
}

/**
 * Order-sensitive content hash of a queue's tracks. Recorded when a queue is
 * saved to a device preset, then matched against the live queue to recognize
 * that preset's exact queue coming back — including recalls made from other
 * controllers, and at startup.
 */
export function queueContentHash(items: QueueListItem[]): string {
  return contentRowsHash(items.map((it) => it.metadata ?? {}));
}

/** /queue/info, pushed whenever the queue changes: how many tracks it has and a token for its ids.
 *  The tracks themselves are asked for (/queue/list). */
export interface QueueInfo {
  total?: number | null;
  id_array_token?: number | null;
}

export interface QueueList {
  start: number | null;
  count: number | null;
  total: number | null;
  play_postition: number | null; // sic — the streamer's own spelling
  play_id: number | null;
  items: QueueListItem[] | null;
}

// ------------------------------------------------------------------ /presets/list

export interface PresetItem {
  id: number | null;
  name: string | null;
  type: string | null;
  class: string | null;
  state: string | null;
  is_playing: boolean | null;
  art_url: string | null;
  /** MediaQueue presets (saved queues) carry one art per distinct album. */
  art_urls?: string[] | null;
  airable_radio_id: number | null;
}

export interface Presets {
  start: number | null;
  end: number | null;
  max_presets: number | null;
  presettable: boolean | null;
  presets: PresetItem[] | null;
  /** The app's own: slots it has just saved to, which the streamer's list doesn't show yet
   *  (main/device/presetsExpected). */
  taken?: number[];
}

// ------------------------------------------------------------------- /system/info

export interface SystemInfoVersion {
  component: string | null;
  version: string | null;
}

export interface SystemInfo {
  name: string | null;
  timezone: string | null;
  locale: string | null;
  usage_reports: boolean | null;
  setup: boolean | null;
  sources_setup: boolean | null;
  versions: SystemInfoVersion[] | null;
  udn: string | null;
  hcv: number | null;
  model: string | null;
  unit_id: string | null;
  max_http_body_size: number | null;
  api: string | null;
}

// ------------------------------------------------------------------ /system/power

export interface SystemPower {
  power: string; // "ON" | "NETWORK" (network standby)
  /** Which standby the unit drops into (ECO_MODE = deep, NETWORK = instant-on). */
  standby_mode?: string | null;
  /** Idle seconds before auto power-down; 0 = never. (Evo range 0..7200.) */
  auto_power_down?: number | null;
}

// ---------------------------------------------------------------- /system/display

/** Front-panel display brightness (off | dim | bright). */
export interface SystemDisplay {
  brightness: string;
}

// --------------------------------------------------- /system/display + power specs

export interface SystemDisplaySpec {
  brightness?: { enum?: string[]; readonly?: boolean };
}

export interface SystemPowerSpec {
  power?: { enum?: string[]; readonly?: boolean };
  standby_mode?: { enum?: string[]; readonly?: boolean };
  auto_power_down?: { minimum?: number; maximum?: number; readonly?: boolean };
}

/**
 * Feature-detection for the §10 device controls — present-and-writable only,
 * mirroring audioCaps. A headless streamer has no /system/display; readonly
 * fields (or an absent spec) collapse to "not supported" and the control hides.
 */
export const brightnessOptions = (spec: SystemDisplaySpec | null | undefined): string[] | null => {
  const b = spec?.brightness;
  return b?.enum?.length && b.readonly !== true ? b.enum : null;
};
export const standbyModeOptions = (spec: SystemPowerSpec | null | undefined): string[] | null => {
  const s = spec?.standby_mode;
  return s?.enum?.length && s.readonly !== true ? s.enum : null;
};
export const autoPowerDownRange = (
  spec: SystemPowerSpec | null | undefined,
): { min: number; max: number } | null => {
  const r = spec?.auto_power_down;
  return r && r.readonly !== true && r.minimum != null && r.maximum != null
    ? { min: r.minimum, max: r.maximum }
    : null;
};

// ----------------------------------------------------------------- /system/update

/**
 * Firmware self-check status the streamer PUSHES to subscribers (it runs its
 * own availability check and reports the result). READ-ONLY here — TastyTunes
 * subscribes but never sends action=CHECK/action=UPDATE; see FirmwareStatus in
 * ipc.ts and the PASSIVE-ONLY guard in deviceManager.
 */
export interface SystemUpdate {
  early_update: boolean;
  update_available: boolean;
  updating: boolean;
}

// ---------------------------------------------------------------- /system/sources

export interface Source {
  id: string;
  name: string;
  default_name: string;
  class: string;
  nameable: boolean;
  ui_selectable: boolean;
  description: string;
  description_locale: string;
  preferred_order: number;
}

export interface SystemSources {
  sources: Source[];
}

/** An input as a list offers it: `twin`, another of them has its name, so the streamer's own word
 *  for it (its id) is shown too, the one thing that tells the two apart. */
export interface SelectableSource extends Source {
  twin: boolean;
}

/** The inputs a person can switch to, in the streamer's order: Device › Sources, the command
 *  palette, the menu bar's menu, the agents' list and a second screen's Sources tab alike. */
export function selectableSources(sources: SystemSources | null): SelectableSource[] {
  const here = (sources?.sources ?? [])
    .filter((s) => s.ui_selectable)
    .sort((a, b) => a.preferred_order - b.preferred_order);
  return here.map((s) => ({ ...s, twin: here.some((x) => x !== s && x.name === s.name) }));
}
