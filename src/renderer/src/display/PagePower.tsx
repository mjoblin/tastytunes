import { useEffect, useRef, useState } from "react";
import { Power } from "lucide-react";
import { cx } from "@/lib/format";
import { steer, wasDone } from "./control";
import { dropWhenAway, holdPress, RING_BACK_MS, STANDBY_HOLD_MS, type HoldPress } from "./hold";
import { HOLD_BUTTON, PASSING_LINE_MS, discFace, type Say } from "./pagePress";

/**
 * THE POWER DISC (0.18.0, display/PageTransport's seams): standby by a hold, at the end of the
 * strip as in the window's playback bar (display/hold the rules).
 */

/** What the line above the buttons says while power is held, once the hold is full, and after a
 *  press too short. */
const HOLDING_HINT = "Keep holding for standby";
const LET_GO_HINT = "Let go for standby";
const SHORT_HINT = "Hold to put the streamer in standby";
/** What it says when the app didn't put the streamer in standby. */
const STANDBY_REFUSED = "TastyTunes couldn't put the streamer in standby.";

/** The hold ring's circle: 3px, just outside the disc's edge, in a box 5px wider all round. */
const RING_R = 30.5;
const RING_LENGTH = 2 * Math.PI * RING_R;
type RingPhase = "rest" | "filling" | "full" | "back";

/**
 * STANDBY, BY A HOLD: the window's own standby (network standby, so the screen's Wake brings the
 * streamer back), sent only as the finger lifts from a press that has lasted STANDBY_HOLD_MS, the
 * ring full round the disc and the line above saying to let go. A press let go before it sends
 * nothing, the ring going back and the line above saying how; so does a full one that never lifts
 * on the disc: a finger or pointer leaving it, the page hidden or behind another window
 * (display/hold), or the buttons gone (`live`: a lift the page never heard, let go by the page's
 * minute, display/touch). No click and no key sends it. The press is the finger's own
 * (display/touch keeps a press that only shows the buttons from it whole, as the seek bar's).
 */
export function PowerDisc({
  live,
  say,
  size = "side",
}: {
  live: boolean;
  say: Say;
  /** The display's own size, or the phone remote's bottom row's (display/PageRemote). */
  size?: "side" | "bar";
}): React.JSX.Element {
  const [ring, setRing] = useState<RingPhase>("rest");
  const press = useRef<HoldPress | null>(null);
  useEffect(() => {
    const held = holdPress(STANDBY_HOLD_MS, {
      full: () => {
        setRing("full");
        say(LET_GO_HINT);
      },
      held: () => {
        // the ring lets go with the finger
        setRing("rest");
        say(null);
        void steer("standby").then((answer) => {
          if (!wasDone(answer)) say(STANDBY_REFUSED, PASSING_LINE_MS);
        });
      },
      short: () => {
        setRing("back");
        say(SHORT_HINT, PASSING_LINE_MS);
      },
      dropped: () => {
        setRing("back");
        say(null);
      },
    });
    press.current = held;
    const unwatch = dropWhenAway(held);
    return () => {
      unwatch();
      held.stop();
      say(null);
    };
  }, [say]);
  useEffect(() => {
    if (!live) press.current?.drop();
  }, [live]);
  return (
    <button
      type="button"
      data-page-hold="standby"
      aria-label="Standby"
      onPointerDown={(e) => {
        if (!e.isPrimary || (e.pointerType === "mouse" && e.button !== 0)) return;
        // a finger is held to the control it went down on: let go, so leaving the disc ends the
        // press for a finger as it does for a pointer
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          e.currentTarget.releasePointerCapture(e.pointerId);
        say(HOLDING_HINT);
        setRing("filling");
        press.current?.down();
      }}
      onPointerUp={() => press.current?.lift()}
      onPointerLeave={() => press.current?.leave()}
      onPointerCancel={() => press.current?.leave()}
      // a long press is a menu's or a callout's on some tablets
      onContextMenu={(e) => e.preventDefault()}
      className={cx(HOLD_BUTTON, "[-webkit-touch-callout:none]")}
    >
      <span className={discFace(size, false)}>
        <Power size={size === "bar" ? 18 : 22} />
        {/* the hold's ring round the disc, its drawing scaled with the disc */}
        <svg
          aria-hidden
          viewBox="0 0 66 66"
          className={cx(
            "pointer-events-none absolute -top-[5px] -left-[5px] -rotate-90 text-accent",
            size === "bar" ? "h-[54px] w-[54px]" : "h-[66px] w-[66px]",
          )}
        >
          <circle
            cx="33"
            cy="33"
            r={RING_R}
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeDasharray={RING_LENGTH}
            strokeDashoffset={ring === "filling" || ring === "full" ? 0 : RING_LENGTH}
            style={{
              transition:
                ring === "filling"
                  ? `stroke-dashoffset ${STANDBY_HOLD_MS}ms linear`
                  : ring === "back"
                    ? `stroke-dashoffset ${RING_BACK_MS}ms ease-out`
                    : "none",
            }}
          />
        </svg>
      </span>
    </button>
  );
}
