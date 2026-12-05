/// <reference types="vite/client" />
import { useEffect, useState } from "react";
import silent from "./media/silent.mp4?inline";
import { mayReplay, type AwakeHow } from "./awake";

/** The wake lock's part of the browser, where it offers one (a secure page). */
type WakeLockSentinelLike = {
  release(): Promise<void>;
  addEventListener(t: "release", f: () => void): void;
};
type WakeLockLike = { request(type: "screen"): Promise<WakeLockSentinelLike> };

/**
 * HOLDING A SECOND SCREEN ON (display/awake says when): the browser's own wake lock where it offers
 * one, which it does only to a secure page; the page is served on the local network's plain
 * address, so on a tablet it falls to a silent video: a minute of black at 16 px and 24 frames a
 * second with a silent sound track (H.264 constrained baseline, AAC), played inline.
 *
 * WHAT SAFARI HOLDS THE SCREEN ON FOR (WebKit's HTMLMediaElement shouldDisableSleep, mediaType;
 * the AVFoundation player's layer and sleep): a video playing with its time advancing, not looping
 * and not ended, with sound (a video and an audio track, not muted), on a page in front; and on an
 * iPad the system player's own hold wants the picture attached, which a video outside the viewport
 * loses. So: never muted (its track is silence), never looping (stepped back once near its end, so
 * the hold stands for most of a minute at a time), and drawn INSIDE the viewport, two pixels in a
 * corner at a trace of opacity (never hidden, never displayed none). The first try was muted and
 * looping, the second parked off the page's edge; an iPad slept through both.
 *
 * THE STATE IS THE VIDEO'S OWN: its playing event holds, and its pause, end or error is played
 * again at once (a video a touch has started plays again without one), a few times a minute at most
 * (display/awake mayReplay); refused, or past that, it waits for a touch again.
 *
 * ITS SOUND IS AMBIENT where the browser lets a page say so (navigator.audioSession): mixed in,
 * never taking the tablet's audio. Taking it, the video paused other sound on the tablet, showed in
 * its Now Playing (a player on the lock screen, its play button for a silence), and drew a pair of
 * wireless headphones over from another device, which took them back, its pause played again: the
 * two fought over them. With sound a browser starts it only from a touch: until one comes it is waiting,
 * and the next real lift starts it (the page's own clicks, display/fastTap, aren't). Hidden, the
 * browser lets go of both; in front again, it is taken again.
 */
export function useKeepAwake(hold: boolean): AwakeHow | null {
  const [how, setHow] = useState<AwakeHow | null>(null);
  useEffect(() => {
    if (!hold) {
      setHow(null);
      return;
    }
    let live = true;
    let sentinel: WakeLockSentinelLike | null = null;
    let armed = false;
    const lock = (navigator as Navigator & { wakeLock?: WakeLockLike }).wakeLock;
    const v = silentVideo();
    const waitForTouch = (): void => {
      if (live) setHow("waiting");
      if (armed) return;
      armed = true;
      // a touch's lift: its touchend, and its pointerup, whichever the browser counts
      window.addEventListener("touchend", onTouch, { capture: true });
      window.addEventListener("pointerup", onTouch, { capture: true });
    };
    const playVideo = (): void => {
      v.play().catch(() => {
        // a browser starts a video with sound only from a touch: the next lift starts it
        waitForTouch();
      });
    };
    // the video's own word: playing holds; a pause, its end or an error is played again
    const onPlaying = (): void => {
      if (live) setHow("video");
    };
    const onStopped = (): void => {
      if (!live || document.visibilityState !== "visible") return;
      setHow("waiting");
      // played again unasked a few times a minute at most; past that, a tap starts it
      const now = Date.now();
      if (!mayReplay(replays, now)) return waitForTouch();
      replays = [...replays.filter((t) => now - t < 60_000), now];
      playVideo();
    };
    const start = async (): Promise<void> => {
      if (!live || document.visibilityState !== "visible") return;
      if (lock) {
        try {
          sentinel = await lock.request("screen");
          if (!live) return void sentinel.release().catch(() => {});
          sentinel.addEventListener("release", () => {
            sentinel = null;
            if (live) setHow(null);
          });
          setHow("lock");
          return;
        } catch {
          // refused (no touch yet, or not allowed here): the video's way
        }
      }
      playVideo();
    };
    const onTouch = (): void => {
      if (!armed) return;
      armed = false;
      window.removeEventListener("touchend", onTouch, { capture: true });
      window.removeEventListener("pointerup", onTouch, { capture: true });
      void start();
    };
    const onVisible = (): void => {
      if (document.visibilityState === "visible" && !sentinel) void start();
    };
    v.addEventListener("playing", onPlaying);
    v.addEventListener("pause", onStopped);
    v.addEventListener("ended", onStopped);
    v.addEventListener("error", onStopped);
    void start();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("touchend", onTouch, { capture: true });
      window.removeEventListener("pointerup", onTouch, { capture: true });
      // its listeners off before its pause, so letting go isn't taken for a stop to play through
      v.removeEventListener("playing", onPlaying);
      v.removeEventListener("pause", onStopped);
      v.removeEventListener("ended", onStopped);
      v.removeEventListener("error", onStopped);
      void sentinel?.release().catch(() => {});
      v.pause();
    };
  }, [hold]);
  return how;
}

/** How long before its end the video is stepped back to its start: once a minute, never a loop. */
const STEP_BACK_BEFORE_S = 1.5;

/** When the video was last played again unasked (mayReplay counts the last minute's). */
let replays: number[] = [];

/** The page's audio, said to be ambient where the browser lets it (navigator.audioSession, not
 *  only on a secure page): mixed with the tablet's other sound, never taking it. */
type AudioSessionLike = { type: string };
function soundAmbient(): void {
  const session = (navigator as Navigator & { audioSession?: AudioSessionLike }).audioSession;
  if (!session) return;
  try {
    session.type = "ambient";
  } catch {
    // a browser that refuses the type: the video's sound takes the audio, as before
  }
}

/** ONE VIDEO FOR THE PAGE'S LIFE, paused when let go and played again when held: a browser lets a
 *  video a touch has started play again without one, where a new one would wait for another. */
let video: HTMLVideoElement | null = null;
function silentVideo(): HTMLVideoElement {
  if (video) return video;
  soundAmbient();
  const v = document.createElement("video");
  v.playsInline = true;
  v.setAttribute("playsinline", "");
  v.setAttribute("title", "TastyTunes");
  v.setAttribute("aria-hidden", "true");
  v.setAttribute("data-page-awake-video", "");
  // inside the viewport, two pixels in a corner at a trace of opacity: outside it, an iPad's
  // player detaches its picture and its own hold with it; never hidden or displayed none
  v.style.cssText =
    "position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:1";
  // never at its end (an ended video holds nothing), and never a loop: back to the start once,
  // near the end of its minute
  v.addEventListener("timeupdate", () => {
    if (Number.isFinite(v.duration) && v.currentTime > v.duration - STEP_BACK_BEFORE_S)
      v.currentTime = 0;
  });
  v.src = silent;
  document.body.appendChild(v);
  video = v;
  return v;
}
