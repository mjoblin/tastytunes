// Scheduled actions (alarms). A 15s tick matches enabled schedules against
// the local clock; each fires at most once per minute-instance. Honest scope:
// alarms fire only while the app is running — the UI says so. A schedule that
// matches while the streamer can't be reached retries on later ticks within
// its minute (device may reconnect mid-minute) but is never fired late; the
// log says so once its minute is out.
//
// CATCH-UP ON RESUME (2026-07-26). Node timers stall while the machine sleeps,
// so a schedule whose minute passed during sleep used to be skipped in silence.
// It isn't any more — but the app still never fires late on its own, it ASKS.
// Three rules, all deliberate:
//
//   · 10-MINUTE WINDOW. Catch-up is only ever reached when something ELSE woke
//     the machine shortly after a due time, and that is the only case worth
//     serving: asleep at 07:00, touched at 07:04, you wanted the music. Lid
//     opened at 08:40 must do NOTHING — an alarm going off 100 minutes late is
//     worse than the silence it replaces.
//   · TURN-OFFS ARE NEVER CAUGHT UP. Only `action: 'on'` is eligible. A late
//     standby has no upside (the streamer's own auto power-down already turns
//     an idle unit off) and a real downside: killing playback someone started
//     deliberately in the meantime.
//   · OFFER, DON'T FIRE — and only ONE. Music appearing unbidden on wake is
//     startling even at four minutes late, so the miss raises a notification
//     and the user decides. Exactly one offer per sleep: the latest missed
//     schedule, never a queue of them, and none when the latest wasn't missed
//     (woken inside its minute, the tick runs it on time).
import { Notification } from "electron";
import { errorMessage } from "@shared/guards";
import type { Schedule } from "@shared/model";
import type { PresetItem } from "@shared/smoip";
import { isAnotherStreamer } from "@shared/streamerHost";
import type { DeviceManager } from "../device/deviceManager";
import { type RemoteStreamer, remoteStreamers } from "../device/remoteStreamer";
import { FADE_FLOOR } from "../device/volumeFader";
import type { StreamerCommand } from "@shared/ipc";
import { getSettings } from "../data/persist";

const TICK_MS = 15_000;

/** How late a missed wake may be and still be worth offering. */
export const CATCH_UP_WINDOW_MS = 10 * 60_000;
/** Reconnect grace after a wake: the WS comes back dead and the offer's own
 *  action needs the device. Immaterial against a 10-minute window. */
const RECONNECT_POLL_MS = 2_000;
const RECONNECT_GRACE_MS = 20_000;

/**
 * Instances already acted on, keyed by schedule id. In-memory ON PURPOSE: a
 * resume doesn't restart the process, so this survives exactly as long as it
 * needs to and no persistence is required. (A restart is a different failure:
 * schedules die with the app.)
 */
const lastFired = new Map<string, string>();

/** When the machine went to sleep — only misses DURING that sleep qualify. */
let sleptAt: number | null = null;

function hhmm(d: Date): string {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/**
 * When a schedule's time comes on that day: at that time, or on the night the clocks go forward past
 * it, as long after midnight as on any other, which the clock then calls an hour later (0.20.0: a
 * time in the skipped hour never came). pickCatchUp's dates give it the same moment, so a computer
 * asleep through the change offers it once, as any miss.
 */
function comesAt(day: Date, time: string): string {
  const [hh, mm] = time.split(":").map(Number);
  return hhmm(new Date(day.getFullYear(), day.getMonth(), day.getDate(), hh, mm));
}

/** What a schedule acts on: the window's connection, or a background one to the streamer it
 *  names (both take a command, read the pre-amp level and fade). */
interface Fireable {
  command(cmd: StreamerCommand): Promise<void>;
  preAmpVolume(): number | null;
  fadeInTo(target: number): Promise<void>;
}

/** The window's streamer by udn: the one it shows, or while it reconnects the one it last used
 *  (so a schedule naming it waits for the window rather than opening a second connection). */
function windowUdn(dm: DeviceManager): string | null {
  const snap = dm.snapshot();
  if (snap.systemInfo?.udn) return snap.systemInfo.udn;
  const settings = getSettings();
  return settings.knownDevices.find((d) => d.host === settings.lastHost)?.udn ?? null;
}

/** A schedule that names no streamer, or the window's, acts through the window's connection. */
function isWindows(dm: DeviceManager, s: Schedule): boolean {
  const named = s.streamer?.udn ?? null;
  return named == null || named === windowUdn(dm);
}

/** The streamer a schedule acts on, with what the missed-schedule offer reads of it: whether it
 *  is playing, and its presets' names. */
interface ScheduleTarget {
  /** The connection to it, asked for again at each step: a wake takes a minute or more, in which
   *  the window can go on to another streamer. Null once it can't be reached. */
  fireable(): Promise<Fireable | null>;
  playing(): boolean;
  presetName(id: number): string | null;
}

/** The streamer with that udn at the address it was last seen at, or null: nothing answers there,
 *  or another streamer does. */
async function reachedAt(known: { host: string }, udn: string): Promise<RemoteStreamer | null> {
  const remote = remoteStreamers.get(known.host);
  if (!(await remote.ready(8000))) {
    remoteStreamers.forget(known.host);
    return null;
  }
  return isAnotherStreamer(remote.cache.systemInfo?.udn, udn) ? null : remote;
}

/** The streamer with that udn, wherever it is now: where the device book or the network last had it,
 *  else after a fresh sweep; `known` alone is one that was seen and doesn't answer. */
async function reachNamed(
  dm: DeviceManager,
  named: string,
): Promise<{ known: { host: string } | undefined; remote: RemoteStreamer | null }> {
  const find = (): { host: string } | undefined =>
    [...dm.snapshot().devices, ...getSettings().knownDevices].find((d) => d.udn === named);
  let known = find();
  let remote = known ? await reachedAt(known, named) : null;
  if (!remote) {
    await dm.discover();
    const now = find();
    if (now && now.host !== known?.host) remote = await reachedAt(now, named);
    known = now ?? known;
  }
  return { known, remote };
}

/** Another streamer's presets, for a schedule that names it (0.20.0, Settings › Schedules): read over
 *  the background connection the schedule itself would use, the streamer left as it is (a sleeping
 *  one isn't woken). Null when it can't be reached or doesn't say. */
export async function presetsOfStreamer(
  dm: DeviceManager,
  udn: string,
): Promise<PresetItem[] | null> {
  const { remote } = await reachNamed(dm, udn);
  if (!remote) return null;
  if (!remote.cache.presets) await remote.refreshPresets();
  return remote.cache.presets?.presets ?? null;
}

/**
 * THE STREAMER A SCHEDULE ACTS ON (0.16.0): the one the window shows when it names none or that
 * one, while connected; another it names through the agents' pool of background connections
 * (device/remoteStreamer), found by its udn in the device book or on the network, with a fresh
 * sweep when neither has it (a streamer the window never connected to, missed by the sweep at
 * start-up) or when it isn't where they have it (0.20.0: its address changed, and nothing sweeps
 * while the window is connected). A string is the line for the app's log when it can't be reached.
 */
async function reach(dm: DeviceManager, s: Schedule): Promise<ScheduleTarget | string> {
  const name = s.streamer?.name ?? "the streamer";
  if (isWindows(dm, s)) {
    if (dm.connectionNow.phase !== "connected")
      return `${name} isn't connected: the schedule at ${s.time} didn't run`;
    return {
      fireable: windowOrItsOwn(dm),
      playing: () => dm.streamerNow.playState?.state === "play",
      presetName: (id) => dm.streamerNow.presets?.presets?.find((p) => p.id === id)?.name ?? null,
    };
  }
  const { known, remote } = await reachNamed(dm, s.streamer?.udn ?? "");
  if (!known) return `${name} isn't on the network: the schedule at ${s.time} didn't run`;
  if (!remote)
    return `${name} didn't answer at ${known.host}: the schedule at ${s.time} didn't run`;
  const { cache } = remote;
  return {
    fireable: () => Promise.resolve(remote),
    playing: () => cache.playState?.state === "play",
    presetName: (id) => cache.presets?.presets?.find((p) => p.id === id)?.name ?? null,
  };
}

/** The streamer a schedule acts on, or null with why in the log. */
async function targetOf(dm: DeviceManager, s: Schedule): Promise<ScheduleTarget | null> {
  const got = await reach(dm, s);
  if (typeof got !== "string") return got;
  dm.log("warn", "schedule", got);
  return null;
}

async function fire(dm: DeviceManager, s: Schedule, reached?: ScheduleTarget): Promise<void> {
  // only the two actions this version knows: a later version's (stop, mute) read as a wake once,
  // powering the streamer on and recalling a preset at its time
  const action: string = s.action;
  if (action !== "on" && action !== "standby") {
    dm.log(
      "warn",
      "schedule",
      `the schedule at ${s.time} asks for "${action}", which this version doesn't do`,
    );
    return;
  }
  const target = reached ?? (await targetOf(dm, s));
  if (!target) return;
  return fireOn(target, s);
}

/** The window's connection while it is still to the streamer it is to now, and a background one to
 *  that streamer once it isn't. */
function windowOrItsOwn(dm: DeviceManager): ScheduleTarget["fireable"] {
  const hostNow = (): string | null => ("host" in dm.connectionNow ? dm.connectionNow.host : null);
  const host = hostNow();
  return async () => {
    if (host == null || hostNow() === host) return dm;
    const remote = remoteStreamers.get(host);
    return (await remote.ready(8000)) ? remote : null;
  };
}

async function fireOn(target: ScheduleTarget, s: Schedule): Promise<void> {
  const settle = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  const send = async (cmd: StreamerCommand): Promise<void> =>
    (await target.fireable())?.command(cmd);
  if (s.action === "standby") return send({ type: "power", power: "NETWORK" });
  // Wake: power first (a no-op re-send is guarded off in DeviceManager), then
  // give the device a beat before the preset, and the preset before volume.
  await send({ type: "power", power: "ON" });
  // Fade-in (absent = on): start near silence and ramp to the schedule's
  // volume instead of opening the day at full target. Pre-amp mode only —
  // control-bus has no absolute level to ramp.
  const level = (await target.fireable())?.preAmpVolume();
  const fade = s.volumePercent != null && s.fadeIn !== false && level != null;
  if (fade) await send({ type: "setVolumePercent", percent: FADE_FLOOR });
  if (s.presetId != null) {
    await settle(2500);
    // A schedule with its own volume overrides the preset's saved one.
    await send({
      type: "recallPreset",
      presetId: s.presetId,
      skipVolume: s.volumePercent != null,
    });
  }
  if (s.volumePercent != null) {
    await settle(1500);
    if (fade) await (await target.fireable())?.fadeInTo(s.volumePercent);
    else await send({ type: "setVolumePercent", percent: s.volumePercent });
  }
}

/** The identity the tick and the catch-up both use for "this firing". */
function instanceKey(d: Date, time: string): string {
  return `${d.toDateString()} ${time}`;
}

export interface CatchUpPick {
  schedule: Schedule;
  /** When it was due — the notification says so, and honesty matters here. */
  dueAt: number;
  instance: string;
}

/**
 * WHICH missed schedule, if any, to offer — pure, so the rules above can be
 * tested exhaustively without a clock, a device or a machine that sleeps.
 *
 * Returns the LATEST eligible miss or null. Latest rather than all: two
 * schedules minutes apart would otherwise recall one preset and then the other
 * seconds later, and the newer instruction is the one the user meant. So the
 * latest counts though it was acted on: one the tick ran after the wake (still
 * inside its minute) or one already offered leaves nothing to offer, never the
 * earlier miss in its place.
 */
export function pickCatchUp(
  schedules: readonly Schedule[],
  opts: { now: number; sleptAt: number | null; fired?: ReadonlyMap<string, string> },
): CatchUpPick | null {
  const { now, sleptAt: slept, fired } = opts;
  if (slept == null) return null;
  let best: CatchUpPick | null = null;
  /** When the latest instance already acted on was due. */
  let actedOn = -Infinity;
  for (const s of schedules) {
    if (!s.enabled || s.action !== "on" || s.days.length === 0) continue;
    const [hh, mm] = s.time.split(":").map(Number);
    if (!Number.isFinite(hh) || !Number.isFinite(mm)) continue;
    // Today and yesterday: with a 10-minute window, yesterday can only matter
    // for a schedule that came due in the last minutes before midnight.
    for (const back of [0, 1]) {
      const d = new Date(now);
      d.setDate(d.getDate() - back);
      d.setHours(hh, mm, 0, 0);
      const dueAt = d.getTime();
      if (!s.days.includes(d.getDay())) continue;
      if (dueAt > now) continue;
      if (now - dueAt > CATCH_UP_WINDOW_MS) continue;
      // Missed DURING the sleep. A miss from before we slept has some other
      // cause (the app was quit, the streamer was offline) and its own fix.
      if (dueAt <= slept) continue;
      const instance = instanceKey(d, s.time);
      if (fired?.get(s.id) === instance) {
        actedOn = Math.max(actedOn, dueAt);
        continue;
      }
      if (!best || dueAt > best.dueAt) best = { schedule: s, dueAt, instance };
    }
  }
  return best && best.dueAt > actedOn ? best : null;
}

/** Record the moment the machine went to sleep (powerMonitor 'suspend'). */
export function noteSuspend(at: number = Date.now()): void {
  sleptAt = at;
}

/**
 * On wake: offer the latest wake-schedule missed during that sleep.
 *
 * NOT gated on settings.notifications — that switch is labelled "Track-change
 * notifications" and hints at exactly that. It means "don't narrate what's
 * playing", not "don't tell me an alarm was missed".
 */
export function catchUpOnResume(dm: DeviceManager): void {
  const slept = sleptAt;
  sleptAt = null; // one offer per sleep, whatever happens below
  if (slept == null) return;

  let waited = 0;
  const attempt = async (): Promise<void> => {
    const now = Date.now();
    const pick = pickCatchUp(getSettings().schedules, { now, sleptAt: slept, fired: lastFired });
    if (!pick) return;
    // Woken inside the schedule's own minute, it isn't missed: the tick runs it on time, as at
    // any minute (music playing or not), and nothing here claims it. Looked at again once the
    // minute is out: run by then, it leaves nothing to offer; not run (the tick came after the
    // minute, or the streamer wasn't back in it), it is a miss like any other.
    const minuteOut = pick.dueAt + 60_000;
    if (now < minuteOut) {
      setTimeout(() => void attempt(), minuteOut - now);
      return;
    }
    // the tick is still reaching its streamer: it runs, or it is a miss once that has failed
    if (reaching.get(pick.schedule.id) === pick.instance) {
      setTimeout(() => void attempt(), RECONNECT_POLL_MS);
      return;
    }
    // the window's streamer waits for the window's reconnect; another is reached on its own
    if (isWindows(dm, pick.schedule) && dm.connectionNow.phase !== "connected") {
      waited += RECONNECT_POLL_MS;
      if (waited > RECONNECT_GRACE_MS) {
        dm.log(
          "warn",
          "schedule",
          `${pick.schedule.streamer?.name ?? "the streamer"} didn't reconnect after the wake: the missed schedule at ${pick.schedule.time} wasn't offered`,
        );
        return;
      }
      setTimeout(() => void attempt(), RECONNECT_POLL_MS);
      return;
    }
    // Claim the instance even though we only OFFER: the Map means "don't act
    // on this firing again", and a second resume must not re-ask. Claimed
    // before the streamer is reached, as the tick claims before it fires:
    // reaching another streamer takes seconds, and a look still waiting from
    // an earlier wake must find it taken in that gap.
    lastFired.set(pick.schedule.id, pick.instance);
    // the checks and the offer read the streamer the schedule names (0.16.0: they read the
    // window's, so a schedule for another room was offered by the window's state and preset)
    const target = await targetOf(dm, pick.schedule);
    if (!target) return;
    // Already listening? Then the offer is noise, and recalling a preset over
    // it would be worse — the state-guard idiom wake-on-intent uses.
    if (target.playing()) return;
    // TWO SURFACES, one state. The notification is the loud one; the Schedules
    // tab is the one that still shows up under Do Not Disturb, or when the
    // banner has been swiped away. Acting on either clears both.
    offered = pick;
    dm.setMissedSchedule({ scheduleId: pick.schedule.id, dueAt: pick.dueAt });
    offerCatchUp(dm, pick, target, !isWindows(dm, pick.schedule));
  };
  setTimeout(() => void attempt(), RECONNECT_POLL_MS);
}

/** The live offer, so the in-app surface and the notification act as one. */
let offered: CatchUpPick | null = null;

/** Take the offer — from the notification, or from the Schedules tab. */
export function runMissedSchedule(dm: DeviceManager): void {
  const pick = offered;
  offered = null;
  dm.setMissedSchedule(null);
  if (!pick) return;
  void fire(dm, pick.schedule).catch((e) =>
    dm.log(
      "warn",
      "schedule",
      `the missed schedule at ${pick.schedule.time} failed: ${errorMessage(e)}`,
    ),
  );
}

/** Let it go. The instance stays claimed, so nothing re-offers it. */
export function dismissMissedSchedule(dm: DeviceManager): void {
  offered = null;
  dm.setMissedSchedule(null);
}

/** The offer itself. Clicking it runs the schedule exactly as the tick would. */
function offerCatchUp(
  dm: DeviceManager,
  pick: CatchUpPick,
  target: ScheduleTarget,
  another: boolean,
): void {
  if (!Notification.isSupported()) return;
  const { schedule: s } = pick;
  const what =
    s.presetId != null ? (target.presetName(s.presetId) ?? `preset ${s.presetId}`) : null;
  // a schedule for another streamer says which, so the offer isn't read as the window's
  const on = another && s.streamer ? ` on ${s.streamer.name}` : "";

  const n = new Notification({
    title: what ? `Missed “${what}”` : "Missed a scheduled start",
    body: `Due at ${s.time}${on}, while your computer was asleep. Start it now?`,
    // Audible on purpose: a silent banner for a missed alarm is a banner you
    // find later, which is the failure this whole feature exists to fix.
    silent: false,
    actions: [{ type: "button", text: "Start now" }],
  });
  // 'click' is the notification body (every platform); 'action' is the macOS
  // button. Either means yes; runMissedSchedule clears the shared offer, so a
  // double-tap — or a tap after the in-app row was used — does nothing twice.
  const run = (): void => runMissedSchedule(dm);
  n.on("click", run);
  n.on("action", run);
  n.show();
}

/** Instances that matched while their streamer couldn't be reached, by schedule id: said in the
 *  log once their minute is out without a firing. */
const waiting = new Map<string, { instance: string; schedule: Schedule; why?: string }>();

/** Instances whose streamer is being reached now, by schedule id: neither run nor missed yet. */
const reaching = new Map<string, string>();

/**
 * A SCHEDULE AT ITS TIME IS CLAIMED ONCE ITS STREAMER ANSWERS (0.20.0). Just after a wake the
 * window's connection still reads as up for some seconds, the one from before the sleep: a schedule
 * claimed then sent its commands into it, and was neither run nor offered. One whose streamer
 * doesn't answer waits for the next tick in its minute, and after a wake is offered like any miss.
 */
async function runAtItsTime(dm: DeviceManager, s: Schedule, instance: string): Promise<void> {
  if (isWindows(dm, s) && !(await dm.answers())) {
    waiting.set(s.id, { instance, schedule: s });
    return;
  }
  const got = await reach(dm, s);
  if (typeof got === "string") {
    waiting.set(s.id, { instance, schedule: s, why: got });
    return;
  }
  lastFired.set(s.id, instance);
  return fire(dm, s, got);
}

export function startScheduler(dm: DeviceManager): void {
  const check = (): void => {
    const now = new Date();
    const time = hhmm(now);
    const day = now.getDay();
    // a schedule that waited for its streamer all through its minute didn't run (one claimed
    // meanwhile was acted on: fired later in its minute, or offered after a wake)
    for (const [id, w] of waiting) {
      const itsMinute = comesAt(now, w.schedule.time) === time;
      if (itsMinute && w.instance === instanceKey(now, w.schedule.time)) continue;
      if (reaching.get(id) === w.instance) continue;
      waiting.delete(id);
      if (lastFired.get(id) === w.instance) continue;
      dm.log(
        "warn",
        "schedule",
        w.why ??
          `${w.schedule.streamer?.name ?? "the streamer"} wasn't connected: the schedule at ${w.schedule.time} didn't run`,
      );
    }
    for (const s of getSettings().schedules) {
      if (!s.enabled || comesAt(now, s.time) !== time || !s.days.includes(day)) continue;
      const instance = instanceKey(now, s.time);
      if (lastFired.get(s.id) === instance || reaching.get(s.id) === instance) continue;
      // one that names no other streamer waits for the window's connection, as always; one that
      // does is reached on its own (reach)
      if (isWindows(dm, s) && dm.connectionNow.phase !== "connected") {
        waiting.set(s.id, { instance, schedule: s });
        continue;
      }
      reaching.set(s.id, instance);
      // commands throw on a half-dead socket — a missed schedule is a log
      // line, never an unhandled rejection
      void runAtItsTime(dm, s, instance)
        .catch((e) =>
          dm.log("warn", "schedule", `the schedule at ${s.time} failed: ${errorMessage(e)}`),
        )
        .finally(() => reaching.delete(s.id));
    }
  };
  setInterval(check, TICK_MS);
  // Startup check shortly after launch — late enough for the reconnect.
  setTimeout(check, 3_000);
}
