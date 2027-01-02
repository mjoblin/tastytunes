// Orchestrates discovery, the SMOIP socket, command dispatch, and the push relay
// to renderer windows. Mirrors PunyTunes' StreamMagicManager, translated to Node.

import { webContents, type WebContents } from "electron";
import { type PushMessage, type Snapshot, type StreamerCommand } from "@shared/ipc";
import type { StartedStation } from "@shared/playingHeart";
import {
  type ConnectionState,
  type DiscoveredDevice,
  type FrameEntry,
  type LogEntry,
  type McpStatus,
  type MediaIndexStatus,
  type MediaServerInfo,
  type MissedSchedule,
  type SleepTimer,
  FRAME_RING_SIZE,
  LOG_RING_SIZE,
} from "@shared/model";
import {
  type ContentRef,
  type KnownDevice,
  type PlaylistActivation,
  type PlaylistItem,
  type QueueRestoreResult,
  KNOWN_DEVICES_MAX,
  bookAfterConnect,
  bookAfterSweep,
  RECONNECT_GRACE_MS,
  type HeldState,
  savedSlotFacts,
} from "@shared/model";
import { queueContentHash } from "@shared/smoip";
import type {
  PresetItem,
  Presets,
  QueueInfo,
  QueueList,
  SmoipFrame,
  SystemInfo,
  SystemPower,
  SystemDisplay,
  SystemDisplaySpec,
  SystemPowerSpec,
  SystemSources,
  ZoneAudio,
  ZoneAudioSpec,
  ZoneNowPlaying,
  ZonePlayState,
  ZonePosition,
  ZoneState,
} from "@shared/smoip";
import type { DiagnosticsFacts } from "../app/diagnosticsText";
import { discoverStreamers, type Sweep } from "./discovery";
import { loweredTo } from "@shared/volumeCeiling";
import { SmoipSocket } from "./smoipSocket";
import {
  applyFrame,
  emptyCache,
  litFromCache,
  presetVolumeFor,
  PresetVolumeAfterRecall,
  type RecallsNow,
  type StreamerCache,
} from "./streamerCache";
import { isInputPreset, isStationPreset } from "@shared/litPresets";
import * as smoipHttp from "./smoipHttp";
import { getSettings, updateSettings } from "../data/persist";
import { getRecents } from "../data/recents";
import { decorateRecents, passingCovers } from "../lookups/recentArt";
import { artHostTrust, holdPicture } from "../lookups/artFetch";
import { listeningRecord } from "../data/listeningRecord";
import { getFavorites } from "../data/favorites";
import {
  logoFill,
  logoOfFrom,
  playStateWithLogo,
  presetsWithLogos,
  reportedWithLogos,
  renamedLogo,
  withLogo,
  type LogoOf,
} from "./stationLogos";
import { getPlaylists } from "../data/playlists";
import { QueueOps } from "./queueOps";
import { Collections } from "./collections";
import { type CommandConnection, openAgain, sendCommand, writesAnything } from "./commandPath";
import { SleepCountdown } from "./sleepCountdown";
import { PlayheadWatch } from "./playheadWatch";
import { TrackNotifier } from "./trackNotifier";
import { VolumeFader } from "./volumeFader";
import { LogRepeats } from "./logRepeats";
import { heldFor, heldFrom, saveHeld } from "./heldState";
import type { ResolvedContent } from "../media/resolveContent";
import { scrobbler } from "../lookups/scrobbler";
import { getNetRequests } from "../netlog";
import { errorMessage } from "@shared/guards";
import { queueAdd } from "../media/upnpBrowser";
import { demoHost, stopDemoStreamer } from "../servers/demoStreamer";
import type { AppSettings, MediaQueueAction } from "@shared/model";
import { isAnotherStreamer, streamerHost } from "@shared/streamerHost";
import {
  type SlotMaps,
  dropSlotFacts,
  healPresetVolumes,
  healSchedules,
  moveSlotFacts,
  renamedSlotFacts,
  slotsAfterMove,
} from "./presetSlots";
import { reorderPresets } from "./presetReorder";
import { EDIT_STANDS_MS, PresetsExpected } from "./presetsExpected";
import { RecallWatch, recallSignature, recallsWhatPlays } from "./recallWatch";
import { commandAsksForMusic, queueWritePlays } from "./playAsked";
import { checkDocument, checkFrame } from "./frameCheck";
import { appLog } from "../app/appLog";

/** How long a repeated log line is counted rather than written again (DeviceManager.log). */
const REPEAT_WINDOW_MS = 10 * 60_000;

export class DeviceManager {
  private socket: SmoipSocket | null = null;
  private connection: ConnectionState = { phase: "idle" };
  private devices: DiscoveredDevice[] = [];
  private discovering = false;
  private cache: StreamerCache = emptyCache();
  private frames: FrameEntry[] = [];
  private logs: LogEntry[] = [];
  private lastHealthCheckAt = 0;
  private lastSourceId: string | null = null;
  private queuePresetsTimer: NodeJS.Timeout | null = null;
  /** The app's own preset writes still out (presetWrite), and the last of them, which the next one
   *  and a recall wait for. */
  private presetWrites = 0;
  private presetTurn: Promise<unknown> = Promise.resolve();
  /** The presets as the streamer last listed them, and the app's edits it doesn't show yet: the
   *  cache holds the two together (showPresets). */
  private presetsHeard: Presets | null = null;
  /** A reorder is part way through its moves. */
  private presetsMoving = false;
  private readonly presetsExpected = new PresetsExpected();
  /** The host connect() was asked to remember, stamped as lastHost once it connects. */
  private remembering: string | null = null;
  /** The wire's notes already logged on this connection (wireNote). */
  private wireNoted = new Set<string>();
  /** Connected to the in-process demo device (labels the connection in the UI). */
  private demo = false;
  /** See Snapshot.lastRecalledPresetId — in-app recalls only, content-checked by consumers. */
  private lastRecalledPresetId: number | null = null;
  /** Presets whose last recall came to nothing, until recalled again: the windows' deadPresets,
   *  kept here too for another screen's presets (app/display, shared/litPresets). */
  private deadPresets: number[] = [];
  /** The streamer they are presets of. */
  private deadPresetsOn: string | null = null;
  private mcpStatus: McpStatus = { running: false, url: null, error: null };
  private missedSchedule: MissedSchedule | null = null;
  private mediaIndexStatuses: MediaIndexStatus[] = [];
  /**
   * When the current connection FIRST failed (null = never / healthy).
   * The socket oscillates connecting ↔ disconnected while it retries, so this
   * stamps the start of the whole outage, not the latest attempt. Past
   * RECONNECT_GRACE_MS the outage counts as STRANDED: the device is treated
   * as gone (eco standby never comes back on its own) and the sweep's
   * single-candidate courtesy may switch to the one streamer that IS alive.
   * Cleared on connect success, on a new manual target, and on deliberate
   * disconnect — a user who chose to disconnect asked for silence, not a
   * search party.
   */
  private disconnectedSince: number | null = null;
  /** The streamer connect() is after, by udn: the one last seen at that address, then the one that
   *  answered there. Null when nobody has said, and for the demo. */
  private wantedUdn: string | null = null;
  /** Whether someone has just asked for this address: whatever answers there is what they asked
   *  for. Not so for the app's own launch, nor for a reconnect (/system/info). */
  private addressAsked = false;
  /** What the last finished search heard (Copy diagnostics, app/diagnosticsText). */
  private sweep: Sweep | null = null;
  /** The periodic sweep that runs while not connected — see ensureRediscover. */
  private rediscoverTimer: NodeJS.Timeout | null = null;

  // ------------------------------------------------------------------ lifecycle

  /** Reconnect to the last-used streamer immediately; discover in parallel. */
  async startup(): Promise<void> {
    const { lastHost } = getSettings();
    if (lastHost) {
      this.connect(lastHost);
      this.addressAsked = false;
    }
    // Arm the not-connected sweep even when there is no lastHost to chase —
    // connect() is what normally starts it, and a first run never calls it.
    this.ensureRediscover();
    await this.discover();
  }

  async discover(): Promise<DiscoveredDevice[]> {
    if (this.discovering) return this.devices;
    this.discovering = true;
    this.pushDevices();
    try {
      this.sweep = await discoverStreamers();
      this.devices = this.sweep.streamers;
      this.log("info", "discovery", `found ${this.devices.length} streamer(s)`, { counted: true });
    } catch (err) {
      this.log("error", "discovery", `discovery failed: ${(err as Error).message}`);
    } finally {
      this.discovering = false;
      this.pushDevices();
    }
    // A sweep that SEES a remembered streamer refreshes its entry — the
    // address is a hint, the UDN is the identity, so a DHCP reassignment
    // self-heals here without a connect.
    this.refreshKnownFromSweep();
    // Never-connected + idle + something found -> just connect. Lives here
    // (not only in startup) so the connect gate's auto-retry sweeps get the
    // same courtesy — a streamer that boots a minute after the app does is
    // picked up hands-free on a first run.
    if (!getSettings().lastHost && this.connection.phase === "idle" && this.devices.length > 0) {
      this.connect(this.devices[0].host);
    } else {
      // The STRANDED courtesy (a multi-streamer household on eco standby):
      // the current target has been gone past the grace — eco standby powers
      // its network off, so it is not coming back on its own — and the sweep
      // finds exactly ONE streamer that isn't it. Connecting to the only
      // streamer alive is the better default; two or more candidates are a
      // choice, so they get listed, never guessed at. The same streamer at another address (the
      // router gave it a new one) is no guess, however many answer: it is followed (0.20.0).
      const failingHost =
        this.connection.phase === "connecting" || this.connection.phase === "disconnected"
          ? this.connection.host
          : null;
      const stranded =
        this.disconnectedSince != null && Date.now() - this.disconnectedSince >= RECONNECT_GRACE_MS;
      const gone = `${failingHost} has been gone ${Math.round((Date.now() - (this.disconnectedSince ?? 0)) / 1000)}s`;
      const itself = this.devices.filter((d) => d.udn && d.udn === this.wantedUdn);
      const moved = itself.some((d) => d.host === failingHost) ? undefined : itself[0];
      if (stranded && failingHost != null && moved) {
        this.log(
          "info",
          "discovery",
          `${gone}: ${moved.friendlyName} is at ${moved.host} now, following it there`,
        );
        this.connect(moved.host);
      } else if (
        stranded &&
        failingHost != null &&
        this.devices.length === 1 &&
        this.devices[0].host !== failingHost
      ) {
        this.log(
          "info",
          "discovery",
          `${gone} — switching to ${this.devices[0].friendlyName} (${this.devices[0].host}), the one streamer answering`,
        );
        this.connect(this.devices[0].host);
      }
    }
    return this.devices;
  }

  /**
   * Keep sweeping while not connected, so a streamer that powers on later is
   * noticed without anyone clicking anything — the manager owns this (not the
   * connect gate) because the gate only sweeps while mounted and visible,
   * which is exactly what stranded a multi-streamer household. Idle after a
   * deliberate disconnect still sweeps (the gate lists what it finds) but
   * auto-connects nowhere: both courtesies carry their own guards.
   */
  private ensureRediscover(): void {
    if (this.connection.phase === "connected") {
      if (this.rediscoverTimer) {
        clearInterval(this.rediscoverTimer);
        this.rediscoverTimer = null;
      }
      return;
    }
    if (this.rediscoverTimer) return;
    this.rediscoverTimer = setInterval(() => void this.discover(), 10_000);
    this.rediscoverTimer.unref?.();
  }

  /** Every address the app knows a streamer at: seen now, or remembered. */
  streamerHosts(): string[] {
    return [...this.devices, ...getSettings().knownDevices].map((d) => d.host);
  }

  /** The streamer that answered is the one this connection is for, and is remembered here. */
  private settleOn(info: SystemInfo): void {
    if (!info.udn || !this.socket) return;
    this.addressAsked = false;
    this.wantedUdn = info.udn;
    this.rememberDevice({
      udn: info.udn,
      host: this.socket.host,
      friendlyName: info.name ?? info.model ?? this.socket.host,
      model: info.model ?? "",
    });
  }

  /**
   * ANOTHER STREAMER ANSWERS WHERE THE LAST ONE WAS (0.20.0). The router gave its address to another
   * while the app was closed, or the connection down, and the window opened on that one, everything
   * sent to it. The network is searched for the one meant, and it is followed to where it is now;
   * with it nowhere, the one that answers is the streamer.
   */
  private async lookElsewhere(
    socket: SmoipSocket,
    wanted: string,
    info: SystemInfo,
  ): Promise<void> {
    const name = getSettings().knownDevices.find((d) => d.udn === wanted)?.friendlyName ?? wanted;
    this.log("info", "discovery", `${socket.host} is another streamer now, looking for ${name}`);
    const sought = (): DiscoveredDevice | undefined =>
      this.devices.find((d) => !isAnotherStreamer(d.udn, wanted) && d.host !== socket.host);
    if (!sought()) await this.discover();
    if (this.socket !== socket) return;
    const at = sought();
    if (!at) return this.settleOn(info);
    this.log("info", "discovery", `${name} is at ${at.host} now, following it there`);
    this.connect(at.host);
  }

  /** Upsert one streamer into the device book: newest-first, UDN-keyed, LRU-capped. */
  private rememberDevice(dev: Omit<KnownDevice, "lastSeenAt">): void {
    if (!dev.udn) return; // identity or nothing — a host alone can't be remembered safely
    const next = bookAfterConnect(getSettings().knownDevices, dev, Date.now());
    if (!next) return; // already first and unchanged: no write, no push
    const knownDevices = next.slice(0, KNOWN_DEVICES_MAX);
    this.push({ kind: "settings", settings: updateSettings({ knownDevices }) });
  }

  /** A sweep that sees a known streamer refreshes its entry in place; it writes the settings only
   *  when an address, name or model changed, or the entry's time is an hour old. */
  private refreshKnownFromSweep(): void {
    const knownDevices = bookAfterSweep(getSettings().knownDevices, this.devices, Date.now());
    if (knownDevices) this.push({ kind: "settings", settings: updateSettings({ knownDevices }) });
  }

  // one clock for a recall that loaded nothing (0.15.0): every recall the app sends is watched
  // here; the record and the windows hear the answer
  private readonly recallWatch = new RecallWatch({
    // what a recall changes in the play state, never the queue list a wake re-reads (recallWatch)
    signature: () => recallSignature(this.cache.playState),
    awake: () => this.cache.systemPower == null || this.cache.systemPower.power === "ON",
    onDead: (id) => {
      listeningRecord.recallCameToNothing(id);
      if (!this.deadPresets.includes(id)) this.deadPresets = [...this.deadPresets, id];
      this.deadPresetsOn = this.socket?.host ?? null;
      this.push({ kind: "presetRecallDead", id });
    },
  });
  // a recall's own level, sent once the recall lands (device/streamerCache)
  private readonly presetLevel = new PresetVolumeAfterRecall({
    signature: () => recallSignature(this.cache.playState),
    apply: (percent) => this.fire({ type: "setVolumePercent", percent }),
  });

  connect(address: string, opts?: { remember?: boolean; demo?: boolean }): void {
    const host = streamerHost(address);
    this.recallWatch.cancel();
    this.presetLevel.cancel();
    // Leaving the demo for a real device shuts the demo server down (0.15.0: here, so no caller
    // has to remember it; an agent's connect_device left it running)
    if (demoHost() && host !== demoHost()) stopDemoStreamer();
    // Renderer surfaces label the connection ("built-in demo") off this flag.
    this.demo = opts?.demo === true;
    // A recall remembered from one device means nothing on another.
    this.setRecalledPreset(null);
    // nor does a preset that loaded nothing there: another streamer's preset in its slot wore the
    // mark, and its lamp stayed dark while it played
    if (this.deadPresetsOn !== host)
      for (const id of this.deadPresets.splice(0)) this.push({ kind: "presetDeadCleared", id });
    // A timer armed for one device must never act on another, nor a fade one began (0.16.0-rc.8:
    // a schedule's fade-in went on writing its steps to the streamer switched to)
    if (this.socket && this.socket.host !== host) {
      if (this.sleeper.current) this.setSleep(null);
      // the level the fade was on its way to goes out first: a schedule's fade-in cut short here
      // left that streamer playing on, near silent
      this.fader.finish();
      // and what it played from is not what another streamer plays from
      listeningRecord.endContext();
    }
    this.socket?.close();
    this.cache = emptyCache();
    this.presetsHeard = null;
    this.presetsExpected.clear();
    // what one streamer was doing is no offer for another's standby (0.20.0)
    this.live = null;
    this.liveKey = null;
    // nor is a wake under way on one a wake of the other: the next intent there starts its own
    if (this.wakePromise) {
      this.wakePromise = null;
      this.push({ kind: "waking", waking: false });
    }
    this.trackNotifier.reset();
    this.lastSourceId = null;
    this.wireNoted.clear();
    // The demo device passes remember:false — its ephemeral loopback port
    // must never become the reconnect target of the next launch. Remembered once it CONNECTS
    // (onConnected below), never on the attempt: a mistyped address would otherwise be what the
    // next launch tries, in place of the streamer that worked.
    this.remembering = opts?.remember !== false ? host : null;
    // A new target is a fresh benefit of the doubt.
    this.disconnectedSince = null;
    const seen = [...this.devices, ...getSettings().knownDevices].find((d) => d.host === host);
    this.wantedUdn = (!this.demo && seen?.udn) || null;
    this.addressAsked = true;

    // Callbacks from a replaced socket must be ignored: its async close event
    // would otherwise stomp the new connection's state.
    const isCurrent = (socket: SmoipSocket): boolean => this.socket === socket;

    const socket: SmoipSocket = new SmoipSocket(host, {
      onFrame: (frame) => {
        if (isCurrent(socket)) this.handleFrame(frame);
      },
      onOutgoing: (frame) => {
        if (isCurrent(socket)) this.recordFrame("out", frame);
      },
      onConnecting: (attempt) => {
        if (isCurrent(socket)) this.setConnection({ phase: "connecting", host, attempt });
      },
      onConnected: () => {
        if (isCurrent(socket)) {
          this.disconnectedSince = null;
          if (this.remembering === host) {
            this.push({ kind: "settings", settings: updateSettings({ lastHost: host }) });
          }
          this.setConnection({ phase: "connected", host });
          // Capability probes — refreshed every (re)connect. The /spec
          // endpoints aren't proven over the WS, so they ride HTTP like presets.
          void this.probeAudioSpec(socket);
          void this.probeSystemSpecs(socket);
        }
      },
      onDisconnected: (reason, reconnecting) => {
        if (isCurrent(socket)) {
          // Stamp the START of the outage — the socket oscillates
          // connecting ↔ disconnected while retrying, and the stranded
          // clock must measure the whole silence, not the latest attempt.
          if (reconnecting && this.disconnectedSince == null) this.disconnectedSince = Date.now();
          this.setConnection({ phase: "disconnected", host, reason, reconnecting });
        }
      },
      onLog: (level, text) => {
        // the socket's error repeats on every retry through an outage: counted (logRepeats)
        if (isCurrent(socket))
          this.log(level, "socket", text, { counted: text.startsWith("websocket error") });
      },
    });
    this.socket = socket;
    socket.connect();
  }

  disconnect(): void {
    this.remembering = null;
    this.recallWatch.cancel();
    this.presetLevel.cancel();
    if (this.sleeper.current) this.setSleep(null);
    // nor a fade left writing to a streamer let go (as connect() ends one on a switch)
    this.fader.finish();
    listeningRecord.endContext();
    this.socket?.close();
    this.socket = null;
    this.cache = emptyCache();
    this.presetsHeard = null;
    this.presetsExpected.clear();
    this.demo = false;
    this.setRecalledPreset(null);
    // Deliberate — no outage clock, no stranded courtesy.
    this.disconnectedSince = null;
    this.setConnection({ phase: "idle" });
    stopDemoStreamer();
  }

  /**
   * Put a media server's container or track on the streamer's queue (0.15.0: one home for the
   * wake every caller had to remember, which the agents' album resume once forgot). A play is a wake
   * intent: queue writes to a standby streamer land on deaf ears (probed 2026-07-23).
   */
  async queueAdd(
    serverUdn: string,
    objectId: string,
    action: MediaQueueAction,
    playFromId?: string,
    opts?: { confirmLarge?: boolean },
  ): Promise<void> {
    // something else asked to play: a recall's level no longer belongs (device/streamerCache)
    if (queueWritePlays(action)) {
      this.onMusicAsked?.();
      this.presetLevel.cancel();
    }
    const asked = this.socket?.host;
    // a playlist still loading would add the rest of itself to the queue this one makes
    if (action === "REPLACE") await this.queueOps.overtake();
    await this.ensureAwake();
    const conn = this.connection;
    if (conn.phase !== "connected") throw new Error("not connected to a streamer");
    // switched while it woke: asked of that streamer, never of this one
    if (conn.host !== asked) throw new Error("switched to another streamer before it could play");
    await queueAdd(conn.host, serverUdn, objectId, action, playFromId, opts);
  }

  /** Rate-limited liveness probe, run on window focus and system resume. */
  healthCheck(): void {
    const now = Date.now();
    if (now - this.lastHealthCheckAt < 5000) return;
    this.lastHealthCheckAt = now;
    void this.socket?.healthCheck();
  }

  /** Whether the streamer answers now, where "connected" can be the connection from before the
   *  computer slept: asked unless it spoke in the last seconds, and one found dead is dropped and
   *  connected again (SmoipSocket.healthCheck). */
  answers(): Promise<boolean> {
    return this.socket?.healthCheck() ?? Promise.resolve(false);
  }

  shutdown(): void {
    // the counts still running are written before the app goes
    this.repeats.flush(Date.now());
    this.fader.finish();
    this.sleeper.stop();
    this.socket?.close();
    this.socket = null;
  }

  // ---------------------------------------------------------------- volume fade

  /** The volume fade (sleep fade-out, schedule fade-in), pre-amp mode only; see volumeFader.ts. */
  private readonly fader = new VolumeFader({
    level: () => this.preAmpVolume(),
    asleep: () => this.cache.systemPower != null && this.cache.systemPower.power !== "ON",
    write: (percent) => this.command({ type: "setVolumePercent", percent }),
    connected: () => this.connection.phase === "connected",
    log: (text) => this.log("info", "sleep", text),
  });

  // this connection to the shared command rules (device/commandPath): its socket, its wake with
  // the asked thing named, its wait for the same socket after it, and its words for a refusal
  private readonly path: CommandConnection = {
    cache: () => this.cache,
    socket: () => this.socket,
    fader: this.fader,
    presetLevel: this.presetLevel,
    ensureAwake: (cmd) => this.ensureAwake(this.askedBy(cmd)),
    socketBack: (socket) => openAgain(socket, () => this.socket === socket),
    refuse: (cmd, why) => {
      if (why === "no connection") {
        this.log("warn", "command", `ignored ${cmd.type} — not connected`);
        return null;
      }
      if (why === "not open") {
        this.log("warn", "command", `dropped ${cmd.type} — socket not open`);
        return new Error(`streamer socket not open (${cmd.type})`);
      }
      this.log("warn", "command", `dropped ${cmd.type} — socket not open after the wake`);
      return new Error(`streamer socket not open after the wake (${cmd.type})`);
    },
  };

  /** Current pre-amp level, or null when the device is in control-bus mode (no fades there). */
  preAmpVolume(): number | null {
    return this.cache.zoneState?.volume_percent ?? null;
  }

  /** A wake schedule's fade-in: ramp from the pre-set low level up to `target`. */
  fadeInTo(target: number): Promise<void> {
    return this.fader.fadeInTo(target);
  }

  // ---------------------------------------------------------------- sleep timer

  /** The sleep timer, in main so it survives the window closing; see sleepCountdown.ts. */
  private readonly sleeper = new SleepCountdown({
    fader: this.fader,
    connected: () => this.connection.phase === "connected",
    command: (cmd) => this.command(cmd),
    push: (msg) => this.push(msg),
    log: (text) => this.log("info", "sleep", text),
  });

  /** A track on repeat, told from its playhead (device/playheadWatch). */
  private readonly playhead = new PlayheadWatch();

  /** Arm or clear the sleep timer. */
  setSleep(sleep: SleepTimer | null): void {
    this.sleeper.setSleep(sleep);
  }

  /** The sleep timer as armed, read without a snapshot. */
  get sleepNow(): SleepTimer | null {
    return this.sleeper.current;
  }

  /** The computer is going to sleep (its timer asks for how long, at the wake). */
  suspended(): void {
    this.sleeper.suspended();
  }

  /** The computer woke: a countdown that came due meanwhile (device/sleepCountdown). */
  checkSleepTimer(): void {
    this.sleeper.checkSleepTimer();
  }

  // ------------------------------------------------------------------- commands

  private wakePromise: Promise<void> | null = null;
  /** The live copy of what the streamer is doing (see HeldState and noteHeld). */
  private live: HeldState | null = null;
  private liveKey: string | null = null;

  /** What a wake-on-intent asks for, by name, when its verb names it: the preset's name (from
   *  the cached list) or the station's. The renderer's wake hold reads it to tell the asked
   *  thing's arrival from the device re-announcing what it held through standby. */
  private askedBy(cmd: StreamerCommand): string | null {
    if (cmd.type === "recallPreset")
      return this.cache.presets?.presets?.find((p) => p.id === cmd.presetId)?.name ?? null;
    if (cmd.type === "streamRadio") return cmd.name || null;
    return null;
  }

  /**
   * Wake-on-intent: bring a NETWORK-standby streamer to ON and wait for the
   * zone to be usable. Single-flight — concurrent intents share one wake.
   * FIRMWARE TRUTH (live-probed 2026-07-23): play verbs do NOT auto-wake;
   * standby refuses them with code 114, so the app must sequence ON → act.
   * The 2.5s settle is the scheduler's proven runway before recalls.
   */
  async ensureAwake(asked: string | null = null): Promise<void> {
    if (this.cache.systemPower == null || this.cache.systemPower.power === "ON") return;
    if (this.wakePromise) return this.wakePromise;
    let wake: Promise<void> | null = null;
    wake = (async () => {
      this.push({ kind: "waking", waking: true, asked });
      try {
        await this.command({ type: "power", power: "ON" });
        // Event-driven readiness: the power push flips the cache; the timed
        // fallback covers a lost push. Then the settle for the zone/source.
        const deadline = Date.now() + 8000;
        while (this.cache.systemPower?.power !== "ON" && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 200));
        }
        await new Promise((r) => setTimeout(r, 2500));
      } finally {
        // one left behind by a switch ends unsaid: another streamer's wake may be running (0.20.0)
        if (this.wakePromise === wake) {
          this.push({ kind: "waking", waking: false });
          this.wakePromise = null;
        }
      }
    })();
    this.wakePromise = wake;
    return wake;
  }

  /** A passing cover (AirPlay, a cast) asked for once, the moment its address arrives, and held
   *  for every surface that draws it: the window's thumbnails, the macOS tile, each second
   *  screen, the log's copy (lookups/artFetch holdPicture). */
  private holdCovers(): void {
    const host = this.connection.phase === "connected" ? this.connection.host : null;
    const urls = passingCovers(this.cache.playState ?? null, this.cache.nowPlaying ?? null, host);
    for (const url of urls) holdPicture(url, artHostTrust(host));
  }

  /** Keeps the live copy of what the streamer is doing (see HeldState), saved whenever what
   *  it is doing changes (a track, a station, a source), so a standby the app never saw (it
   *  was closed first) still has an offer; the position is saved at the standby itself. */
  private noteHeld(): void {
    const h = heldFrom({
      streamer: this.cache.systemInfo?.udn ?? null,
      power: this.cache.systemPower?.power ?? null,
      playState: this.streamerNow.playState,
      nowPlaying: this.cache.nowPlaying ?? null,
      zoneState: this.cache.zoneState ?? null,
      sources: this.cache.sources ?? null,
      position: this.cache.position?.position ?? null,
      via: listeningRecord.currentVia(),
      now: Date.now(),
    });
    if (!h) return;
    this.live = h;
    const key = [h.streamer, h.kind, h.sourceId, h.queueId, h.title].join("|");
    if (key === this.liveKey) return;
    this.liveKey = key;
    saveHeld(h, !this.demo);
  }

  /** The streamer went to sleep: what it was doing, with the latest position, is the offer. */
  private holdAtStandby(): void {
    if (!this.live) return;
    saveHeld(this.live, !this.demo);
    this.push({ kind: "held", held: this.live });
  }

  /**
   * RESUME PUTS THE STREAMER BACK AS IT WAS (0.10.0; see HeldState). Wake
   * it, come back on the held source if it woke on another (a TV on HDMI pulls it onto ARC),
   * and for a queue track play the same entry and seek to where it was: the Evo keeps the
   * entry through standby but not the position (live-probed 2026-10-06), so the position is
   * the app's. Nothing is added to the queue, and a preset is never recalled again (that
   * would start its first track). A station reconnects by itself and is only asked when it
   * waits; a streaming service or an input needs nothing but its source (AirPlay comes back
   * with no track: the session lived on the phone).
   */
  private async resumeHeld(socket: SmoipSocket): Promise<void> {
    const held = heldFor(this.cache.systemInfo?.udn ?? null);
    if (!held) throw new Error("nothing to resume");
    await this.ensureAwake();
    const until = async (ok: () => boolean, ms: number): Promise<boolean> => {
      const end = Date.now() + ms;
      while (!ok() && Date.now() < end) await new Promise((r) => setTimeout(r, 150));
      return ok();
    };
    if (this.cache.zoneState?.source !== held.sourceId) {
      socket.send("/zone/state", { source: held.sourceId });
      await until(() => this.cache.zoneState?.source === held.sourceId, 5000);
    }
    if (held.kind === "radio") {
      await until(
        () => !["ready", "stop", "pause"].includes(this.cache.playState?.state ?? ""),
        3000,
      );
      const st = this.cache.playState?.state;
      if (st === "ready" || st === "stop" || st === "pause")
        socket.send("/zone/play_control", { action: "play" });
      return;
    }
    if (held.kind !== "queue" || held.queueId == null) return;
    // the queue changed while it slept (another controller): play what the streamer holds
    if (!(this.cache.queue?.items ?? []).some((i) => i.id === held.queueId)) {
      socket.send("/zone/play_control", { action: "play" });
      return;
    }
    if (this.cache.playState?.queue_id === held.queueId)
      socket.send("/zone/play_control", { action: "play" });
    else socket.send("/zone/play_control", { queue_id: held.queueId });
    const at = Math.round(held.position ?? 0);
    if (at < 5 || (held.duration != null && at > held.duration - 5)) return;
    const playing = await until(
      () =>
        this.cache.playState?.state === "play" && this.cache.playState.queue_id === held.queueId,
      8000,
    );
    if (playing) socket.send("/zone/play_control", { position: at });
  }

  /**
   * A command nobody waits for: a menu item, a media key, a timer. command()
   * throws when the socket is not open (a media key pressed while
   * disconnected), and a rejection with nobody to catch it is lost, so the
   * failure goes to the log instead.
   */
  fire(cmd: StreamerCommand): void {
    this.command(cmd).catch((e: unknown) =>
      this.log("warn", "command", `${cmd.type} did not go out: ${errorMessage(e)}`),
    );
  }

  /** Whether a command would send the streamer anything now: a step up at the volume limit sends
   *  nothing, and a second screen is told so rather than "done" (app/display). */
  writesAnything(cmd: StreamerCommand): boolean {
    return writesAnything(cmd, this.cache);
  }

  /** A rejection main never caught, kept in the log where the diagnostics show it. */
  logUnhandled(reason: unknown, what = "unhandled rejection"): void {
    this.log("error", "main", `${what}: ${errorMessage(reason)}`);
  }

  async command(cmd: StreamerCommand): Promise<void> {
    if (commandAsksForMusic(cmd, this.cache.playState?.state)) this.onMusicAsked?.();
    // the shared rules (device/commandPath): the fade take-over, the open socket, the wake first
    // and the wait after it, the plain writes; what comes back is this connection's own verb
    const socket = await sendCommand(this.path, cmd);
    if (!socket) return;
    const host = socket.host;
    // what is not a plain socket write (commandFrames answers null for these)
    switch (cmd.type) {
      case "resumeHeld":
        return this.resumeHeld(socket);
      case "recallPreset": {
        // a move or a save still on its way goes first: the slots are the ones after it
        if (this.presetWrites > 0) await this.presetTurn;
        // a playlist still loading would add the rest of itself to the queue the preset loads
        const asked = this.cache.presets?.presets?.find((p) => p.id === cmd.presetId);
        if (asked == null || !(isStationPreset(asked) || isInputPreset(asked)))
          await this.queueOps.overtake();
        // a recall of what already plays rightly changes nothing: its lamp says so, the caller's
        // or main's own for every caller (read before this recall becomes the last), and the
        // app's own last recall still playing says so too
        const lit = cmd.alreadyPlaying === true || this.litPresetsNow().has(cmd.presetId);
        // never a recall that came to nothing: what plays is what played before it (recallWatch)
        const already = recallsWhatPlays(
          lit,
          this.lastRecalledPresetId,
          cmd.presetId,
          this.cache.playState?.state === "play",
          this.deadPresets.includes(cmd.presetId),
        );
        // recalled again, it is given another chance, AND SAID AT ONCE, before the recall's own
        // push: the windows cleared only their own click's mark and a second screen heard it with
        // the next unrelated update, so a mark from an earlier try stood over this one
        if (this.deadPresets.includes(cmd.presetId)) {
          this.deadPresets = this.deadPresets.filter((x) => x !== cmd.presetId);
          this.push({ kind: "presetDeadCleared", id: cmd.presetId });
        }
        this.setRecalledPreset(cmd.presetId);
        const udn = this.cache.systemInfo?.udn ?? null;
        const preset = this.cache.presets?.presets?.find((p) => p.id === cmd.presetId) ?? null;
        const name = preset?.name ?? null;
        // an input's preset plays nothing the record could name, so it opens no context, which
        // would otherwise wait unbound and claim the next album started from the Library
        if (!(preset && isInputPreset(preset)))
          listeningRecord.openContext({ kind: "preset", id: cmd.presetId, name, streamer: udn });
        socket.send("/zone/recall_preset", { preset: cmd.presetId });
        // every recall, while the cache still holds what played as it went (the streamer's answer
        // comes on a later frame), as the watch below notes it; lit by its lamp, never the guess
        // from the last recall, which another app's play since would pass
        this.onRecallSent?.(cmd.presetId, lit, preset != null && isStationPreset(preset));
        this.recallWatch.recalled(cmd.presetId, already);
        // Feature 10: the preset's local volume override rides along on every recall through the
        // app, once the recall lands, unless the caller (a schedule with its own volume) opts out.
        // A new connection lets it go, so a level never reaches another streamer.
        this.presetLevel.recalled(
          cmd.skipVolume ? null : presetVolumeFor(udn, cmd.presetId, name),
          already,
        );
        // The device updates is_playing internally but doesn't reliably push
        // /presets/list (vibin's observation, esp. for UPnP presets). Refetch
        // once quickly (radio) and once late (album recalls switch source and
        // load a queue first); source- and queue-change refetches fire between.
        for (const delay of [800, 2800]) {
          setTimeout(() => void this.refreshPresets(socket), delay);
        }
        return;
      }
      case "queueDelete":
        return smoipHttp.queueDelete(host, cmd.id);
      case "queueClear":
        // a playlist still loading would fill it again
        await this.queueOps.overtake();
        listeningRecord.endContext();
        return smoipHttp.queueClear(host);
      case "queueMove":
        return smoipHttp.queueMove(host, cmd.id, cmd.from, cmd.to);
      case "presetDelete":
        return this.presetWrite(
          socket,
          () => smoipHttp.presetDelete(host, cmd.presetId),
          () => {
            this.saveSlotFacts(
              dropSlotFacts(this.cache.systemInfo?.udn, cmd.presetId, getSettings()),
            );
          },
          (list) => this.presetsExpected.deleted(list, cmd.presetId),
        );
      case "presetRename": {
        const was = this.cache.presets?.presets?.find((p) => p.id === cmd.slot)?.name;
        return this.presetWrite(
          socket,
          () => smoipHttp.presetRename(host, cmd.slot, cmd.name),
          () => {
            // a level set for this preset keeps holding, under the name the streamer kept
            const renamed = renamedSlotFacts(this.cache.systemInfo?.udn, cmd.slot, getSettings());
            if (renamed) this.saveSlotFacts(renamed);
            // and a station's logo goes with its preset's new name
            this.keepLogos(renamedLogo(getSettings().stationLogos, was, cmd.name));
          },
          (list) => this.presetsExpected.renamed(list, cmd.slot, cmd.name),
        );
      }
      case "queueSavePreset": {
        // the queue as it is saved, by which its preset lights when it plays again
        const items = this.cache.queue?.items ?? [];
        const queue = items.length > 0 ? queueContentHash(items) : null;
        return this.presetWrite(
          socket,
          () => smoipHttp.queueSavePreset(host, cmd.slot, cmd.name),
          () => this.slotSaved(cmd.slot, { queue }),
          (list) => this.takesSlot(list, cmd.slot),
        );
      }
      case "streamRadio":
        await smoipHttp.streamRadio(host, cmd.url, cmd.name);
        this.started = {
          url: cmd.url,
          name: cmd.name,
          favicon: cmd.art ?? null,
          radioBrowserUuid: cmd.directoryId ?? null,
        };
        // the logo the app showed for it, which the streamer takes no part of
        return this.keepLogos(withLogo(getSettings().stationLogos, cmd.name, cmd.art));
      case "zoneSavePreset":
        return this.presetWrite(
          socket,
          () => smoipHttp.zoneSavePreset(host, cmd.slot),
          () => this.slotSaved(cmd.slot, {}),
          (list) => this.takesSlot(list, cmd.slot),
        );
      case "presetMove": {
        const moved = slotsAfterMove(this.cache.presets?.presets ?? [], cmd.from, cmd.to);
        return this.presetWrite(
          socket,
          () => this.reorderPreset(host, cmd.from, cmd.to),
          () => {
            if (moved.size > 0)
              this.saveSlotFacts(moveSlotFacts(this.cache.systemInfo?.udn, moved, getSettings()));
          },
          (list) => this.presetsExpected.moved(list, cmd.from, cmd.to),
        );
      }
    }
  }

  /**
   * Called when the volume limit setting changes: if the streamer is currently
   * louder than the new limit, pull it down to the limit right away.
   */
  enforceVolumeLimit(): void {
    const down = loweredTo(getSettings().volumeLimitPercent, this.cache.zoneState?.volume_percent);
    if (down != null) this.fire({ type: "setVolumePercent", percent: down });
  }

  /**
   * Probe /zone/audio/spec after connect: the tone-controls capability
   * document. Every non-positive outcome (404, timeout, junk) lands as null =
   * "this streamer has no tone controls" and the UI section stays hidden.
   */
  private async probeAudioSpec(socket: SmoipSocket): Promise<void> {
    const spec = checkDocument<ZoneAudioSpec>(
      "/zone/audio/spec",
      await smoipHttp.getAudioSpec(socket.host),
    );
    if (this.socket !== socket) return;
    this.cache.audioSpec = spec;
    this.push({ kind: "audioSpec", data: spec });
    if (spec) this.log("info", "audio", "tone/EQ spec present — controls enabled where writable");
  }

  /**
   * Probe /system/display/spec + /system/power/spec after connect — the §10
   * brightness/standby capability docs. Every non-positive outcome lands as
   * null (headless unit, timeout) and the matching control stays hidden.
   */
  private async probeSystemSpecs(socket: SmoipSocket): Promise<void> {
    const [display, power] = await Promise.all([
      smoipHttp
        .getDisplaySpec(socket.host)
        .then((d) => checkDocument<SystemDisplaySpec>("/system/display/spec", d)),
      smoipHttp
        .getPowerSpec(socket.host)
        .then((d) => checkDocument<SystemPowerSpec>("/system/power/spec", d)),
    ]);
    if (this.socket !== socket) return;
    this.cache.displaySpec = display;
    this.cache.powerSpec = power;
    this.push({ kind: "displaySpec", data: display });
    this.push({ kind: "powerSpec", data: power });
  }

  // ------------------------------------------------------------ incoming frames

  private handleFrame(frame: SmoipFrame): void {
    this.recordFrame("in", frame);
    const raw = frame.params?.data;
    if (raw === undefined) return;
    // the wire's shape is the streamer's: checked for its path before anything reads it
    const checked = checkFrame(frame.path, raw);
    if (!checked.ok)
      return this.wireNote(frame.path, `${checked.reason}, so the frame was dropped`);
    for (const note of checked.setAside) this.wireNote(frame.path, `${note}, set aside`);
    // the power before this frame, which a wake and a standby compare against
    const prev = this.cache.systemPower?.power;
    // the one rule for which frame fills which part of the cache (streamerCache, shared with an
    // agent's connection to another streamer); what the app does with each frame follows
    const data = applyFrame(this.cache, frame.path, checked.data);
    if (data === undefined) return;

    switch (frame.path) {
      case "/zone/play_state": {
        const playState = data as ZonePlayState;
        this.holdCovers();
        // the notice has play_state's picture alone to show: a station's logo where there is none,
        // whatever now_playing still says of the album before it
        this.trackNotifier.note(playStateWithLogo(playState, null, this.logoOf()) ?? playState);
        // Recently Played keeps the picture every surface draws: a station's logo where the
        // streamer gave none (device/stationLogos)
        this.collections.recordRecentlyPlayed(
          playStateWithLogo(playState, this.cache.nowPlaying, this.logoOf()) ?? playState,
          {
            nowPlaying: this.cache.nowPlaying ?? null,
            streamer: this.cache.systemInfo?.udn ?? null,
          },
        );
        this.sleeper.boundaryCheck(playState);
        this.recallWatch.onPlayback();
        this.presetLevel.onPlayback();
        scrobbler.onPlayState(playState);
        listeningRecord.onPlayState(
          playState,
          this.cache.nowPlaying?.source?.name ?? playState.metadata?.source ?? null,
          this.cache.systemInfo?.udn ?? null,
          this.connection.phase === "connected" ? this.connection.host : null,
        );
        this.noteHeld();
        return this.push({ kind: "playState", data: playState });
      }
      case "/zone/play_state/position": {
        const position = data as ZonePosition;
        if (this.playhead.startedOver(this.cache.playState, position.position)) {
          this.sleeper.startedOver(this.cache.playState);
          scrobbler.playedAgain();
          listeningRecord.playedAgain();
        }
        this.noteHeld();
        return this.push({ kind: "position", data: position });
      }
      case "/zone/now_playing": {
        const nowPlaying = data as ZoneNowPlaying;
        this.holdCovers();
        this.sourceChanged((data as ZoneNowPlaying).source?.id);
        this.noteHeld();
        this.push({ kind: "nowPlaying", data: nowPlaying });
        // a station's logo stands only where now_playing has no picture either: its picture
        // clearing after the station's play_state was passed on (the last album's, a moment
        // late) passes the station on again, with the logo
        const ps = this.cache.playState;
        if (ps && logoFill(ps, nowPlaying, this.logoOf()) !== this.filledLogo)
          this.push({ kind: "playState", data: ps });
        return;
      }
      case "/zone/state": {
        const zoneState = data as ZoneState;
        // a level set at the streamer ends a running fade, as one set here does (volumeFader)
        this.fader.heard(this.preAmpVolume());
        this.sourceChanged((data as ZoneState).source);
        this.noteHeld();
        return this.push({ kind: "zoneState", data: zoneState });
      }
      case "/queue/list": {
        const queue = data as QueueList;
        listeningRecord.onQueue(
          (queue.items ?? []).map((i) => i.id).filter((id): id is number => id != null),
        );
        this.queueOps.heardQueue((queue.items ?? []).map((i) => i.metadata?.title));
        // the queue list is not what the recall watch compares (the app re-reads it on a wake)
        // Mid-batch (playlist activation) the cache stays current but the
        // renderer hears nothing — one authoritative push lands at the end.
        if (this.queueOps.batching) return;
        return this.push({ kind: "queue", data: queue });
      }
      case "/presets/list":
        return this.showPresets(data as Presets);
      case "/system/info": {
        const systemInfo = data as SystemInfo;
        // The device book learns a streamer HERE — a successful connection
        // that told us its identity — never from a mere sweep sighting of a
        // stranger (refreshKnownFromSweep only updates devices already known).
        const info = systemInfo;
        // Never the demo: its loopback port is as ephemeral as its lastHost.
        if (info.udn && this.socket && !this.demo) {
          const wanted = this.wantedUdn;
          if (!this.addressAsked && wanted && isAnotherStreamer(info.udn, wanted))
            void this.lookElsewhere(this.socket, wanted, info);
          else this.settleOn(info);
        }
        // the streamer is known: what it held when it last slept (the standby face's offer)
        this.push({ kind: "held", held: heldFor(info.udn ?? null) });
        // and the presets list that arrived ahead of it heals now (healSlotFacts)
        if (this.cache.presets) this.healSlotFacts(this.cache.presets);
        return this.push({ kind: "systemInfo", data: systemInfo });
      }
      case "/system/power": {
        // assigned again (applyFrame filled it) for the narrowing the comparisons below read
        this.cache.systemPower = data as SystemPower;
        // Waking from standby: re-request the queue — it may have CHANGED
        // shape across the cycle (live-probed 2026-07-23: server queues
        // survive standby, USB queues are dropped; USB remount also lags,
        // hence the second, late refetch).
        if (prev != null && prev !== "ON" && this.cache.systemPower.power === "ON") {
          this.recallWatch.onAwake();
          for (const delay of [2500, 10000]) {
            setTimeout(() => this.socket?.isOpen() && this.socket.send("/queue/list"), delay);
          }
        }
        // going to sleep: what it was doing, with the latest position, is the offer
        if (prev === "ON" && this.cache.systemPower.power !== "ON") this.holdAtStandby();
        return this.push({ kind: "systemPower", data: this.cache.systemPower });
      }
      case "/system/update": {
        // Read-only firmware self-check the streamer pushes to subscribers.
        // Camelcase the wire shape into the clean FirmwareStatus the UI reads.
        // We NEVER act on this — see the PASSIVE-ONLY guard in command().
        // (applyFrame camelcased it above)
        if (this.cache.firmwareUpdate)
          return this.push({ kind: "firmwareUpdate", data: this.cache.firmwareUpdate });
        return;
      }
      case "/system/sources": {
        const sources = data as SystemSources;
        return this.push({ kind: "sources", data: sources });
      }
      case "/zone/audio": {
        // Pushed on every tone/EQ change, ours or another controller's
        // (confirmed live 2026-07-19) — the UI mirrors external tweaks free.
        const zoneAudio = data as ZoneAudio;
        return this.push({ kind: "zoneAudio", data: zoneAudio });
      }
      case "/system/display": {
        const systemDisplay = data as SystemDisplay;
        return this.push({ kind: "systemDisplay", data: systemDisplay });
      }
      case "/queue/info": {
        const queueInfo = data as QueueInfo;
        this.queueOps.heardLength(queueInfo.total);
        // The socket already refetches /queue/list. A queue change is also the
        // only observable signal of an album->album preset recall (same source,
        // no /presets/list push) — refresh presets too, debounced.
        if (this.queuePresetsTimer) clearTimeout(this.queuePresetsTimer);
        const socket = this.socket;
        this.queuePresetsTimer = setTimeout(() => {
          this.queuePresetsTimer = null;
          void this.refreshPresets(socket);
        }, 1000);
        return;
      }
      default:
        // Command echoes (/zone/play_control etc.) are visible in the frame log.
        return;
    }
  }

  /**
   * Fetch fresh presets over HTTP and push them — vibin's approach. The device
   * doesn't push /presets/list for local-media (UPnP) recalls, and a bare WS
   * request for it isn't proven against real hardware; HTTP GET is.
   */
  /** The streamer's presets as the windows, the screens and the agents see them: its own list, with
   *  the app's edits it doesn't show yet (device/presetsExpected). */
  private showPresets(heard: Presets | null = this.presetsHeard): void {
    if (!heard) return;
    // a list from part way through a reorder has presets in slots they only pass through: the one
    // from before it stands (the frame has filled the cache already), and it is read again after
    if (!this.presetsMoving) this.presetsHeard = heard;
    this.cache.presets = this.presetsExpected.over(this.presetsHeard ?? heard);
    this.healSlotFacts(this.cache.presets);
    this.push({ kind: "presets", data: this.cache.presets });
  }

  /** Each preset's level follows its preset, and so does a schedule that wakes with it
   *  (device/presetSlots). Not while one of the app's own preset writes is out or not listed yet
   *  (presetWrite), nor before the streamer has said who it is (the socket subscribes to the list
   *  first): the list that shows the write, or the streamer's identity, heals from the list then. */
  private healSlotFacts(presets: Presets): void {
    const udn = this.cache.systemInfo?.udn;
    if (this.presetWrites > 0 || this.presetsExpected.waiting || !udn) return;
    const settings = getSettings();
    const healed = healPresetVolumes(udn, presets.presets ?? [], settings);
    // never by the demo's presets: a schedule that names no streamer is not about them
    const schedules = this.demo
      ? null
      : healSchedules(udn, presets.presets ?? [], settings.schedules);
    if (healed || schedules) this.saveSlotFacts({ ...healed, ...(schedules ? { schedules } : {}) });
  }

  /**
   * ONE OF THE APP'S OWN PRESET WRITES (a save, a rename, a move, a delete), its slot facts
   * updated once the streamer answers, then the presets read again. The streamer pushes its new
   * list before it answers, and a heal from that list would read a rename as a preset gone (its
   * level dropped) and a move as made twice; so no list heals while a write is out, and the
   * re-read heals from what the list and the facts then agree on.
   *
   * `expect` notes the edit in presetsExpected, shown at once: the streamer's list is seconds
   * behind. One write at a time, since each says its slots as the last one left them.
   */
  private async presetWrite(
    socket: SmoipSocket | null,
    write: () => Promise<unknown>,
    then: (() => void) | undefined,
    expect: (presets: PresetItem[]) => () => void,
  ): Promise<void> {
    const takeBack = expect(this.cache.presets?.presets ?? []);
    this.presetWrites++;
    this.showPresets();
    const mine = this.presetTurn.then(write);
    this.presetTurn = mine.catch(() => {});
    try {
      await mine;
      then?.();
    } catch (err) {
      takeBack();
      if (this.socket === socket) this.showPresets();
      void this.refreshPresets(socket);
      throw err;
    } finally {
      this.presetWrites--;
    }
    // an edit the streamer never lists gives way to what it does say, once its time is up
    setTimeout(() => {
      if (this.presetsHeard) void this.refreshPresets(socket);
    }, EDIT_STANDS_MS + 500).unref?.();
    return this.refreshPresets(socket);
  }

  /** One preset to another's place (device/presetReorder): several moves, the streamer listing the
   *  presets after each, so its lists are passed over until the last (showPresets). */
  private async reorderPreset(host: string, from: number, to: number): Promise<void> {
    this.presetsMoving = true;
    try {
      await reorderPresets(
        {
          list: async () =>
            checkDocument<Presets>("/presets/list", await smoipHttp.getPresets(host)),
          move: (a, b) => smoipHttp.presetMove(host, a, b),
        },
        from,
        to,
        this.cache.presets?.presets ?? [],
      );
    } finally {
      this.presetsMoving = false;
    }
  }

  /** A save to `slot`, or to one the streamer chooses, which it doesn't name. */
  private takesSlot(presets: PresetItem[], slot: number | null): () => void {
    return slot == null ? () => {} : this.presetsExpected.saved(presets, slot);
  }

  /** A media server's item saved to a preset slot by `write` (its own request, media/upnpBrowser
   *  presetSave, by every caller): a preset write like the rest, so the slot is taken at once and
   *  the list is read again. */
  savePreset(slot: number, write: () => Promise<unknown>): Promise<void> {
    return this.presetWrite(this.socket, write, undefined, (list) => this.takesSlot(list, slot));
  }

  /** A save to `slot` landed (none named: the streamer chose the slot and doesn't say which). */
  private slotSaved(slot: number | null, saved: Parameters<typeof savedSlotFacts>[2]): void {
    if (slot == null) return;
    this.saveSlotFacts(savedSlotFacts(this.cache.systemInfo?.udn, slot, saved, getSettings()));
  }

  /** The slot-keyed settings, written and pushed to the windows. */
  private saveSlotFacts(patch: Partial<SlotMaps & Pick<AppSettings, "schedules">>): void {
    this.push({ kind: "settings", settings: updateSettings(patch) });
  }

  private async refreshPresets(socket: SmoipSocket | null): Promise<void> {
    if (!socket || this.socket !== socket) return;
    try {
      const data = checkDocument<Presets>("/presets/list", await smoipHttp.getPresets(socket.host));
      if (data == null || this.socket !== socket) return;
      this.showPresets(data);
    } catch (err) {
      this.log("warn", "presets", `refresh failed: ${(err as Error).message}`);
    }
  }

  /**
   * Refetch presets whenever the active audio source changes — vibin's trick.
   * The device updates preset is_playing flags internally on recall but only
   * pushes /presets/list for radio presets; an album (UPnP) recall announces
   * itself as a source switch to MEDIA_PLAYER instead. The first source report
   * after connect is initial state, not a change.
   */
  private sourceChanged(sourceId: string | null | undefined): void {
    if (!sourceId || sourceId === this.lastSourceId) return;
    const isInitial = this.lastSourceId === null;
    this.lastSourceId = sourceId;
    if (isInitial) return;
    const socket = this.socket;
    setTimeout(() => void this.refreshPresets(socket), 500);
  }

  /** The OS notification for a track change while the app is unfocused; see trackNotifier.ts. */
  private readonly trackNotifier = new TrackNotifier(() =>
    this.connection.phase === "connected" ? this.connection.host : null,
  );

  // ------------------------------------------------------------------ MCP status

  /** Status pushed by the MCP bridge (null = log only, keep current status). */
  setMediaIndex(statuses: MediaIndexStatus[]): void {
    this.mediaIndexStatuses = statuses;
    this.push({ kind: "mediaIndex", statuses });
  }

  /** The media servers as they are listed (media/serverListing), said to the windows. */
  setMediaServers(servers: MediaServerInfo[]): void {
    this.push({ kind: "mediaServers", servers });
  }

  /**
   * A wake schedule missed while the machine slept, mirrored to the renderer so
   * the Schedules tab can offer it too. The OS notification is the loud
   * surface; this is the one that survives Do Not Disturb. Owned here, like
   * mcpStatus, so it rides the snapshot and a fresh window sees it.
   */
  setMissedSchedule(missed: MissedSchedule | null): void {
    this.missedSchedule = missed;
    this.push({ kind: "scheduleMissed", missed });
  }

  setMcpStatus(status: McpStatus | null, logText: string, level: LogEntry["level"] = "info"): void {
    this.log(level, "mcp", logText);
    if (status) {
      this.mcpStatus = status;
      this.push({ kind: "mcpStatus", status });
    }
  }

  // ------------------------------------------------------------------ collections

  /** The recently played log, favorites and playlists: each write pushes its list to every
   *  window (see collections.ts). */
  readonly collections = new Collections(
    (msg) => this.push(msg),
    () => (this.connection.phase === "connected" ? this.connection.host : null),
  );

  /**
   * The queue-writing engine (playlist activation, queue undo, content
   * resolve). ONE instance, owned here; the invariants that make batched queue
   * writes safe travel with it — see queueOps.ts. The methods below delegate so
   * the IPC surface and mcpServer see no change.
   *
   * The closures read live state rather than copying it: `socket` and the
   * cached queue both move under a run as frames arrive.
   */
  private readonly queueOps = new QueueOps({
    host: () => (this.connection.phase === "connected" ? this.connection.host : null),
    socket: () => this.socket,
    queue: () => this.cache.queue ?? null,
    push: (msg) => this.push(msg),
    ensureAwake: () => this.ensureAwake(),
  });

  /** The connection as it stands, read without building a snapshot (which decorates the recents,
   *  reading the art cache, and gathers every saved list): for a caller that wants only this. */
  get connectionNow(): ConnectionState {
    return this.connection;
  }

  /** What the connected streamer has said so far (its power, play state and the rest), read
   *  without a snapshot. */
  /** What the presets' lamp reads beside the cache (shared/litPresets): the app's last recall,
   *  the recalls that came to nothing, and a wake on its way. */
  get recallsNow(): RecallsNow {
    return {
      lastRecalled: this.lastRecalledPresetId,
      dead: this.deadPresets,
      waking: this.wakePromise != null,
    };
  }

  /** The presets playing now, by the lamp's rule over this connection (litFromCache). */
  litPresetsNow(): Set<number> {
    return litFromCache(this.cache, this.recallsNow, getSettings().queueSignatures);
  }

  /** What TastyTunes holds to pick up where it left off on this streamer, or null. */
  get heldNow(): HeldState | null {
    return heldFor(this.cache.systemInfo?.udn ?? null);
  }

  /** What the streamer reports, a station's logo filled in where it gave no picture
   *  (device/stationLogos): what everything outside this class reads, never the cache itself. */
  get streamerNow(): Readonly<StreamerCache> {
    return reportedWithLogos(this.cache, this.logoOf());
  }

  /** The station last started by the app, from any of its surfaces: what a second screen's heart
   *  makes a favorite of (shared/playingHeart), since play_state never carries the address. */
  private started: StartedStation | null = null;
  get startedStation(): StartedStation | null {
    return this.started;
  }

  /** Live activation state, for the boot snapshot. */
  get playlistActivation(): PlaylistActivation | null {
    return this.queueOps.activation;
  }

  cancelPlaylistActivation(): void {
    this.queueOps.cancelActivation();
  }

  /** See QueueOps.playlistActivate — one run at a time, batched, self-healing. */
  async playlistActivate(id: string): Promise<PlaylistActivation> {
    this.onMusicAsked?.();
    return this.queueOps.playlistActivate(id);
  }

  /** See QueueOps.queueTracks — a list of tracks in one batched write, in the order given. */
  async queueTracks(
    items: readonly PlaylistItem[],
    mode: "play_now" | "play_next" | "append" | "replace",
  ): Promise<{ added: number; missed: string[]; total: number; replaced: number | null }> {
    if (mode === "play_now" || mode === "replace") this.onMusicAsked?.();
    return this.queueOps.queueTracks(items, mode);
  }

  /** See QueueOps.queueRestore — the undo behind the queue's ×. */
  async queueRestore(ref: ContentRef, position: number): Promise<QueueRestoreResult> {
    return this.queueOps.queueRestore(ref, position);
  }

  /** See QueueOps.contentResolve — index-first resolution of a track known
   *  only by its content. */
  async contentResolve(ref: ContentRef): Promise<ResolvedContent | null> {
    return this.queueOps.contentResolve(ref);
  }

  // ----------------------------------------------------------------- push relay

  /**
   * A main-process listener on the same push stream the windows get — for
   * surfaces that aren't a renderer. The tray's native menu is a snapshot the
   * OS owns, so it has to be rebuilt when the device moves; without this it
   * would sit there describing a streamer that has since gone to standby.
   */
  onPush: ((msg: PushMessage) => void) | null = null;

  /**
   * Main's own tap on every preset recall the app sends, the same preset again included: the
   * recalledPreset push says only when the app's last recall changes. The system's Now Playing
   * takes the play a recall starts as TastyTunes' own (app/nowPlaying), and the play already there
   * when `lit` (its preset was playing); `station`: the preset is a station's.
   */
  onRecallSent: ((presetId: number, lit: boolean, station: boolean) => void) | null = null;

  /** Main's tap on every ask for music that goes through the app, whoever made it: a command or a
   *  queue write that starts, resumes or moves it on (device/playAsked). Said as it is asked. */
  onMusicAsked: (() => void) | null = null;

  private push(sent: PushMessage): void {
    const msg = this.withLogos(sent);
    for (const wc of webContents.getAllWebContents()) {
      if (!wc.isDestroyed()) wc.send("tt:push", msg);
    }
    this.onPush?.(msg);
  }

  /** A station's logo by its name: the one the app kept, else a hearted station's. */
  private logoOf(): LogoOf {
    return logoOfFrom(getSettings().stationLogos, getFavorites());
  }

  /** The logo the playing station was last passed on with (null for none). */
  private filledLogo: string | null = null;

  /** The playing station and the presets as passed on: a station's logo where the streamer gave
   *  no picture (device/stationLogos); the cache keeps what the streamer said. */
  private withLogos(msg: PushMessage): PushMessage {
    if (msg.kind === "playState") {
      this.filledLogo = logoFill(msg.data, this.cache.nowPlaying, this.logoOf());
      return {
        ...msg,
        data: playStateWithLogo(msg.data, this.cache.nowPlaying, this.logoOf()) ?? msg.data,
      };
    }
    if (msg.kind === "presets")
      return { ...msg, data: presetsWithLogos(msg.data, this.logoOf()) ?? msg.data };
    return msg;
  }

  /** Keeps the logos when they changed, and passes the playing station and the presets on again
   *  with them. */
  private keepLogos(next: Record<string, string> | null): void {
    if (!next) return;
    this.push({ kind: "settings", settings: updateSettings({ stationLogos: next }) });
    if (this.cache.playState) this.push({ kind: "playState", data: this.cache.playState });
    if (this.cache.presets) this.push({ kind: "presets", data: this.cache.presets });
  }

  private setRecalledPreset(id: number | null): void {
    if (id === this.lastRecalledPresetId) return;
    this.lastRecalledPresetId = id;
    this.push({ kind: "recalledPreset", id });
  }

  private setConnection(state: ConnectionState): void {
    if (state.phase !== "idle" && this.demo) state.demo = true;
    this.connection = state;
    this.ensureRediscover();
    // Wallclock-based listen accounting can't survive a dead link or a device
    // switch — drop the in-flight track rather than over-count it.
    if (state.phase !== "connected") {
      scrobbler.reset();
      // Close out the open play so its accumulated time reaches the record —
      // a disconnect or device switch must not lose the last track.
      listeningRecord.flush();
    }
    this.push({ kind: "connection", state });
  }

  private pushDevices(): void {
    this.push({ kind: "devices", devices: this.devices, discovering: this.discovering });
  }

  /**
   * The windows whose diagnostics drawer is open. A frame goes only to them: every frame
   * used to reach every window (the main window, the mini player, the tray panel), each of
   * which copied its ring on every one, the position tick once a second among them, for a
   * drawer that is closed nearly always (0.11.0 sweep). The ring itself is always kept, and
   * a drawer opening is answered with it (watchFrames).
   */
  private readonly frameWatchers = new Set<WebContents>();

  /** A window's drawer opened or closed; answers the ring so far. */
  watchFrames(wc: WebContents, on: boolean): FrameEntry[] {
    if (!on) this.frameWatchers.delete(wc);
    else if (!this.frameWatchers.has(wc)) {
      this.frameWatchers.add(wc);
      wc.once("destroyed", () => this.frameWatchers.delete(wc));
    }
    return this.frames;
  }

  private recordFrame(dir: "in" | "out", frame: SmoipFrame): void {
    const entry: FrameEntry = { at: Date.now(), dir, frame };
    this.frames.push(entry);
    if (this.frames.length > FRAME_RING_SIZE) this.frames.shift();
    const msg: PushMessage = { kind: "frame", entry };
    for (const wc of this.frameWatchers) if (!wc.isDestroyed()) wc.send("tt:push", msg);
  }

  /** A line in the diagnostics log (the ring the Device screen shows, and the console); public
   *  since the URL scheme, whose verbs report there too (app/urlActions). */
  /** A frame the wire's check dropped or trimmed: logged once per connection for each distinct note
   *  (a streamer that always sends a field this way would otherwise fill the log every second). */
  private wireNote(path: string, note: string): void {
    const line = `${path}: ${note}`;
    if (this.wireNoted.has(line)) return;
    this.wireNoted.add(line);
    this.log("warn", "wire", line);
  }

  /** The log's repeats: a polling line marked counted is counted within its window (logRepeats). */
  private readonly repeats = new LogRepeats((entry) => this.write(entry), REPEAT_WINDOW_MS);

  log(level: LogEntry["level"], scope: string, text: string, opts?: { counted?: boolean }): void {
    this.repeats.log({ at: Date.now(), level, scope, text }, opts?.counted === true);
  }

  private write(entry: LogEntry): void {
    this.logs.push(entry);
    if (this.logs.length > LOG_RING_SIZE) this.logs.shift();
    this.push({ kind: "log", entry });
    appLog().write(entry);
    console.log(`[${entry.scope}] ${entry.text}`);
  }

  // ------------------------------------------------------------------- snapshot

  /** The device's side of Copy diagnostics (app/diagnosticsText). */
  diagnostics(): Pick<DiagnosticsFacts, "connection" | "sweep" | "logs"> {
    return { connection: this.connection, sweep: this.sweep, logs: this.logs };
  }

  snapshot(): Snapshot {
    return {
      connection: this.connection,
      devices: this.devices,
      discovering: this.discovering,
      settings: getSettings(),
      ...this.streamerNow,
      sleep: this.sleeper.current,
      lastRecalledPresetId: this.lastRecalledPresetId,
      // the snapshot carries the captured pictures too (a capture that landed
      // before the window existed would otherwise show the dead URL)
      recents: decorateRecents(getRecents()),
      favorites: getFavorites(),
      playlists: getPlaylists(),
      playlistActivation: this.queueOps.activation,
      held: heldFor(this.cache.systemInfo?.udn ?? null),
      missedSchedule: this.missedSchedule,
      mcpStatus: this.mcpStatus,
      mediaIndex: this.mediaIndexStatuses,
      frames: this.frames,
      logs: this.logs,
      netRequests: getNetRequests(),
    };
  }
}
