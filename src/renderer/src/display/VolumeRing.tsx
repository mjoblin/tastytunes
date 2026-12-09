import { useEffect, useRef, useState } from "react";
import { cx } from "@/lib/format";
import { volumeRatio } from "@/components/playback/VolumeDial";
import { CloseButton } from "@/components/controls/CloseButton";
import { steer } from "./control";
import { outOfCenter, STEP_DEG, turnBetween } from "./volumeTurn";
import { volumeSteps } from "./volumeSteps";

/**
 * THE VOLUME RING (0.18.0): a finger turns a ring, as the streamer's own knob turns, where the
 * minus and plus take a tap a step. Opened from the level between them, on a screen allowed to
 * change the volume; in the phone remote, its dial, always there (display/PageRemote RemoteDial). The ring is the window's arc made large (volumeRatio: full at the volume
 * limit, the app going no louder), filled to the streamer's level as the line reports it; a turn
 * owes a step for each STEP_DEG of travel, sent one at a time at the buttons' pace and waiting out
 * the route's cap when it answers busy, a faint knob showing where the finger has asked to go. The
 * steps are the minus's and the plus's own verbs, so main's one command path and its limit apply
 * (decisions/0017).
 */

/** The arc: 270 degrees from the lower left round to the lower right, the gap at the bottom. */
const START = 135;
const SWEEP = 270;

/** Where on the arc a ratio sits, in degrees clockwise from the right. */
const angleOf = (ratio: number): number => START + SWEEP * ratio;

/**
 * THE RING ITSELF, turned by a finger: the window's arc made large, filled to the level, a knob at
 * the level and a fainter one where the turn has asked to go, the number inside. The steps a turn
 * owes are sent while it is `live` (the ring open, the remote's dial shown) and forgotten when it
 * isn't. A slider to the page (the remote's standing controls are pressed, never swallowed,
 * display/touch) and to the keys: the arrows step it as the minus and the plus do.
 */
export function VolumeTurn({
  level,
  limit,
  live,
  caption = true,
  muted = false,
  className,
}: {
  /** The streamer's level as the line reports it (0 to 100), or null on Control Bus. */
  level: number | null;
  /** The app's volume limit, as the line carries it (a page isn't sent the app's settings for
   *  it); null for none. */
  limit: number | null;
  live: boolean;
  /** The limit's line under the number (the ring's; the remote's dial is too small to read it). */
  caption?: boolean;
  /** Muted: the level drawn dimmed, as the arc in the capsule draws it. */
  muted?: boolean;
  className?: string;
}): React.JSX.Element {
  const ceiling = limit ?? 100;
  const ring = useRef<SVGSVGElement | null>(null);
  // the steps a turn owes, sent one at a time at the route's pace, a closed ring's forgotten
  // (display/volumeSteps)
  const [owed, setOwed] = useState(0);
  const [steps] = useState(() =>
    volumeSteps((up) => steer(up ? "volumeUp" : "volumeDown"), setOwed),
  );
  useEffect(() => {
    if (!live) steps.close();
  }, [live, steps]);
  useEffect(() => () => steps.close(), [steps]);

  const last = useRef<{ angle: number | null; travel: number } | null>(null);
  // ONE FINGER TURNS IT: the first down, the rest ignored (with two, each move was measured from
  // the other's angle, and the turn swung by up to half a circle)
  const finger = useRef<number | null>(null);
  /** The finger's angle round the ring, or null near its middle (volumeTurn's DEAD_CENTER). */
  const angleAt = (e: React.PointerEvent): number | null => {
    const box = ring.current!.getBoundingClientRect();
    const x = e.clientX - (box.left + box.width / 2);
    const y = e.clientY - (box.top + box.height / 2);
    return outOfCenter(x, y, box.width / 2) ? (Math.atan2(y, x) * 180) / Math.PI : null;
  };
  const target = level == null ? null : Math.max(0, Math.min(ceiling, level + owed));
  /** Owe `turned` steps more, never past the limit or under nothing where the level is known. */
  const oweMore = (turned: number): void => {
    let next = steps.owed() + turned;
    if (level != null) next = Math.max(-level, Math.min(ceiling - level, next));
    steps.owe(next);
  };
  const turn = (e: React.PointerEvent): void => {
    const was = last.current;
    if (!was || e.pointerId !== finger.current) return;
    const angle = angleAt(e);
    // near the middle nothing counts, and a finger coming out starts afresh where it comes out
    if (angle == null || was.angle == null) {
      last.current = { angle, travel: was.travel };
      return;
    }
    const travel = was.travel + turnBetween(was.angle, angle);
    const turned = Math.trunc(travel / STEP_DEG);
    last.current = { angle, travel: travel - turned * STEP_DEG };
    if (turned !== 0) oweMore(turned);
  };

  const R = 120;
  const C = 2 * Math.PI * R;
  const ratio = volumeRatio(level, limit);
  const knob = (r: number): { x: number; y: number } => {
    const a = (angleOf(r) * Math.PI) / 180;
    return { x: 150 + R * Math.cos(a), y: 150 + R * Math.sin(a) };
  };
  const here = knob(ratio);
  const there = target == null ? null : knob(volumeRatio(target, limit));
  const shown = owed !== 0 ? target : level;
  return (
    <svg
      ref={ring}
      data-page-volume-turn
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
        oweMore(up ? 1 : -1);
      }}
      onPointerDown={(e) => {
        if (finger.current != null) return;
        finger.current = e.pointerId;
        // the ring keeps the finger as it travels off it; a pointer the browser no longer
        // tracks can't be captured, and the turn goes on without
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // turned without the capture
        }
        last.current = { angle: angleAt(e), travel: 0 };
      }}
      onPointerMove={turn}
      onPointerUp={(e) => {
        if (e.pointerId !== finger.current) return;
        finger.current = null;
        last.current = null;
      }}
      onPointerCancel={(e) => {
        if (e.pointerId !== finger.current) return;
        finger.current = null;
        last.current = null;
      }}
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
          className={cx(
            "stroke-gold transition-[stroke-dasharray,opacity] duration-200",
            muted && "opacity-40",
          )}
          strokeDasharray={`${((C * SWEEP) / 360) * ratio} ${C}`}
        />
      </g>
      {there && owed !== 0 && <circle cx={there.x} cy={there.y} r="15" className="fill-ink/25" />}
      {level != null && <circle cx={here.x} cy={here.y} r="17" className="fill-ink" />}
      <text
        x="150"
        y={caption ? 158 : 168}
        textAnchor="middle"
        className={cx(
          "font-mono tabular-nums",
          caption ? "text-[52px]" : "text-[64px]",
          muted ? "fill-faint" : "fill-ink",
        )}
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
  open,
  faded,
  onClose,
}: {
  /** The streamer's level as the line reports it (0 to 100), or null on Control Bus. */
  level: number | null;
  /** The app's volume limit, as the line carries it; null for none. */
  limit: number | null;
  open: boolean;
  faded: string;
  onClose(): void;
}): React.JSX.Element {
  return (
    <>
      {open && <div className="absolute inset-0 z-[55]" onClick={onClose} />}
      <div
        data-page-volume-ring={open || undefined}
        className={cx(
          "absolute left-1/2 top-1/2 z-[56] flex w-[min(22rem,calc(100%_-_2rem))] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-3 rounded-3xl bg-panel/90 p-4 pb-6 shadow-2xl ring-1 ring-edge backdrop-blur-md select-none",
          faded,
        )}
      >
        <div className="flex w-full items-center justify-between">
          <span className="pl-2 text-[15px] font-medium text-ink">Volume</span>
          <CloseButton label="Close the volume" onClick={onClose} />
        </div>
        <VolumeTurn
          level={level}
          limit={limit}
          live={open}
          className="aspect-square w-[min(17rem,70vw)]"
        />
        <p className="text-center text-[14px] text-dim">Turn the ring to change the volume.</p>
      </div>
    </>
  );
}
