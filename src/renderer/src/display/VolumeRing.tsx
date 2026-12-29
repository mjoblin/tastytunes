import { useEffect, useReducer, useRef, useState } from "react";
import { cx } from "@/lib/format";
import { volumeRatio } from "@/components/playback/VolumeDial";
import { CloseButton } from "@/components/controls/CloseButton";
import { stepVolume } from "./control";
import { useOneFinger } from "./oneFinger";
import { sayPress } from "./pagePress";
import { outOfCenter, STEP_DEG, turnBetween } from "./volumeTurn";
import { volumeAsk, type VolumeAsk } from "./volumeAsk";

/**
 * THE VOLUME RING (0.18.0): a finger turns a ring, as the streamer's own knob turns, where the
 * minus and plus take a tap a step. Opened from the level between them, on a screen allowed to
 * change the volume; in the phone remote, its dial, always there (display/PageRemote RemoteDial).
 * The ring is the window's arc made large (volumeRatio: full at the volume limit, the app going no
 * louder). It draws the level the finger has asked for as the finger moves, the streamer's report a
 * faint mark until it catches up, and sends what is owed as one counted step change at the window
 * slider's pace (display/volumeAsk): steps, so main's one command path and its limit apply
 * (decisions/0017).
 */

/** The arc: 270 degrees from the lower left round to the lower right, the gap at the bottom. */
const START = 135;
const SWEEP = 270;

/** Where on the arc a ratio sits, in degrees clockwise from the right. */
const angleOf = (ratio: number): number => START + SWEEP * ratio;

/** A screen's ask of the volume (display/volumeAsk), told the streamer's level and the limit as the
 *  line reports them, drawn again as it changes, and let go when it isn't `live` (the ring closed,
 *  the dial gone). Steps the app never answered are said over the buttons, as any press's (a busy
 *  answer is asked again by the ask itself, and says nothing). */
export function useVolumeAsk(level: number | null, limit: number | null, live: boolean): VolumeAsk {
  const [, drew] = useReducer((n: number) => n + 1, 0);
  const [ask] = useState(() =>
    volumeAsk(level, limit, {
      send: (up, count) =>
        stepVolume(up, count).then((answer) => {
          if (answer == null) sayPress(null);
          return answer;
        }),
      heard: drew,
    }),
  );
  useEffect(() => ask.report(level, limit), [ask, level, limit]);
  useEffect(() => {
    if (!live) ask.close();
  }, [live, ask]);
  useEffect(() => () => ask.close(), [ask]);
  return ask;
}

/**
 * THE RING ITSELF, turned by a finger: the window's arc made large, filled to the level asked for
 * as the finger moves (nothing gliding while it is down), a knob there, the streamer's report a
 * fainter knob until it catches up, the number inside. A slider to the page (the remote's standing
 * controls are pressed, never swallowed, display/touch) and to the keys: the arrows step it as the
 * minus and the plus do.
 */
export function VolumeTurn({
  level,
  limit,
  ask,
  live = true,
  caption = true,
  muted = false,
  className,
}: {
  /** The streamer's level as the line reports it (0 to 100), or null on Control Bus. */
  level: number | null;
  /** The app's volume limit, as the line carries it (a page isn't sent the app's settings for
   *  it); null for none. */
  limit: number | null;
  /** The screen's ask (useVolumeAsk): what the turn asks for, and what is drawn. */
  ask: VolumeAsk;
  /** The ring takes touches: one closing lets go of a finger still on it. */
  live?: boolean;
  /** The limit's line under the number (the ring's; the remote's dial is too small to read it). */
  caption?: boolean;
  /** Muted: the level drawn dimmed, as the arc in the capsule draws it. */
  muted?: boolean;
  className?: string;
}): React.JSX.Element {
  const ceiling = limit ?? 100;
  const ring = useRef<SVGSVGElement | null>(null);
  const last = useRef<{ angle: number | null; travel: number } | null>(null);
  // ONE FINGER TURNS IT (display/oneFinger): with two, each move was measured from the other's
  // angle, and the turn swung by up to half a circle
  const finger = useOneFinger(live, () => {
    last.current = null;
    ask.lift();
  });
  /** The finger's angle round the ring, or null near its middle (volumeTurn's DEAD_CENTER). */
  const angleAt = (e: React.PointerEvent): number | null => {
    const box = ring.current!.getBoundingClientRect();
    const x = e.clientX - (box.left + box.width / 2);
    const y = e.clientY - (box.top + box.height / 2);
    return outOfCenter(x, y, box.width / 2) ? (Math.atan2(y, x) * 180) / Math.PI : null;
  };
  const turn = (e: React.PointerEvent): void => {
    const was = last.current;
    if (!was || !finger.is(e.pointerId)) return;
    const angle = angleAt(e);
    // near the middle nothing counts, and a finger coming out starts afresh where it comes out
    if (angle == null || was.angle == null) {
      last.current = { angle, travel: was.travel };
      return;
    }
    const travel = was.travel + turnBetween(was.angle, angle);
    const turned = Math.trunc(travel / STEP_DEG);
    last.current = { angle, travel: travel - turned * STEP_DEG };
    // the ask holds it between nothing and the limit, and draws it at once
    if (turned !== 0) ask.bump(turned);
  };
  const letGo = (e: React.PointerEvent): void => finger.lift(e.pointerId);

  const R = 120;
  const C = 2 * Math.PI * R;
  const asked = ask.asked();
  // what the finger asked for while it asks, else the streamer's report
  const shown = asked ?? level;
  const ratio = volumeRatio(shown, limit);
  const knob = (r: number): { x: number; y: number } => {
    const a = (angleOf(r) * Math.PI) / 180;
    return { x: 150 + R * Math.cos(a), y: 150 + R * Math.sin(a) };
  };
  const here = knob(ratio);
  // the streamer's report, faint, while it hasn't caught up with the ask
  const behind =
    asked != null && level != null && level !== asked ? knob(volumeRatio(level, limit)) : null;
  // nothing glides under a finger: the arc follows it in the same frame
  const glide = ask.held() ? "" : "transition-[stroke-dasharray,opacity] duration-200";
  return (
    <svg
      ref={ring}
      data-page-volume-turn
      data-asking={asked != null || undefined}
      role="slider"
      aria-label="Volume"
      aria-valuemin={0}
      aria-valuemax={ceiling}
      aria-valuenow={shown ?? undefined}
      tabIndex={0}
      viewBox="0 0 300 300"
      className={cx(
        "touch-none rounded-full outline-none focus-kbd:ring-2 focus-kbd:ring-gold/60",
        className,
      )}
      onKeyDown={(e) => {
        const up = e.key === "ArrowUp" || e.key === "ArrowRight";
        if (!up && e.key !== "ArrowDown" && e.key !== "ArrowLeft") return;
        e.preventDefault();
        ask.bump(up ? 1 : -1);
      }}
      onPointerDown={(e) => {
        if (!finger.take(e)) return;
        last.current = { angle: angleAt(e), travel: 0 };
        ask.press();
      }}
      onPointerMove={turn}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      onLostPointerCapture={letGo}
    >
      <g transform={`rotate(${START} 150 150)`}>
        <circle
          cx="150"
          cy="150"
          r={R}
          fill="none"
          strokeWidth="18"
          strokeLinecap="round"
          className="stroke-edge2"
          strokeDasharray={`${(C * SWEEP) / 360} ${C}`}
        />
        <circle
          cx="150"
          cy="150"
          r={R}
          fill="none"
          strokeWidth="18"
          strokeLinecap="round"
          className={cx("stroke-gold", glide, muted && "opacity-40")}
          strokeDasharray={`${((C * SWEEP) / 360) * ratio} ${C}`}
        />
      </g>
      {behind && <circle cx={behind.x} cy={behind.y} r="15" className="fill-ink/25" />}
      {shown != null && <circle cx={here.x} cy={here.y} r="17" className="fill-ink" />}
      <text
        x="150"
        y={caption ? 158 : 168}
        textAnchor="middle"
        className={cx(
          "font-mono tabular-nums",
          caption ? "text-[52px]" : "text-[64px]",
          muted ? "fill-faint" : "fill-ink",
        )}
        data-page-volume-number
      >
        {shown ?? "–"}
      </text>
      {caption && (
        <text
          x="150"
          y="196"
          textAnchor="middle"
          className="fill-faint font-mono text-[13px] uppercase tracking-[0.12em]"
        >
          {limit != null ? `Limit ${limit}` : "Volume"}
        </text>
      )}
    </svg>
  );
}

/** The ring opened over the page from the level, with its title and a word on turning it. */
export function VolumeRing({
  level,
  limit,
  muted,
  open,
  faded,
  onClose,
}: {
  /** The streamer's level as the line reports it (0 to 100), or null on Control Bus. */
  level: number | null;
  /** The app's volume limit, as the line carries it; null for none. */
  limit: number | null;
  muted: boolean;
  open: boolean;
  faded: string;
  onClose(): void;
}): React.JSX.Element {
  const ask = useVolumeAsk(level, limit, open);
  return (
    <>
      {open && <div className="absolute inset-0 z-[55]" onClick={onClose} />}
      {/* centered by a box of its own: the card's fade moves it, and had taken the place of the
          half of its height it stood back by */}
      <div className="pointer-events-none absolute inset-0 z-[56] grid place-items-center">
        <div
          data-page-volume-ring={open || undefined}
          className={cx(
            "flex w-[min(22rem,calc(100%_-_2rem))] flex-col items-center gap-3 rounded-3xl bg-panel/90 p-4 pb-6 shadow-2xl ring-1 ring-edge backdrop-blur-md select-none",
            open && "pointer-events-auto",
            faded,
          )}
        >
          <div className="flex w-full items-center justify-between">
            <span className="pl-2 text-[15px] font-medium text-ink">Volume</span>
            <CloseButton label="Close the volume" onClick={onClose} />
          </div>
          {/* as tall as leaves its title and its words on a phone on its side */}
          <VolumeTurn
            level={level}
            limit={limit}
            muted={muted}
            ask={ask}
            live={open}
            className="aspect-square w-[min(17rem,70vw,calc(100dvh-10.5rem))]"
          />
          <p className="text-center text-[14px] text-dim">Turn the ring to change the volume.</p>
        </div>
      </div>
    </>
  );
}
