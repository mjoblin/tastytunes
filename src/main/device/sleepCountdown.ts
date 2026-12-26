import type { PushMessage, StreamerCommand } from "@shared/ipc";
import { sleepTrackKey, type SleepTimer } from "@shared/model";
import type { ZonePlayState } from "@shared/smoip";
import { getSettings } from "../data/persist";
import type { VolumeFader } from "./volumeFader";

export interface SleepDeps {
  fader: VolumeFader;
  connected(): boolean;
  command(cmd: StreamerCommand): Promise<void>;
  push(msg: PushMessage): void;
  log(text: string): void;
}

/** How late a sleep timer may still act, its time having come while the computer slept. */
export const TOO_LATE_MS = 5 * 60_000;

/**
 * THE SLEEP TIMER (split out of DeviceManager in the 0.11.0 sweep). Lives in main, not a
 * renderer, so it survives the window closing on macOS. Node timers stall during system
 * sleep, so checkSleepTimer() re-evaluates the absolute deadline on resume.
 *
 * LATE, IT LETS GO (0.18.0): a timer whose time came while the computer slept used to act whenever
 * it woke, so a lid closed at night and opened in the morning stopped whatever was playing then.
 * The schedules never turn anything off late, for the same reason (app/scheduler). A few minutes
 * late is still the evening it was set for; past TOO_LATE_MS it is dropped, the streamer untouched.
 * An end-of-track timer has no time to be late by, so after a sleep longer than that it acts only
 * on a track it saw still playing at the wake.
 */
export class SleepCountdown {
  private sleep: SleepTimer | null = null;
  private sleepTimeout: NodeJS.Timeout | null = null;
  /** When the computer went to sleep; null while it is awake. */
  private suspendedAt: number | null = null;
  /** Woken from a sleep longer than TOO_LATE_MS, the armed track not yet seen playing since. */
  private endUnseen = false;

  constructor(private readonly deps: SleepDeps) {}

  get current(): SleepTimer | null {
    return this.sleep;
  }

  /** Arm or clear the sleep timer. */
  setSleep(sleep: SleepTimer | null): void {
    // the same moment with another action (Pause for Standby) is the same countdown
    const sameTime = sleep?.firesAt != null && sleep.firesAt === this.sleep?.firesAt;
    this.sleep = sleep;
    this.endUnseen = false;
    this.clearTimer();
    if (sleep) {
      this.deps.log(
        sleep.minutes != null
          ? `armed: ${sleep.action} in ${sleep.minutes} min`
          : `armed: ${sleep.action} at end of track`,
      );
    }
    // Clearing or arming anew ends a fade-out in flight and puts its level back: more time asked for
    // in the last minute is time to listen at the level from before the fade, which the new countdown
    // fades from and puts back in its turn (0.20.0: it took the lowered one for it, so the music
    // played on at a whisper and was left there). The same countdown keeps its fade.
    const putBack = sameTime ? null : this.deps.fader.cancelFade(true);
    if (sleep?.firesAt != null) {
      const ms = sleep.firesAt - Date.now();
      if (ms <= 0) {
        this.fireSleep();
        return;
      }
      this.sleepTimeout = setTimeout(() => this.countdownDue(), ms);
      // Countdown fade-out: ramp to near-silence over the last stretch, pre-amp
      // mode only (the fade reads the level as it begins: a streamer just connected
      // hasn't said it yet), honoring the setting. End-of-track timers never fade (no
      // advance warning), and a timer shorter than the fade ramps from now.
      if (!sameTime && getSettings().sleepFade) this.deps.fader.armFadeOut(ms, putBack);
    }
    this.deps.push({ kind: "sleep", sleep: this.sleep });
  }

  /** The computer is going to sleep. */
  suspended(): void {
    this.suspendedAt = Date.now();
  }

  /** The computer woke: a countdown that came due meanwhile acts, or lets go when it is too late;
   *  one still to come has its timer set again by the clock (it may have stalled in the sleep, and
   *  would run late by as much). */
  checkSleepTimer(): void {
    const now = Date.now();
    const slept = this.suspendedAt != null ? now - this.suspendedAt : 0;
    this.suspendedAt = null;
    if (!this.sleep) return;
    const { firesAt } = this.sleep;
    if (firesAt == null) {
      if (slept > TOO_LATE_MS) this.endUnseen = true;
      return;
    }
    if (now >= firesAt) {
      this.countdownDue();
      return;
    }
    this.clearTimer();
    this.sleepTimeout = setTimeout(() => this.countdownDue(), firesAt - now);
    this.deps.fader.resetFadeOut(firesAt - now);
  }

  /** The app is quitting: no timer outlives it. */
  stop(): void {
    this.clearTimer();
  }

  private clearTimer(): void {
    if (this.sleepTimeout) clearTimeout(this.sleepTimeout);
    this.sleepTimeout = null;
  }

  /** A countdown's time has come: it acts, unless it came too long ago. */
  private countdownDue(): void {
    const firesAt = this.sleep?.firesAt;
    if (firesAt == null) return;
    const late = Date.now() - firesAt;
    if (late > TOO_LATE_MS) this.letGo(`due ${Math.round(late / 60_000)} min ago`);
    else this.fireSleep();
  }

  /** The timer dropped, the streamer untouched. A fade it had begun stops where it is: the level
   *  is never raised again unasked, whoever is listening by now. */
  private letGo(why: string): void {
    this.deps.log(`let go: ${why}, while the computer slept`);
    this.sleep = null;
    this.endUnseen = false;
    this.clearTimer();
    this.deps.fader.cancelFade(false);
    this.deps.push({ kind: "sleep", sleep: null });
  }

  private fireSleep(): void {
    const action = this.sleep?.action;
    this.sleep = null;
    this.clearTimer();
    this.deps.push({ kind: "sleep", sleep: null });
    // Only touch the streamer while connected — a timer that expires after a
    // dropout should quietly clear, never pause on reconnect.
    const restore = this.deps.fader.stopTakingRestore();
    if (action && this.deps.connected()) {
      this.deps.log(`fired: ${action}`);
      // Pause first either way, put the faded level back while nothing plays
      // (so tomorrow's first press isn't a whisper), then standby if asked.
      void (async () => {
        await this.deps.command({ type: "pause" });
        if (restore != null) {
          await new Promise((r) => setTimeout(r, 400));
          await this.deps.fader.fadeVolumeWrite(restore);
        }
        if (action === "standby") {
          await new Promise((r) => setTimeout(r, 400));
          await this.deps.command({ type: "power", power: "NETWORK" });
        }
      })();
    }
  }

  /** End-of-track sleep: fire when the armed track gives way or playback ends. */
  boundaryCheck(ps: ZonePlayState): void {
    const sleep = this.sleep;
    if (!sleep || sleep.minutes != null) return;
    const key = sleepTrackKey(ps);
    const advanced = sleep.trackKey != null && key != null && key !== sleep.trackKey;
    const ended = ps.state === "stop" || ps.state === "no_signal";
    if (!advanced && !ended) this.endUnseen = false;
    else this.trackEnded();
  }

  /** The playing track started over on its own (on repeat, device/playheadWatch): its end came. */
  startedOver(ps: ZonePlayState | null): void {
    const sleep = this.sleep;
    if (!sleep || sleep.minutes != null) return;
    if (sleep.trackKey == null || sleep.trackKey === sleepTrackKey(ps)) this.trackEnded();
  }

  private trackEnded(): void {
    if (this.endUnseen) this.letGo("its track ended");
    else this.fireSleep();
  }
}
