import { VOLUME_FADE_MS } from "@shared/model";

/** Near silence: where a fade-out ends, and where a wake schedule sets the level before its fade-in. */
export const FADE_FLOOR = 1;

/** What a fade needs from the device: its pre-amp level, a way to write one, and the log. */
export interface FaderDeps {
  /** The pre-amp level, or null in control-bus mode (no fades there). */
  level(): number | null;
  /** The streamer is in standby (nothing to fade out). */
  asleep(): boolean;
  /** Write a level (the setVolumePercent command). */
  write(percent: number): Promise<void>;
  connected(): boolean;
  log(text: string): void;
}

/**
 * THE VOLUME FADE (split out of DeviceManager in the 0.11.0 sweep): the sleep timer's
 * fade-out and a wake schedule's fade-in, pre-amp mode only. One step a second; a user
 * touching volume, power or transport takes over (device/commandPath cancels without
 * restoring), and the fade's own writes are flagged so they never cancel it.
 *
 * A LEVEL SET AT THE STREAMER TAKES OVER TOO (its knob, its remote, another app): the streamer
 * reports every level, the fade's own among them, so a level the fade didn't write is someone's
 * and ends it where it is. The fade used to write over it a second later, for up to a minute.
 */
export class VolumeFader {
  private fadeTick: NodeJS.Timeout | null = null;
  private fadeStartTimeout: NodeJS.Timeout | null = null;
  /** The level to put back after a sleep fade's action fires (null = no fade ran). */
  private fadeRestore: number | null = null;
  /** The level a running fade-in is on its way to. */
  private fadeTarget: number | null = null;
  /** True while the fade engine itself is writing volume — its own commands must not cancel it. */
  private fadeWriting = false;
  /** The levels the running fade wrote and hasn't heard back, oldest first. */
  private unheard: number[] = [];
  /** The level the streamer last reported, as the running fade knows it. */
  private lastHeard: number | null = null;
  /** Ends the wait of whoever started the running fade. */
  private rampOver: (() => void) | null = null;

  constructor(private readonly deps: FaderDeps) {}

  /** A fade is running, or a fade-out is done and its action a moment away. One armed for later is
   *  neither: a level set an hour before a sleep timer's end is only where its fade will start. */
  private get running(): boolean {
    return this.fadeTick != null || this.fadeRestore != null;
  }

  /** A fade is running, and the write in hand is not its own. */
  get interruptible(): boolean {
    return !this.fadeWriting && this.running;
  }

  /**
   * The level the streamer reports now. While a fade runs, one it didn't write ends it, that level
   * kept. The streamer may skip a report or send them late, so hearing a level answers the older
   * ones too, and hearing the same one again (another part of the zone changed) says nothing.
   */
  heard(level: number | null): void {
    if (!this.running || level == null || level === this.lastHeard) return;
    const at = this.unheard.indexOf(level);
    if (at >= 0) {
      this.lastHeard = level;
      this.unheard.splice(0, at + 1);
      return;
    }
    this.deps.log(`fade stopped: the streamer's level is now ${level}%, not one the fade set`);
    this.cancelFade(false);
  }

  /** The pre-amp level now, or null in control-bus mode (no fades there). */
  level(): number | null {
    return this.deps.level();
  }

  fadeMs(): number {
    const n = Number(process.env["TASTYTUNES_FADE_MS"]);
    return Number.isFinite(n) && n > 0 ? n : VOLUME_FADE_MS;
  }

  /** Stop any fade. `restore` puts the pre-fade level back (a cancelled fade-out), and answers with
   *  it when it does; a user taking over passes false. */
  cancelFade(restore: boolean): number | null {
    const level = this.stopTakingRestore();
    if (!restore || level == null || !this.deps.connected()) return null;
    void this.fadeVolumeWrite(level);
    return level;
  }

  /** Stop the timers and hand back the level to restore, if a fade-out ran (the sleep action fired). */
  stopTakingRestore(): number | null {
    this.endRamp();
    if (this.fadeStartTimeout) clearTimeout(this.fadeStartTimeout);
    this.fadeStartTimeout = null;
    const level = this.fadeRestore;
    this.fadeRestore = null;
    return level;
  }

  /**
   * THE CONNECTION IS CLOSING UNDER A FADE (0.20.0; the app quits, or another takes over): the level
   * it was to end at goes out at once, the one a fade-out puts back or the one a fade-in goes up to.
   * Closed without it, the streamer stayed at whatever step the fade had come to. The write is on
   * its way when this returns, so nothing has to wait for it.
   */
  finish(): void {
    const target = this.fadeTarget;
    const level = this.stopTakingRestore() ?? target;
    if (level != null && this.deps.connected()) void this.fadeVolumeWrite(level).catch(() => {});
  }

  async fadeVolumeWrite(percent: number): Promise<void> {
    this.fadeWriting = true;
    try {
      await this.deps.write(percent);
    } finally {
      this.fadeWriting = false;
    }
  }

  private endRamp(): void {
    if (this.fadeTick) clearInterval(this.fadeTick);
    this.fadeTick = null;
    this.fadeTarget = null;
    this.rampOver?.();
    this.rampOver = null;
  }

  /** Ramp the pre-amp volume to `to` over `ms`, one step per second, from the reported level or
   *  the one given. Resolves when done or cancelled. `asked` are levels already written, whose
   *  reports may still come. */
  private rampVolume(
    to: number,
    ms: number,
    asked: number[] = [],
    from = this.deps.level(),
  ): Promise<void> {
    this.endRamp();
    this.lastHeard = this.deps.level();
    this.unheard = asked.filter((level) => level !== this.lastHeard);
    if (from == null || from === to) return Promise.resolve();
    const steps = Math.max(3, Math.round(ms / 1000));
    const stepMs = ms / steps;
    let i = 0;
    this.deps.log(`fade ${from}% → ${to}% over ${Math.round(ms / 1000)}s`);
    return new Promise((resolve) => {
      this.rampOver = resolve;
      this.fadeTick = setInterval(() => {
        i += 1;
        const level = Math.round(from + ((to - from) * i) / steps);
        if (level !== this.unheard.at(-1)) this.unheard.push(level);
        // a step the connection refuses (it dropped for a moment) is logged there; the next goes on
        void this.fadeVolumeWrite(level).catch(() => {});
        if (i >= steps) this.endRamp();
      }, stepMs);
    });
  }

  /** A wake schedule's fade-in: ramp from the pre-set low level (FADE_FLOOR) up to `target`. */
  async fadeInTo(target: number): Promise<void> {
    this.fadeRestore = null;
    const over = this.rampVolume(target, this.fadeMs(), [FADE_FLOOR]);
    if (this.fadeTick) this.fadeTarget = target;
    await over;
  }

  /**
   * A countdown's fade-out: ramp to near-silence over the last stretch before an action
   * `ms` from now, ending a beat BEFORE it so the last step (near silence) lands instead of
   * racing the action's cleanup; a timer shorter than the fade ramps from now. `putBack` is the
   * level an earlier fade-out was just cut short for (cancelFade): one that starts at once starts
   * from it, since the streamer still reports the lowered one.
   */
  armFadeOut(ms: number, putBack: number | null = null): void {
    if (this.fadeStartTimeout) clearTimeout(this.fadeStartTimeout);
    this.fadeStartTimeout = null;
    const fadeMs = Math.min(this.fadeMs(), Math.max(0, ms - 1000));
    if (fadeMs <= 0) return;
    const wait = Math.max(0, ms - fadeMs - 1000);
    this.fadeStartTimeout = setTimeout(() => {
      this.fadeStartTimeout = null;
      if (this.deps.asleep()) return;
      const atOnce = wait === 0 && putBack != null;
      this.fadeRestore = atOnce ? putBack : this.deps.level();
      const asked = atOnce ? [...this.unheard, putBack] : [];
      void this.rampVolume(FADE_FLOOR, fadeMs, asked, this.fadeRestore);
    }, wait);
  }

  /** A fade-out still waiting to begin, set again for an action `ms` from now (the computer slept
   *  meanwhile). One already running, or ended by a person, stays as it is. */
  resetFadeOut(ms: number): void {
    if (this.fadeStartTimeout) this.armFadeOut(ms);
  }
}
