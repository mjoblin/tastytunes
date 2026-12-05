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
 * address, so on a tablet it falls to a silent video, two seconds of black at 16 px, muted, played
 * inline on a loop (the way a page keeps a phone's screen on where no lock is offered). A browser
 * starts the video only from a touch: until one comes it is waiting, and the next touch's lift
 * starts it (the lift, a real one: the page's own clicks, display/fastTap, aren't). Hidden, the
 * browser lets go of both; in front again, it is taken again. How it holds, for a leg to read.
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
    let video: HTMLVideoElement | null = null;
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
      if (!video) {
        video = document.createElement("video");
        video.muted = true;
        video.loop = true;
        video.playsInline = true;
        video.setAttribute("playsinline", "");
        video.setAttribute("muted", "");
        video.setAttribute("aria-hidden", "true");
        video.style.cssText =
          "position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:0;top:0";
        video.src = silent;
        document.body.appendChild(video);
      }
      try {
        await video.play();
        if (live) setHow("video");
      } catch {
        // a browser starts a video only from a touch: the next lift starts it
        if (live) setHow("waiting");
        if (!armed) {
          armed = true;
          window.addEventListener("pointerup", onTouch, { capture: true, once: true });
        }
      }
    };
    const onTouch = (): void => {
      armed = false;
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
      window.removeEventListener("pointerup", onTouch, { capture: true });
      void sentinel?.release().catch(() => {});
      if (video) {
        video.pause();
        video.remove();
      }
    };
  }, [hold]);
  return how;
}
