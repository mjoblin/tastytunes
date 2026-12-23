import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import type { StreamerCommand } from "@shared/ipc";
import {
  cdToc,
  isCdPlayback,
  isStationLine,
  playKindOf,
  radioTrackTitle,
  trackTitle,
  type ZoneNowPlaying,
  type ZonePlayState,
} from "@shared/smoip";
import { commandForMedia, transportAbilities, type MediaCommand } from "@shared/transport";
import { claimKind, HOLD_MS, nowPlayingVerdict, SETTLE_MS, StartedHere } from "./nowPlayingRules";

/**
 * THE NOW PLAYING HELPER'S OTHER END (0.17.0): starts the helper (native/nowplaying), feeds it what
 * the streamer is playing when that changes, lets go by nowPlayingRules, and turns its commands
 * into the app's own (shared/transport). Every outside dependency is passed in, so the unit tests
 * drive it with a fake helper over the same stdio; main/app/nowPlaying wires it to the app.
 *
 * - The helper must say "hello tastytunes-nowplaying 1" first. One that speaks another protocol,
 *   or ends before its hello (a Windows without the media features), is given up on at once, with
 *   its last stderr line in the log.
 * - A helper that exits on its own, or is slow to say hello (HELLO_MS: a busy computer's first
 *   start), is started again after 1, 5 and 30 s, and given up on after five restarts in ten
 *   minutes.
 * - WHERE THE KEYS GO IS SAID (routeChanged): at its hello, when it goes down after one, and when
 *   it is given up on. app/mediaKeys binds the keys the old way until the hello and while it is
 *   down, and lets them go at the hello, before anything is claimed: a helper that can't run, or
 *   never says hello through the whole ladder (about two minutes), never leaves the keys dead. On
 *   a Mac, where a key once bound is never given back, it binds them only at the giving up.
 * - It is sent a message only when something a reader would see changed, never on a timer: the
 *   elapsed time and the rate let macOS run the clock, and a position that drifts or jumps (a seek)
 *   is sent again. A new track starts at play_state's own position: the position push is the last
 *   track's until the streamer sends one for the new.
 * - While a claim is held (a title that lags), the tile keeps the last info; a new sleeve is
 *   waited for a moment (ART_WAIT_MS) before a new track is shown, so the tile doesn't flash the
 *   app's icon between albums. Through a track change's buffering and connecting the tile keeps
 *   whether it was playing and its buttons, so a skip never shows it paused for a moment.
 * - A NEW CONNECTION CLAIMS NOTHING until the streamer has said, on it, what it is playing and
 *   whether it is on: the socket's own reconnect keeps what the streamer said before the drop
 *   (after a night's sleep, last night's track).
 * - WHERE SHOWING PLAYING TAKES THE HEADPHONES (`waitsForMusicAsked`, the Mac), it waits until the
 *   app has been asked for music (musicAsked), and again after the computer slept (slept): opening
 *   the app, or the lid, takes nobody's AirPods (nowPlayingRules, mayStart).
 * - A key or button from the system acts only while claimed: one in the instant after letting go
 *   (a standby) would otherwise send a toggle, which wakes the streamer.
 * - A PLAY OR PAUSE SAID AGAIN AT ONCE IS ONE PRESS (REPEAT_MS): macOS sends the playing app a pause
 *   several times over as its headphones leave, before the streamer has answered the first, and a
 *   source with only a toggle (a station, AirPlay) would start and stop with each.
 * - The helper's own log lines reach the app's log, at most one a second (HELPER_LOG_MS).
 */

export const PROTOCOL = 1;
const HELLO = `hello tastytunes-nowplaying ${PROTOCOL}`;
export const HELLO_MS = 5_000;
/** How often a helper's own log line may reach the app's log: one failing at every message can't
 *  fill it. */
const HELPER_LOG_MS = 1_000;
/** How soon the same play or pause from the system is still the same press. */
const REPEAT_MS = 1_000;
const RESTARTS = [1_000, 5_000, 30_000];
const RESTART_WINDOW_MS = 10 * 60_000;
const MAX_RESTARTS = 5;
/** How far the streamer's position may wander from macOS's own clock before it is sent again. */
const DRIFT_SECS = 2.5;
/** How long a new track waits for its sleeve before it is shown without one. */
export const ART_WAIT_MS = 1_500;

export interface StreamerView {
  connected: boolean;
  powerOn: boolean;
  /** Connected to the built-in demo streamer. */
  demo: boolean;
  playState: ZonePlayState | null;
  nowPlaying: ZoneNowPlaying | null;
  /** The last position push (play_state's own position is read from playState). */
  position: number | null;
}

export interface BridgeDeps {
  /** The helper's path and arguments (a test's fake runs under node). */
  command: { file: string; args?: string[] };
  view(): StreamerView;
  claimExternal(): boolean;
  /** The built-in demo is claimed too (only the Windows smoke asks, to prove the claim). */
  claimDemo?: boolean;
  /** Showing playing takes the headphones here (the Mac): not before the app is asked for music. */
  waitsForMusicAsked?: boolean;
  fire(cmd: StreamerCommand): void;
  /** The Now Playing tile was clicked: the app's window forward. */
  activate(): void;
  /** The sleeve at `url` as a local file the helper can read, or null. */
  artFile(url: string): Promise<string | null>;
  /** The picture for a play with no sleeve (the app's icon), so the tile never shows a blank. */
  fallbackArt: string | null;
  /** A line for the app's log; counted: one said again soon after is counted, not written. */
  log(text: string, counted?: boolean): void;
  now(): number;
  /** The helper said hello, went down after one, or was given up on: the keys' old route is
   *  wanted while it isn't `running`, and for good once it `gaveUp`. */
  routeChanged?(): void;
}

interface Info {
  t: "info";
  title: string;
  artist: string;
  album: string;
  duration?: number;
  elapsed?: number;
  playing: boolean;
  live: boolean;
  art?: string;
  can: { toggle: boolean; next: boolean; previous: boolean; seek: boolean; stop: boolean };
}

export class NowPlayingBridge {
  private child: ChildProcessWithoutNullStreams | null = null;
  private ready = false;
  private wanted = false;
  private restarts: number[] = [];
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private settleTimer: ReturnType<typeof setTimeout> | null = null;
  private claimed = false;
  private lastShape = "";
  private lastElapsed: { secs: number; at: number; rate: number } | null = null;
  private artFor: string | null = null;
  private artPath: string | null = null;
  /** The sleeve asked for and not yet answered, waited for until `until`. */
  private artWaiting: { until: number; timer: ReturnType<typeof setTimeout> } | null = null;
  private holdingSince: number | null = null;
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  /** The hold's check came: it is over, whatever the clock reads (a timer can fire a little early). */
  private holdOver = false;
  private claimedSource: string | null = null;
  /** The station claimed last (its source and name), kept through a claim lost on this streamer. */
  private heldStation: string | null = null;
  private givenUp = false;
  /** The app was asked for music since it opened, or since the computer last slept. */
  private asked = false;
  private readonly started = new StartedHere();
  /** Whether the tile last showed playing, and its buttons: kept through a track change. */
  private shown: Pick<Info, "playing" | "can"> | null = null;
  /** What the streamer has yet to say on this connection before anything is claimed. */
  private awaiting = new Set<"playState" | "power">();
  /** Which track plays (trackKey), and the position push as it stood when that track began: the
   *  last track's, not read until the streamer sends another (undefined once it has). */
  private track: string | null = null;
  private stalePosition: number | null | undefined = undefined;
  private helperLogAt = -Infinity;
  /** The last command the system sent on, and when. */
  private pressed: { name: string; at: number } | null = null;

  constructor(private readonly deps: BridgeDeps) {}

  get running(): boolean {
    return this.child != null && this.ready;
  }

  /** Given up on (another protocol, ended before its hello, or kept exiting or slow to say hello):
   *  not used until the setting is turned off and on. */
  get gaveUp(): boolean {
    return this.givenUp;
  }

  start(): void {
    if (this.givenUp) return;
    this.wanted = true;
    // a restart already waiting keeps its wait (the ladder), whoever asks again meanwhile
    if (!this.child && !this.restartTimer) this.spawn();
  }

  stop(): void {
    this.wanted = false;
    this.givenUp = false;
    this.restarts = [];
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
    this.clearSettle();
    this.clearHold();
    this.clearArtWait();
    const child = this.child;
    this.child = null;
    this.ready = false;
    this.claimed = false;
    this.shown = null;
    if (child) {
      // the helper lets go itself when its pipe closes: it exits
      child.stdin.end();
      setTimeout(() => {
        if (child.exitCode == null) child.kill();
      }, 2_000);
    }
  }

  /** A preset recall went out from the app: the play it starts is TastyTunes' own, never the one
   *  playing as it went, which is noted now (nowPlayingRules' StartedHere), unless `lit`: the
   *  preset was playing, so the play there is its own too. `station`: the preset is a station's. */
  recalled(lit = false, station = false): void {
    this.started.recalled(this.deps.view().playState, this.deps.now(), lit, station);
    this.update();
  }

  /** TastyTunes was asked for music (device/playAsked), by whatever part of it: it may now show
   *  playing. */
  musicAsked(): void {
    if (this.asked) return;
    this.asked = true;
    this.update();
  }

  /** The computer is going to sleep: what it wakes to is not something asked for since. A claim
   *  that stands goes on. */
  slept(): void {
    this.asked = false;
  }

  /** The app connected to a streamer, or let one go (a socket's own reconnect is not this): a play
   *  started on the last one, or a recall still awaiting its play, is not the next one's. */
  forgetRecall(): void {
    this.started.forget();
    this.heldStation = null;
    this.update();
  }

  /** The socket (re)connected: what it said before is no guide until the streamer says again. */
  connected(): void {
    this.awaiting = new Set(["playState", "power"]);
    this.update();
  }

  /** The streamer said what it is playing, or whether it is on, on this connection. */
  heardFrom(what: "playState" | "power"): void {
    this.awaiting.delete(what);
    this.update();
  }

  /** Something the streamer reported changed: claim, update, or let go. */
  update(): void {
    if (!this.running) return;
    const v = this.deps.view();
    const ps = v.playState;
    const state = ps?.state ?? null;
    const kind = claimKind(ps, v.nowPlaying);
    const key = trackKey(v);
    // a new track: the position push is still the last one's, until the streamer sends another
    if (this.track != null && key !== this.track) this.stalePosition = v.position;
    else if (v.position !== this.stalePosition) this.stalePosition = undefined;
    this.track = key;
    const live =
      v.connected &&
      v.powerOn &&
      state != null &&
      !["stop", "not_ready", "no_signal"].includes(state);
    const now = this.deps.now();
    const source = ps?.metadata?.source ?? null;
    const startedHere = this.started.observe(ps, live, now);
    const can = transportAbilities(v.nowPlaying?.controls, ps?.metadata?.duration ?? null);
    // the station claimed last, remembered through a lost claim on this streamer; another play
    // that is live replaces it
    const station =
      kind === "radio" && source != null ? `${source}|${ps?.metadata?.station ?? ""}` : null;
    if (live && station !== this.heldStation) this.heldStation = null;
    const verdict = nowPlayingVerdict({
      connected: v.connected,
      powerOn: v.powerOn,
      demo: v.demo && this.deps.claimDemo !== true,
      state,
      kind,
      startedHere,
      claimExternal: this.deps.claimExternal(),
      claimed: this.claimed,
      steerable: can.canToggle || can.canNext || can.canPrev,
      source,
      claimedSource: this.claimedSource,
      heldMs: this.holdingSince == null ? 0 : this.holdOver ? HOLD_MS : now - this.holdingSince,
      heldStation: state === "stop" && station != null && station === this.heldStation,
      mayStart: this.asked || this.deps.waitsForMusicAsked !== true,
      shownPlaying: this.shown?.playing === true,
    });
    if (verdict === "release-now") return this.release("now");
    if (verdict === "release-soon") {
      // stopped: let go only if it is still so after the settle (a track change passes through)
      if (this.claimed && !this.settleTimer)
        this.settleTimer = setTimeout(() => {
          this.settleTimer = null;
          const again = this.deps.view();
          const st = again.playState?.state ?? null;
          if (st == null || ["stop", "not_ready", "no_signal"].includes(st))
            this.release("stopped");
          else this.update();
        }, SETTLE_MS);
      return;
    }
    this.clearSettle();
    if (verdict === "hold") {
      // the tile keeps the last info; a hold that outlasts HOLD_MS lets go at its check
      if (this.holdingSince == null) {
        this.holdingSince = now;
        this.holdTimer = setTimeout(() => {
          this.holdTimer = null;
          this.holdOver = true;
          this.update();
        }, HOLD_MS);
      }
      return;
    }
    this.clearHold();
    // a new connection's first word: no claim made from what came before it
    if (!this.claimed && this.awaiting.size > 0) return;
    this.claimedSource = source;
    this.heldStation = station;
    this.publish(v);
  }

  /** The position to show: the push, but play_state's own while the push is the last track's. */
  private positionOf(v: StreamerView): number | null {
    const own = v.playState?.position ?? null;
    return this.stalePosition !== undefined ? own : (v.position ?? own);
  }

  private publish(v: StreamerView): void {
    const ps = v.playState;
    const md = ps?.metadata ?? null;
    const radio = playKindOf(ps) === "radio";
    const art = md?.art_url ?? null;
    if (art !== this.artFor) {
      this.artFor = art;
      this.artPath = null;
      this.clearArtWait();
      if (art) {
        // a new track waits a moment for its sleeve rather than showing the app's icon first
        const until = this.deps.now() + ART_WAIT_MS;
        this.artWaiting = {
          until,
          timer: setTimeout(() => {
            this.artWaiting = null;
            this.update();
          }, ART_WAIT_MS),
        };
        void this.deps
          .artFile(art)
          .catch(() => null)
          .then((file) => {
            // a slow answer for a picture no longer current is dropped
            if (this.artFor !== art) return;
            this.artPath = file;
            this.clearArtWait();
            this.update();
          });
      }
    }
    if (this.artWaiting) return;
    const duration = md?.duration ?? null;
    const can = transportAbilities(v.nowPlaying?.controls, duration);
    // a disc's track is named by now_playing when play_state's title is the table of contents
    const disc = isCdPlayback(md, v.nowPlaying?.display) ? v.nowPlaying?.display : null;
    const discLine1 = disc?.line1 != null && !cdToc(disc.line1) ? disc.line1 : null;
    const title =
      (radio && md ? (radioTrackTitle(md) ?? md.station) : trackTitle(md)) ??
      discLine1 ??
      md?.name ??
      (disc ? (md?.album ?? disc.line3) : null) ??
      "";
    // between tracks (buffering, connecting) the tile keeps what it showed: a moment shown paused
    // would be a paused-to-playing write after it, which can take the keys back from another app
    const between = ps?.state === "buffering" || ps?.state === "connecting";
    const kept = between ? this.shown : null;
    const info: Info = {
      t: "info",
      title,
      artist:
        (radio
          ? md?.station !== title
            ? md?.station
            : // the station's own line between songs goes under its name, as the window shows it,
              // never the last song's artist left standing beside it
              isStationLine(md?.title, md?.station, md?.artist)
              ? md?.title
              : md?.artist
          : md?.artist) ??
        disc?.line2 ??
        "",
      album: md?.album ?? disc?.line3 ?? "",
      playing: kept ? kept.playing : ps?.state === "play",
      live: radio,
      art: this.artPath ?? this.deps.fallbackArt ?? undefined,
      can: kept
        ? kept.can
        : {
            toggle: can.canToggle,
            next: can.canNext,
            previous: can.canPrev,
            seek: can.canSeek,
            stop: can.canStop,
          },
      ...(radio || duration == null ? {} : { duration }),
    };
    // what a reader would see, without the clock
    const shape = JSON.stringify(info);
    const now = this.deps.now();
    const position = radio ? null : this.positionOf(v);
    const rate = info.playing ? 1 : 0;
    const expected = this.lastElapsed
      ? this.lastElapsed.secs + ((now - this.lastElapsed.at) / 1000) * this.lastElapsed.rate
      : null;
    const drifted =
      position != null && (expected == null || Math.abs(position - expected) > DRIFT_SECS);
    if (shape === this.lastShape && !drifted && this.claimed) return;
    if (position != null) {
      info.elapsed = position;
      this.lastElapsed = { secs: position, at: now, rate };
    } else this.lastElapsed = null;
    this.lastShape = shape;
    if (!this.claimed)
      this.deps.log(
        `claimed Now Playing (${claimKind(ps, v.nowPlaying) ?? "a play"} on ${md?.source ?? "?"})`,
      );
    this.claimed = true;
    this.shown = { playing: info.playing, can: info.can };
    this.send(info);
  }

  private release(why: string): void {
    this.clearSettle();
    this.clearHold();
    this.claimedSource = null;
    if (!this.claimed) return;
    this.claimed = false;
    this.shown = null;
    this.lastShape = "";
    this.lastElapsed = null;
    this.send({ t: "release" });
    this.deps.log(`let go of Now Playing (${why})`);
  }

  private clearSettle(): void {
    if (this.settleTimer) clearTimeout(this.settleTimer);
    this.settleTimer = null;
  }

  private clearHold(): void {
    if (this.holdTimer) clearTimeout(this.holdTimer);
    this.holdTimer = null;
    this.holdingSince = null;
    this.holdOver = false;
  }

  private clearArtWait(): void {
    if (this.artWaiting) clearTimeout(this.artWaiting.timer);
    this.artWaiting = null;
  }

  /** Not used again until the setting is turned off and on; the keys go back to their old route. */
  private giveUp(why: string): void {
    this.deps.log(why);
    this.wanted = false;
    this.givenUp = true;
    this.deps.routeChanged?.();
  }

  private send(o: object): void {
    if (this.child && !this.child.stdin.destroyed) this.child.stdin.write(`${JSON.stringify(o)}\n`);
  }

  private spawn(): void {
    const { file, args = [] } = this.deps.command;
    let child: ChildProcessWithoutNullStreams;
    try {
      // windowsHide: the Windows helper is a console program, and no console window may flash
      child = spawn(file, args, { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    } catch (e) {
      this.deps.log(`the helper couldn't start: ${(e as Error).message}`);
      return this.scheduleRestart();
    }
    this.child = child;
    this.ready = false;
    let said = "";
    const hello = setTimeout(() => {
      if (this.child !== child || this.ready) return;
      // slow is not unable (a busy computer's first start): started again, as after a crash
      this.child = null;
      child.kill();
      this.deps.log("the helper didn't say hello in time: starting it again");
      this.scheduleRestart();
    }, HELLO_MS);
    child.on("error", (e) => this.deps.log(`the helper failed: ${e.message}`));
    // its last words, for the log when it ends before its hello
    child.stderr.on("data", (d: Buffer) => {
      said = (said + d.toString()).slice(-400);
    });
    createInterface({ input: child.stdout }).on("line", (line) => {
      // a helper let go of (stopped, or replaced after a slow hello) is no longer heard
      if (this.child !== child) return;
      if (!this.ready) {
        clearTimeout(hello);
        if (line.trim() !== HELLO) {
          child.kill();
          this.giveUp(
            `the helper is not one this app speaks to ("${line.slice(0, 60)}"): not used`,
          );
          return;
        }
        this.ready = true;
        this.deps.log("the helper is up");
        // the keys' old route lets go before anything is claimed: a press never reaches both
        this.deps.routeChanged?.();
        this.update();
        return;
      }
      this.heard(line);
    });
    child.on("exit", (code) => {
      clearTimeout(hello);
      if (this.child !== child) return;
      const wasReady = this.ready;
      this.child = null;
      this.ready = false;
      this.claimed = false;
      this.shown = null;
      this.lastShape = "";
      if (!this.wanted) return;
      const last = said.trim().split("\n").at(-1)?.slice(0, 200);
      // ended before its hello: it can't run here, and starting it again won't change that
      if (!wasReady)
        return this.giveUp(
          `the helper ended before its hello (${code ?? "signal"}${last ? `: ${last}` : ""}): not used`,
        );
      this.deps.log(`the helper exited (${code ?? "signal"})`);
      this.scheduleRestart();
      // down until the next start says hello (given up on, it said so): the old route meanwhile
      if (!this.givenUp) this.deps.routeChanged?.();
    });
  }

  private scheduleRestart(): void {
    if (!this.wanted) return;
    const now = this.deps.now();
    this.restarts = this.restarts.filter((t) => now - t < RESTART_WINDOW_MS);
    if (this.restarts.length >= MAX_RESTARTS)
      return this.giveUp("the helper keeps exiting: given up until the setting is turned on again");
    const wait = RESTARTS[Math.min(this.restarts.length, RESTARTS.length - 1)];
    this.restarts.push(now);
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (this.wanted && !this.child) this.spawn();
    }, wait);
  }

  private heard(line: string): void {
    const [kind, name, arg] = line.split(" ");
    if (kind === "activate") return this.deps.activate();
    if (kind === "log") return this.helperLog(line.slice("log ".length));
    if (kind !== "cmd") return;
    // let go (a standby a moment ago): the key is no longer the streamer's, and a toggle would wake it
    if (!this.claimed) return this.deps.log(`${name} from the system: not claimed, nothing sent`);
    if (this.saidAgain(name)) return;
    const v = this.deps.view();
    const md = v.playState?.metadata ?? null;
    const can = transportAbilities(v.nowPlaying?.controls, md?.duration ?? null);
    const cmd = commandForMedia(
      name as MediaCommand,
      v.playState?.state ?? null,
      can,
      arg != null ? Number(arg) : undefined,
    );
    this.deps.log(
      `${name}${arg ? ` ${arg}` : ""} from the system: ${cmd ? cmd.type : "nothing to do"}`,
    );
    if (cmd) this.deps.fire(cmd);
  }

  /** Whether this is the play or pause just sent on, said again; any other command is its own. */
  private saidAgain(name: string): boolean {
    const now = this.deps.now();
    const last = this.pressed;
    if ((name === "play" || name === "pause") && last?.name === name && now - last.at < REPEAT_MS)
      return true;
    this.pressed = { name, at: now };
    return false;
  }

  /** A line of the helper's own (its errors among them), at most one a second; the same line said
   *  again is counted by the log rather than written. */
  private helperLog(text: string): void {
    const now = this.deps.now();
    if (now - this.helperLogAt < HELPER_LOG_MS) return;
    this.helperLogAt = now;
    this.deps.log(`the helper says: ${text.slice(0, 200)}`, true);
  }
}

/** Which track plays, for its position: the source, the queue entry and title, and a disc's place
 *  (a disc's title can stay its table of contents from track to track). */
function trackKey(v: StreamerView): string {
  const ps = v.playState;
  return JSON.stringify([
    ps?.metadata?.source ?? null,
    ps?.queue_id ?? null,
    ps?.metadata?.title ?? null,
    v.nowPlaying?.queue?.position ?? null,
  ]);
}
