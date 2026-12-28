// Time-driven actions: scheduled actions (alarms, fades, standby) and the sleep timer.

import { nameKey } from "@shared/keys";
import type { ZoneNowPlaying, ZonePlayState } from "../smoip";

// ----------------------------------------------------------- scheduled actions

/**
 * A BluOS-style alarm, executed by the main process while the app runs:
 * wake (power ON, optionally recall a preset and set a volume) or standby.
 */
export interface Schedule {
  id: string;
  enabled: boolean;
  /** Local 24h "HH:MM". */
  time: string;
  /** Days it fires: 0 = Sunday … 6 = Saturday. Empty = never. */
  days: number[];
  action: "on" | "standby";
  /** Wake only: preset to recall after powering on. */
  presetId: number | null;
  /** The name that preset had when the app last saw it, for its slot alone, by which the schedule
   *  follows it to another (main/device/presetSlots healSchedules; the app's own to write). */
  presetAs?: { id: number; name: string } | null;
  /** Wake only: volume to set after the preset settles. */
  volumePercent: number | null;
  /** Wake only, with a volume: ramp up to it instead of jumping (absent = true). */
  fadeIn?: boolean;
  /** The streamer it acts on, by udn with its name to show (0.16.0, additive): absent is the
   *  streamer the TastyTunes window shows, as every schedule before. A preset is that streamer's. */
  streamer?: { udn: string; name: string } | null;
}

/**
 * Volume fade length for the sleep timer's fade-out and a wake schedule's
 * fade-in, one constant for both directions. Test harnesses shrink it via
 * TASTYTUNES_FADE_MS; there is deliberately no user knob (a good constant
 * beats a knob, the standing instinct).
 */
export const VOLUME_FADE_MS = 60_000;

/**
 * A wake schedule that came due while the computer was asleep, offered rather
 * than fired (see main/app/scheduler.ts). Held in the main process, mirrored to the
 * renderer so the Schedules tab can show it too — the OS notification is the
 * loud surface, this is the one that survives Do Not Disturb.
 *
 * Ephemeral by design: it dies with the app, like the countdown and lastFired.
 * A missed alarm is only interesting for as long as acting on it still makes
 * sense.
 */
export interface MissedSchedule {
  scheduleId: string;
  /** When it was due — the UI says so, because "missed" without a time is noise. */
  dueAt: number;
}

/** Cache key for a preset volume override — device-scoped so ids don't collide. */
export function presetVolumeKey(udn: string | null | undefined, presetId: number): string {
  return `${udn ?? "device"}|${presetId}`;
}

/** Whether a preset's level (settings.presetVolumes) holds for the preset now in its slot: it was
 *  set for a preset of this name, or before names were kept (main then adopts the slot's name). */
export function presetVolumeHolds(
  names: Readonly<Record<string, string>>,
  key: string,
  presetName: string | null | undefined,
): boolean {
  const recorded = names[key];
  return recorded == null || (presetName != null && nameKey(recorded) === nameKey(presetName));
}

/**
 * What the app keeps of a slot once something is saved to it (0.20.0): the artist of the album or
 * track saved, or the exact queue (queueContentHash). Whatever isn't said goes, so the preset saved
 * over leaves nothing behind: a queue saved over another by an agent kept the old one's tracks and
 * never lit, and a station kept an album's artist in the Presets filter. One rule for every save the
 * app makes. A level needs none, since it holds by its preset's name (presetVolumeHolds).
 */
export function savedSlotFacts(
  udn: string | null | undefined,
  slot: number,
  saved: { artist?: string | null; queue?: string | null },
  maps: {
    presetArtists: Readonly<Record<string, string>>;
    queueSignatures: Readonly<Record<string, string>>;
  },
): { presetArtists: Record<string, string>; queueSignatures: Record<string, string> } {
  const key = presetVolumeKey(udn, slot);
  const presetArtists = { ...maps.presetArtists };
  const queueSignatures = { ...maps.queueSignatures };
  delete presetArtists[key];
  delete queueSignatures[key];
  if (saved.artist) presetArtists[key] = saved.artist;
  if (saved.queue) queueSignatures[key] = saved.queue;
  return { presetArtists, queueSignatures };
}

// ------------------------------------------------------------------- sleep timer

/** What the sleep timer does when it expires. */
export type SleepAction = "pause" | "standby";

/**
 * A live sleep timer. Ephemeral by design — a countdown shouldn't survive a
 * restart. Owned by the main process (so it outlives the window on macOS);
 * renderers arm/disarm via setSleep and mirror state from pushes.
 * `minutes: null` means "end of the current track", in which case `trackKey`
 * is the armed track's identity and `firesAt` is unused.
 */
/** Countdown sleep timers fade the volume down over the last VOLUME_FADE_MS
 *  (pre-amp mode only; the level is restored after the action so tomorrow's
 *  first play isn't a whisper). End-of-track timers fire at a boundary the
 *  app can't see coming, so they never fade. */
export interface SleepTimer {
  action: SleepAction;
  minutes: number | null;
  firesAt: number | null;
  trackKey: string | null;
}

/**
 * Identity of the currently-playing track, used to detect the boundary for an
 * "end of track" sleep timer. Queue playback gives a stable per-item id; other
 * sources (AirPlay, USB) fall back to title/artist. Null when nothing
 * identifiable is playing. Shared so the arming renderer and the firing main
 * process can never disagree.
 */
export function sleepTrackKey(ps: ZonePlayState | null): string | null {
  if (!ps) return null;
  if (ps.queue_id != null) return `q${ps.queue_id}`;
  const md = ps.metadata;
  if (md?.title) return `t:${md.title}:${md.artist ?? ""}`;
  return null;
}

/** The sleep timer's lengths, one list: the playback bar's menu, the command palette and a second
 *  screen offer exactly these (and the display server takes no other from a screen). */
export const SLEEP_DURATIONS: ReadonlyArray<{ minutes: number; label: string }> = [
  { minutes: 15, label: "15 min" },
  { minutes: 30, label: "30 min" },
  { minutes: 45, label: "45 min" },
  { minutes: 60, label: "1 hr" },
  { minutes: 90, label: "1.5 hr" },
  { minutes: 120, label: "2 hr" },
];

/** The stored sleep action (settings.sleepAction), never trusted blindly: an older settings file
 *  (or a skewed dev reload) can leave it unset, which would arm a timer with no action. */
export const sleepActionOf = (stored: unknown): SleepAction =>
  stored === "pause" || stored === "standby" ? stored : "standby";

/** Whether "End of track" is offered: an identifiable track with a length is playing, not a
 *  station (whose stream has no end to wait for). */
export function canSleepAtTrackEnd(ps: ZonePlayState | null, np: ZoneNowPlaying | null): boolean {
  const duration = ps?.metadata?.duration ?? np?.display?.progress?.duration ?? null;
  if (sleepTrackKey(ps) == null || duration == null || duration <= 0) return false;
  const kind = ps?.metadata?.class ?? np?.display?.class ?? "";
  return !/radio/i.test(kind) && ps?.metadata?.station == null;
}

/** The timer a choice arms: one of the lengths from `now`, or "track", the end of the playing one. */
export function sleepTimerFor(
  choice: number | "track",
  action: SleepAction,
  ps: ZonePlayState | null,
  now: number,
): SleepTimer {
  return choice === "track"
    ? { action, minutes: null, firesAt: null, trackKey: sleepTrackKey(ps) }
    : { action, minutes: choice, firesAt: now + choice * 60_000, trackKey: null };
}
