import { useEffect, useRef, useState } from "react";

/**
 * ONE FINGER ON A CONTROL (0.18.0: the volume's fader and ring share it). The first finger down
 * moves the control, the rest ignored: with two, each move was measured from the other's place.
 * A LIFT THAT NEVER CAME HOLDS NOTHING UP, as on the seek bar: an iPad takes a touch away without
 * telling the page (a sideways drag low on the screen switches apps), and the fader then ignored
 * every finger after it until the page was loaded again. So a finger is let go when its capture is
 * lost without a lift, when the buttons go, and when another goes down that shows it is gone: the
 * same pointer down again, the first of its touches (a primary one, which it can't be while
 * another is on the screen), or its own capture no longer held.
 */
export interface OneFinger {
  /** A finger down on the control: whether it is the one that moves it now. */
  take(e: FingerDown): boolean;
  /** Whether this pointer is the one moving it. */
  is(pointerId: number): boolean;
  /** This pointer lifted, canceled, or its capture lost: `lifted`, once, when it was the one. */
  lift(pointerId: number): void;
  /** The control gone from under it: `lifted`, when a finger was on it. */
  drop(): void;
}

/** What a pointerdown says of its finger. */
export interface FingerDown {
  pointerId: number;
  isPrimary: boolean;
  currentTarget: Pick<Element, "setPointerCapture" | "hasPointerCapture">;
}

export function oneFinger(lifted: () => void): OneFinger {
  let finger: { id: number; captured: boolean } | null = null;
  const letGo = (): void => {
    finger = null;
    lifted();
  };
  return {
    take(e) {
      if (finger) {
        const gone =
          e.isPrimary ||
          e.pointerId === finger.id ||
          (finger.captured && !e.currentTarget.hasPointerCapture(finger.id));
        if (!gone) return false;
        letGo();
      }
      // the control keeps the finger as it travels off it; a pointer the browser no longer tracks
      // can't be captured, and the drag goes on without
      let captured = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        captured = false;
      }
      finger = { id: e.pointerId, captured };
      return true;
    },
    is: (pointerId) => finger?.id === pointerId,
    lift: (pointerId) => {
      if (finger?.id === pointerId) letGo();
    },
    drop: () => {
      if (finger) letGo();
    },
  };
}

/** The control's one finger, let go as the control does (`live` false: the page's buttons gone). */
export function useOneFinger(live: boolean, lifted: () => void): OneFinger {
  const heard = useRef(lifted);
  heard.current = lifted;
  const [finger] = useState(() => oneFinger(() => heard.current()));
  useEffect(() => {
    if (!live) finger.drop();
  }, [live, finger]);
  return finger;
}
