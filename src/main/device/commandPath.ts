import type { StreamerCommand } from "@shared/ipc";
import { getSettings } from "../data/persist";
import { askedAfter, type AskedVolume, type CommandState, commandFrames } from "./commandFrames";
import type { SmoipSocket } from "./smoipSocket";
import { type PresetVolumeAfterRecall, type StreamerCache, WAKE_COMMANDS } from "./streamerCache";
import type { VolumeFader } from "./volumeFader";

/**
 * ONE COMMAND PATH. The rules every streamer command follows, whichever connection sends it: the
 * window's (DeviceManager) or an agent's to another streamer (RemoteStreamer). A volume, power or
 * transport command takes over from a running fade; a socket that isn't open refuses it, loudly; a
 * play-shaped command wakes a sleeping streamer first and waits for the socket to be back after the
 * wake; and a plain write goes out as commandFrames builds it, under the one volume limit. Kept in
 * two copies, the agent's had lost the fade take-over (a volume set during a schedule's fade was
 * undone by the fade's next step) and the wait after a wake (a recall could answer done with
 * nothing sent). What isn't a plain write comes back to the connection, which owns its own verbs.
 */

/** The commands that take over from a running fade: the level the user (or an agent) sets wins. */
export const FADE_TAKEOVER: ReadonlySet<StreamerCommand["type"]> = new Set([
  "setVolumePercent",
  "setVolumeStep",
  "volumeStepChange",
  "power",
  "pause",
  "play",
  "togglePlayback",
]);

/**
 * THE ASKED LEVEL, PER CONNECTION (commandFrames' AskedVolume): kept beside the connection's cache,
 * so a new connection (a new cache) starts with none, and every caller of the one path (the window,
 * the menu, a link, an agent, another screen) raises the same one. It stands until the streamer
 * has reported it. A held raise sends its next step before the last one is reported, so a report is
 * often that of an earlier step, and the level asked is above it still (0.20.0: any report ended it,
 * and on a slow network each step after was held to a level already passed, over the limit). A
 * report that isn't on the way there is someone else's level, and ends it.
 */
interface Asked {
  level: AskedVolume;
  /** The level last reported, then each asked since that hasn't been. */
  way: AskedVolume[];
  /** The zone state last read, and when the last write went out. */
  over: StreamerCache["zoneState"];
  at: number;
}
const asked = new WeakMap<StreamerCache, Asked>();

/** How long after the last write the level asked may still be on its way: as long as a living
 *  connection may take to answer (SmoipSocket's liveness check). Past it the streamer has passed
 *  over a step, or someone turned it there, and its own word is the level: a raise is never stuck. */
const ASKED_MS = 5000;

const reportedLevel = (cache: StreamerCache): AskedVolume => ({
  percent: cache.zoneState?.volume_percent ?? null,
  step: cache.zoneState?.volume_step ?? null,
});

const between = (level: number | null, a: number | null, b: number | null): boolean =>
  level != null && a != null && b != null && level >= Math.min(a, b) && level <= Math.max(a, b);

/** What is left of the way once `now` is reported: the first stretch that has it, so in doubt the
 *  level asked stands. Null when it isn't on the way, or is its end. */
function wayFrom(way: AskedVolume[], now: AskedVolume): AskedVolume[] | null {
  const i = way.findIndex(
    (to, i) =>
      i > 0 &&
      (between(now.percent, way[i - 1].percent, to.percent) ||
        between(now.step, way[i - 1].step, to.step)),
  );
  if (i < 0) return null;
  const there = way[i].percent != null ? now.percent === way[i].percent : now.step === way[i].step;
  const left = way.slice(there ? i + 1 : i);
  return left.length ? [now, ...left] : null;
}

function askedNow(cache: StreamerCache): Asked | null {
  const a = asked.get(cache);
  if (!a) return null;
  if (a.over !== cache.zoneState) {
    const way = wayFrom(a.way, reportedLevel(cache));
    if (!way) {
      asked.delete(cache);
      return null;
    }
    a.way = way;
    a.over = cache.zoneState;
  }
  return a;
}

const isLate = (a: Asked | null): boolean => a != null && Date.now() - a.at > ASKED_MS;

/** What a command's frames are built from: what the streamer is doing, the volume limit, and the
 *  level asked and not yet heard back. */
function commandStateOf(cache: StreamerCache): CommandState {
  const a = askedNow(cache);
  const late = isLate(a);
  return {
    nowPlaying: cache.nowPlaying,
    playState: cache.playState,
    zoneState: cache.zoneState,
    systemPower: cache.systemPower,
    audioSpec: cache.audioSpec,
    powerSpec: cache.powerSpec,
    volumeLimitPercent: getSettings().volumeLimitPercent,
    askedVolume: late ? null : (a?.level ?? null),
    askedLate: late,
  };
}

/** Whether a plain write would send anything now (a step up at the volume limit sends nothing);
 *  a command that is not a plain write (commandFrames answers null) is taken as sending. */
export function writesAnything(cmd: StreamerCommand, cache: StreamerCache): boolean {
  const frames = commandFrames(cmd, commandStateOf(cache));
  return frames == null || frames.length > 0;
}

/** Why a command didn't go out. */
export type CommandRefusal = "no connection" | "not open" | "not open after the wake";

/** What the command path needs of a connection. */
export interface CommandConnection {
  /** What the streamer is doing now (the frames a command builds read it). */
  cache(): StreamerCache;
  /** The socket commands go out on now, or null with none. */
  socket(): SmoipSocket | null;
  readonly fader: VolumeFader;
  readonly presetLevel: PresetVolumeAfterRecall;
  /** Wake-on-intent for the command, single-flight. */
  ensureAwake(cmd: StreamerCommand): Promise<void>;
  /** After a wake: the same socket open again within a moment. */
  socketBack(socket: SmoipSocket): Promise<boolean>;
  /** The error a refused command throws (the connection's own words), or null to drop it quietly. */
  refuse(cmd: StreamerCommand, why: CommandRefusal): Error | null;
}

/** The socket open again within `ms`, while `still` holds (false once another takes its place). */
export async function openAgain(
  socket: SmoipSocket,
  still: () => boolean = () => true,
  ms = 5000,
): Promise<boolean> {
  const until = Date.now() + ms;
  while (still() && !socket.isOpen() && Date.now() < until) {
    await new Promise((r) => setTimeout(r, 200));
  }
  return still() && socket.isOpen();
}

/**
 * Sends a command by the shared rules. Null when nothing more is to be done (sent as frames, or
 * dropped quietly); the open socket when the command is one of the connection's own verbs.
 */
export async function sendCommand(
  conn: CommandConnection,
  cmd: StreamerCommand,
): Promise<SmoipSocket | null> {
  conn.presetLevel.onCommand(cmd.type);
  // the fade engine's own writes are flagged (not interruptible) and pass through
  if (conn.fader.interruptible && FADE_TAKEOVER.has(cmd.type)) conn.fader.cancelFade(false);
  const refused = (why: CommandRefusal): null => {
    const error = conn.refuse(cmd, why);
    if (error) throw error;
    return null;
  };
  const socket = conn.socket();
  if (!socket) return refused("no connection");
  // a half-dead socket (closed or mid-reconnect) once swallowed commands silently: the preset
  // card marked, nothing played; a refusal is said instead
  if (!socket.isOpen()) return refused("not open");
  const power = conn.cache().systemPower;
  if (WAKE_COMMANDS.has(cmd.type) && power != null && power.power !== "ON") {
    await conn.ensureAwake(cmd);
    // the wake takes seconds, and the connection can drop and reconnect across it (or another
    // streamer be chosen meanwhile): never a write into a closed socket
    if (!(await conn.socketBack(socket))) return refused("not open after the wake");
  }
  // PASSIVE-ONLY firmware policy (deliberate): no command sends /system/update with an action. The
  // app only subscribes to it (smoipSocket SUBSCRIBED_PATHS) to show whether an update is
  // available; checking for or installing firmware stays the Cambridge Audio app's or the
  // streamer's own web admin's. No firmware check or install belongs here or in commandFrames.
  const cache = conn.cache();
  const state = commandStateOf(cache);
  const frames = commandFrames(cmd, state);
  if (frames) {
    // a volume write raises the asked level as it goes, before the streamer answers
    const level = askedAfter(frames, state);
    const before = state.askedVolume ? asked.get(cache)?.way : null;
    if (level)
      asked.set(cache, {
        level,
        way: [...(before ?? [reportedLevel(cache)]), level],
        over: cache.zoneState,
        at: Date.now(),
      });
    for (const f of frames) socket.send(f.path, f.params);
    return null;
  }
  return socket;
}
