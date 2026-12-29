import type { StreamerCommand } from "@shared/ipc";
import type {
  SystemPower,
  SystemPowerSpec,
  ZoneAudioSpec,
  ZoneNowPlaying,
  ZonePlayState,
  ZoneState,
} from "@shared/smoip";
import { EQ_GAIN_MAX, EQ_GAIN_MIN, VOLUME_STEP_SCALE } from "@shared/smoip";

/** Standby, in the word this streamer takes. The older receivers (a CXR200) list only ON, default
 *  and toggle and refuse NETWORK (code 112), though they report it once asleep; "default" is
 *  their standby. Every model that lists NETWORK is sent it. */
const standbyWord = (spec: SystemPowerSpec | null): string => {
  const takes = spec?.power?.enum ?? [];
  return !takes.includes("NETWORK") && takes.includes("default") ? "default" : "NETWORK";
};

/** One frame for the socket: a path and its params. */
export type SocketFrame = { path: string; params: Record<string, unknown> };

/** What the translation reads: the device's last word on each, and the volume limit. */
export interface CommandState {
  nowPlaying: ZoneNowPlaying | null;
  playState: ZonePlayState | null;
  zoneState: ZoneState | null;
  systemPower: SystemPower | null;
  audioSpec: ZoneAudioSpec | null;
  powerSpec: SystemPowerSpec | null;
  volumeLimitPercent: number | null;
  /** The level the volume writes sent and not yet reported ask for (askedAfter). */
  askedVolume?: AskedVolume | null;
  /** One was asked so long ago that the reported level counts again (commandPath). */
  askedLate?: boolean;
}

/**
 * THE ASKED LEVEL: what the volume writes sent on a connection and not yet reported by the streamer
 * ask for, in percent and in steps (null where it isn't known). A burst of steps goes out
 * before the first answer, so a ceiling held against the reported level alone let each step of
 * the burst pass it; the ceiling reads the higher of the two. The command path keeps it per
 * connection until the streamer has reported it.
 */
export interface AskedVolume {
  percent: number | null;
  step: number | null;
}

const higher = (reported: number | null | undefined, asked: number | null | undefined) =>
  reported == null ? null : Math.max(reported, asked ?? reported);

/** The asked level once `frames` are sent, from the last asked level or the reported one; null
 *  when they carry no volume write. */
export function askedAfter(
  frames: SocketFrame[],
  s: Pick<CommandState, "zoneState" | "askedVolume">,
): AskedVolume | null {
  let percent = s.askedVolume?.percent ?? s.zoneState?.volume_percent ?? null;
  let step = s.askedVolume?.step ?? s.zoneState?.volume_step ?? null;
  let wrote = false;
  for (const f of frames) {
    if (f.path !== "/zone/state") continue;
    const p = f.params;
    // a level set in one unit leaves the other to what the streamer reports
    if (typeof p.volume_percent === "number") {
      percent = p.volume_percent;
      step = null;
      wrote = true;
    } else if (typeof p.volume_step === "number") {
      step = p.volume_step;
      percent = null;
      wrote = true;
    } else if (typeof p.volume_step_change === "number") {
      const d = p.volume_step_change;
      percent = percent != null ? Math.max(0, Math.min(100, percent + d)) : null;
      step = step != null ? Math.max(0, step + d) : null;
      wrote = true;
    }
  }
  return wrote ? { percent, step } : null;
}

/**
 * The user_eq_bands write string: "<idx>,<freq>,<filter>,<gain>,<q>", blank
 * fields = keep, bands pipe-delimited. Gain-only writes, exactly like the
 * official app ("0,,,3.0,|1,,,1.2,|…"); gains clamp to the official client's
 * −6..+3 dB envelope (the firmware itself stores anything — probed live).
 */
const bandString = (bands: [number, number][]): string =>
  bands
    .map(([i, g]) => `${i},,,${Math.max(EQ_GAIN_MIN, Math.min(EQ_GAIN_MAX, g)).toFixed(1)},`)
    .join("|");

/** The limit on a model read in steps alone: the same share of its step scale, whole. */
const stepLimit = (limit: number): number => Math.floor((limit / 100) * VOLUME_STEP_SCALE);

/** The volume a write may ask for: under the limit, 0 to 100, whole. */
export function clampVolume(percent: number, limit: number | null): number {
  const capped = limit != null ? Math.min(percent, limit) : percent;
  return Math.max(0, Math.min(100, Math.round(capped)));
}

/** Clamp an integer tone value to the spec's published range (fallback ±15). */
export function clampSpec(
  value: number,
  range?: { minimum?: number; maximum?: number } | null,
): number {
  return Math.max(range?.minimum ?? -15, Math.min(range?.maximum ?? 15, Math.round(value)));
}

const frame = (path: string, params: Record<string, unknown>): SocketFrame[] => [{ path, params }];

/** How far short of a track's end a seek there lands when no track follows it. */
export const SEEK_END_MARGIN_SECS = 2;

/**
 * WHERE A SEEK LANDS, the one home for a track's end (the device layer's seek frame and the agents'
 * seek tool read it; nothing else clamps a seek). A seek to the track's full length is dropped by
 * the firmware without a word (read live 2026-11-25, docs/streamer.md: three seeks to 142 of 142 s
 * left it playing on; 130 landed). So a seek into the last second, done with this one (a finger
 * dragged off a bar's end, a skip ahead past it), goes to the next track where one follows; with
 * none, or the track repeating, it lands SEEK_END_MARGIN_SECS short and the track ends on its own.
 * Anything else lands where asked, a whole second from the start.
 */
export function seekLanding(
  positionSecs: number,
  s: Pick<CommandState, "playState" | "nowPlaying">,
): { next: true } | { at: number } {
  const at = Math.max(0, Math.round(positionSecs));
  const length = s.playState?.metadata?.duration ?? null;
  if (length == null || length <= 0 || at < Math.floor(length) - 1) return { at };
  if (hasNextTrack(s)) return { next: true };
  return { at: Math.max(0, Math.floor(length) - SEEK_END_MARGIN_SECS) };
}

/** A track follows the playing one: the source offers next, the track isn't repeating, and the
 *  queue has one after it (or repeats the whole), or doesn't say where it is. */
function hasNextTrack(s: Pick<CommandState, "playState" | "nowPlaying">): boolean {
  if (!(s.nowPlaying?.controls ?? []).includes("track_next")) return false;
  const ps = s.playState;
  // repeat one: the track's own end plays it again, and so does a seek to it
  if (ps?.mode_repeat === "one") return false;
  if (ps?.mode_repeat === "all") return true;
  const at = ps?.queue_index;
  const of = ps?.queue_length;
  return at == null || of == null || at + 1 < of;
}

/**
 * THE COMMAND TRANSLATION (split out of DeviceManager.command in the 0.11.0 sweep): what a
 * command sends over the socket, given what the device last said. Pure, so the firmware
 * truths it encodes are unit-tested (commandFrames.test.ts). Returns the frames to send in
 * order ([] sends nothing, on purpose), or null for a command that is not a plain socket
 * write (HTTP verbs, a preset recall, a resume), which DeviceManager carries out itself.
 */
export function commandFrames(cmd: StreamerCommand, s: CommandState): SocketFrame[] | null {
  switch (cmd.type) {
    // Cast-style sources (AirPlay live-proven 2026-07-20) advertise ONLY the
    // toggle verb — now_playing controls say play_pause, never play/pause —
    // and the firmware SILENTLY IGNORES the explicit verbs there. Honor the
    // device's own controls contract: translate to toggle when the explicit
    // verb isn't offered, guarded by current state so pause never resumes.
    case "play": {
      const controls = s.nowPlaying?.controls ?? [];
      if (!controls.includes("play") && controls.includes("play_pause")) {
        if (s.playState?.state === "play") return [];
        return frame("/zone/play_control", { action: "toggle" });
      }
      return frame("/zone/play_control", { action: "play" });
    }
    case "pause": {
      const controls = s.nowPlaying?.controls ?? [];
      if (!controls.includes("pause") && controls.includes("play_pause")) {
        if (s.playState?.state !== "play") return [];
        return frame("/zone/play_control", { action: "toggle" });
      }
      return frame("/zone/play_control", { action: "pause" });
    }
    case "stop":
      return frame("/zone/play_control", { action: "stop" });
    case "togglePlayback":
      return frame("/zone/play_control", { action: "toggle" });
    case "nextTrack":
      return frame("/zone/play_control", { skip_track: 1 });
    case "previousTrack":
      return frame("/zone/play_control", { skip_track: -1 });
    case "seek": {
      // where it lands is seekLanding's to say: into a track's last second, the next track
      const land = seekLanding(cmd.positionSecs, s);
      return "next" in land
        ? frame("/zone/play_control", { skip_track: 1 })
        : frame("/zone/play_control", { position: land.at });
    }
    case "playQueueId":
      return frame("/zone/play_control", { queue_id: cmd.queueId });
    case "setRepeat":
      // FIRMWARE (live-probed 2026-09-18, the socket and HTTP alike): off and all set by
      // name, but "one" by name answers 200 and lands on "all". Only the toggle reaches
      // it, stepping all → one → off → all, so the way to one is an absolute "all" and
      // then one toggle, two frames the streamer takes in order (from off they land on
      // one). Already there: nothing to send, since the pair would flash through all.
      if (cmd.mode !== "one") return frame("/zone/play_control", { mode_repeat: cmd.mode });
      if (s.playState?.mode_repeat === "one") return [];
      return [
        { path: "/zone/play_control", params: { mode_repeat: "all" } },
        { path: "/zone/play_control", params: { mode_repeat: "toggle" } },
      ];
    case "setShuffle":
      return frame("/zone/play_control", { mode_shuffle: cmd.mode });
    case "power":
      // Re-sending ON to a powered-on streamer reboots it (PunyTunes' hard-won guard).
      if (cmd.power === "ON" && s.systemPower?.power === "ON") return [];
      return frame("/system/power", {
        power: cmd.power === "NETWORK" ? standbyWord(s.powerSpec) : cmd.power,
      });
    case "setMute":
      return frame("/zone/state", { mute: cmd.mute });
    case "setSource":
      return frame("/zone/state", { source: cmd.sourceId });
    case "setVolumeStep": {
      const limit = s.volumeLimitPercent;
      const step = Math.max(0, Math.round(cmd.step));
      return frame("/zone/state", {
        volume_step: limit != null ? Math.min(step, stepLimit(limit)) : step,
      });
    }
    case "setVolumePercent":
      return frame("/zone/state", {
        volume_percent: clampVolume(cmd.percent, s.volumeLimitPercent),
      });
    case "volumeStepChange": {
      // THE LIMIT IS A CEILING: a raise that would reach it is sent as the level it stops at, never
      // as a step change that crosses it (a step is one percent on the models seen; the firmware
      // applies a step change whole). Below the limit a raise stays a step change, the firmware's
      // own step. Without a known level (Control Bus, a model not yet heard from) there is nothing
      // to hold it to, so the step goes as sent. The level is the higher of the reported and the
      // asked (AskedVolume), so steps sent before the streamer answers the first stop there too.
      // After one it never reported, a raise goes as the level it reaches: should the earlier write
      // still land, this one doesn't add to it (0.20.0).
      const limit = s.volumeLimitPercent;
      // A LOWERING NOT YET REPORTED (the slider, a fade, a preset's level, below the reported
      // level): where the streamer is headed is the asked level, so a raise steps from it, sent as
      // the level it reaches and held to the limit, never as the reported level's step or the limit
      const askedLow = (reported: number | null | undefined, asked: number | null | undefined) =>
        reported != null && asked != null && asked < reported ? asked : null;
      const lowPercent = askedLow(s.zoneState?.volume_percent, s.askedVolume?.percent);
      const lowStep = askedLow(s.zoneState?.volume_step, s.askedVolume?.step);
      if (cmd.delta > 0 && lowPercent != null)
        return frame("/zone/state", {
          volume_percent: clampVolume(
            limit == null ? lowPercent + cmd.delta : Math.min(lowPercent + cmd.delta, limit),
            limit,
          ),
        });
      if (cmd.delta > 0 && lowStep != null)
        return frame("/zone/state", {
          volume_step:
            limit == null ? lowStep + cmd.delta : Math.min(lowStep + cmd.delta, stepLimit(limit)),
        });
      const percent = higher(s.zoneState?.volume_percent, s.askedVolume?.percent);
      const step = higher(s.zoneState?.volume_step, s.askedVolume?.step);
      if (cmd.delta > 0 && limit != null) {
        if (percent != null) {
          if (percent >= limit) return [];
          if (s.askedLate || percent + cmd.delta >= limit)
            return frame("/zone/state", {
              volume_percent: clampVolume(Math.min(percent + cmd.delta, limit), limit),
            });
        } else if (step != null) {
          const top = stepLimit(limit);
          if (step >= top) return [];
          if (s.askedLate || step + cmd.delta >= top)
            return frame("/zone/state", { volume_step: Math.min(step + cmd.delta, top) });
        }
      }
      return frame("/zone/state", { volume_step_change: cmd.delta });
    }
    // ---- /zone/audio tone controls. One frame per logical control: writes
    // are ATOMIC on the firmware (one bad field rejects the whole frame —
    // the stranded-balance lesson from the 2026-07-19 probe). WS params are
    // JSON, so the '+'-literal query-encoding trap doesn't apply here.
    case "setUserEq":
      // Boolean ON WRITE — the read returns {enabled, bands}; writing the
      // object shape 400s with code 112.
      return frame("/zone/audio", { zone: "ZONE1", user_eq: cmd.enabled });
    case "setEqBandGain":
      return frame("/zone/audio", {
        zone: "ZONE1",
        user_eq_bands: bandString([[cmd.index, cmd.gain]]),
      });
    case "setEqBands":
      return frame("/zone/audio", {
        zone: "ZONE1",
        user_eq_bands: bandString(cmd.gains.map((g, i) => [i, g])),
      });
    case "setTiltEq":
      return frame("/zone/audio", { zone: "ZONE1", tilt_eq: cmd.enabled });
    case "setTiltIntensity":
      return frame("/zone/audio", {
        zone: "ZONE1",
        tilt_intensity: clampSpec(cmd.intensity, s.audioSpec?.tilt_eq),
      });
    case "setBalance":
      return frame("/zone/audio", {
        zone: "ZONE1",
        balance: clampSpec(cmd.balance, s.audioSpec?.balance),
      });
    // ---- §10 device controls (writes over the WS like the power command;
    // ---- standby fields are partial writes to /system/power, so they never
    // ---- carry `power` and can't trip the re-send-ON reboot guard)
    case "setBrightness":
      return frame("/system/display", { brightness: cmd.brightness });
    case "setStandbyMode":
      return frame("/system/power", { standby_mode: cmd.mode });
    case "setAutoPowerDown": {
      // Clamp to the probed spec range like balance/tilt — the UI only
      // offers in-range presets, but the boundary shouldn't rely on that.
      const r = s.powerSpec?.auto_power_down;
      const secs = Math.max(0, Math.round(cmd.seconds));
      return frame("/system/power", {
        auto_power_down:
          r?.minimum != null && r?.maximum != null
            ? Math.max(r.minimum, Math.min(r.maximum, secs))
            : secs,
      });
    }
    default:
      return null;
  }
}
