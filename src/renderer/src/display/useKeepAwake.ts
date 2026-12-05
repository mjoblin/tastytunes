/// <reference types="vite/client" />
import { useEffect, useState } from "react";
import silent from "./media/silent.mp4?inline";
import type { AwakeHow } from "./awake";

/** The wake lock's part of the browser, where it offers one (a secure page). */
type WakeLockSentinelLike = {
  release(): Promise<void>;
  addEventListener(t: "release", f: () => void): void;
};
type WakeLockLike = { request(type: "screen"): Promise<WakeLockSentinelLike> };

/**
 * HOLDING A SECOND SCREEN ON (display/awake says when): the browser's own wake lock where it offers
 * one, which it does only to a secure page; the page is served on the local network's plain
 * address, so on a tablet it falls to a silent video, two seconds of black at 16 px with a silent
 * sound track, played inline (the way a page keeps a phone's screen on where no lock is offered).
 * SAFARI HOLDS THE DISPLAY ONLY FOR A VIDEO WITH SOUND, NOT LOOPING, ON THE PAGE: a muted video is
 * taken for a moving picture, a looping one is never held, and one hidden holds the system but not
 * the display. The first try was all three, and an iPad still locked mid-album (muted, it even
 * started with no touch, so the page thought it held). So: never muted (its track is silence),
 * kept from its end by stepping back near its start rather than looping, and drawn on the page off
 * its edge. With sound it starts only from a touch: until one comes it is waiting, and the next
 * touch's lift starts it (a real one: the page's own clicks, display/fastTap, aren't). Hidden, the
 * browser lets go of both; in front again, it is taken again. How it holds, for a leg to read.
 */
/** ONE VIDEO FOR THE PAGE'S LIFE, paused when let go and played again when held: a browser lets a
 *  video a touch has started play again without one, where a new one would wait for another. */
let video: HTMLVideoElement | null = null;
function silentVideo(): HTMLVideoElement {
  if (video) return video;
  const v = document.createElement("video");
  v.playsInline = true;
  v.setAttribute("playsinline", "");
  v.setAttribute("title", "TastyTunes");
  v.setAttribute("aria-hidden", "true");
  // on the page, off its edge (hidden, it would hold the system but not the display)
  v.style.cssText =
    "position:absolute;left:-100%;top:-100%;width:16px;height:16px;pointer-events:none";
  // never at its end (an ended video holds nothing): back near its start, never a loop
  v.addEventListener("timeupdate", () => {
    if (v.currentTime > 0.5) v.currentTime = Math.random() * 0.25;
  });
  v.src = silent;
  document.body.appendChild(v);
  video = v;
  return v;
}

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
      try {
        await silentVideo().play();
        if (live) setHow("video");
      } catch {
        // a browser starts a video only from a touch: the next lift starts it
        if (live) setHow("waiting");
        if (!armed) {
          armed = true;
          // a touch's lift: its touchend, and its pointerup, whichever the browser counts
          window.addEventListener("touchend", onTouch, { capture: true });
          window.addEventListener("pointerup", onTouch, { capture: true });
        }
      }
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
    void start();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("touchend", onTouch, { capture: true });
      window.removeEventListener("pointerup", onTouch, { capture: true });
      void sentinel?.release().catch(() => {});
      video?.pause();
    };
  }, [hold]);
  return how;
}
