import { useEffect, useRef, useState } from "react";
import { cx } from "@/lib/format";
import { volumeRatio } from "@/components/playback/VolumeDial";
import { CloseButton } from "@/components/controls/CloseButton";
import { steer } from "./control";
import { STEP_DEG, turnBetween } from "./volumeTurn";

/**
 * THE VOLUME RING (0.18.0): a finger turns a ring, as the streamer's own knob turns, where the
 * minus and plus take a tap a step. Opened from the level between them, on a screen allowed to
 * change the volume. The ring is the window's arc made large (volumeRatio: full at the volume
 * limit, the app going no louder), filled to the streamer's level as the line reports it; a turn
 * owes a step for each STEP_DEG of travel, sent one at a time at the buttons' pace and waiting out
 * the route's cap when it answers busy, a faint knob showing where the finger has asked to go. The
 * steps are the minus's and the plus's own verbs, so main's one command path and its limit apply
 * (decisions/0017).
 */

/** One step's wait, and the wait after the route answers busy (its caps: 4 a second, 8 in 4). */
const STEP_MS = 250;
const BUSY_MS = 500;
/** The arc: 270 degrees from the lower left round to the lower right, the gap at the bottom. */
const START = 135;
const SWEEP = 270;

/** Where on the arc a ratio sits, in degrees clockwise from the right. */
const angleOf = (ratio: number): number => START + SWEEP * ratio;

export function VolumeRing({
  level,
  limit,
  open,
  faded,
  onClose,
}: {
  /** The streamer's level as the line reports it (0 to 100), or null on Control Bus. */
  level: number | null;
  /** The app's volume limit, as the line carries it (a page isn't sent the app's settings for
   *  it); null for none. */
  limit: number | null;
  open: boolean;
  faded: string;
  onClose(): void;
}): React.JSX.Element {
  const ceiling = limit ?? 100;
  const ring = useRef<SVGSVGElement | null>(null);
  // the steps a turn owes, sent one at a time
  const [owed, setOwed] = useState(0);
  const owedRef = useRef(0);
  const owe = (n: number): void => {
    owedRef.current = n;
    setOwed(n);
  };
  const sending = useRef(false);
  const send = async (): Promise<void> => {
    if (sending.current) return;
    sending.current = true;
    try {
      while (owedRef.current !== 0) {
        const up = owedRef.current > 0;
        const answer = await steer(up ? "volumeUp" : "volumeDown");
        if (answer && "done" in answer) {
          owe(owedRef.current - (up ? 1 : -1));
          await new Promise((r) => setTimeout(r, STEP_MS));
        } else if (answer && "refused" in answer && answer.refused === "busy") {
          await new Promise((r) => setTimeout(r, BUSY_MS));
        } else {
          owe(0);
        }
      }
    } finally {
      sending.current = false;
    }
  };
  // a closed ring owes nothing
  useEffect(() => {
    if (!open) owe(0);
  }, [open]);

  const last = useRef<{ angle: number; travel: number } | null>(null);
  const angleAt = (e: React.PointerEvent): number => {
    const box = ring.current!.getBoundingClientRect();
    const x = e.clientX - (box.left + box.width / 2);
    const y = e.clientY - (box.top + box.height / 2);
    return (Math.atan2(y, x) * 180) / Math.PI;
  };
  const target = level == null ? null : Math.max(0, Math.min(ceiling, level + owed));
  const turn = (e: React.PointerEvent): void => {
    const was = last.current;
    if (!was) return;
    const angle = angleAt(e);
    const travel = was.travel + turnBetween(was.angle, angle);
    const steps = Math.trunc(travel / STEP_DEG);
    last.current = { angle, travel: travel - steps * STEP_DEG };
    if (steps === 0) return;
    // never asked past the limit or under nothing, where the level is known
    let next = owedRef.current + steps;
    if (level != null) next = Math.max(-level, Math.min(ceiling - level, next));
    owe(next);
    void send();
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
        <svg
          ref={ring}
          viewBox="0 0 300 300"
          className="aspect-square w-[min(17rem,70vw)] touch-none"
          onPointerDown={(e) => {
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
          onPointerUp={() => {
            last.current = null;
          }}
          onPointerCancel={() => {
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
              className="stroke-gold transition-[stroke-dasharray] duration-200"
              strokeDasharray={`${((C * SWEEP) / 360) * ratio} ${C}`}
            />
          </g>
          {there && owed !== 0 && (
            <circle cx={there.x} cy={there.y} r="15" className="fill-ink/25" />
          )}
          {level != null && <circle cx={here.x} cy={here.y} r="17" className="fill-ink" />}
          <text
            x="150"
            y="158"
            textAnchor="middle"
            className="fill-ink font-mono text-[52px] tabular-nums"
          >
            {owed !== 0 ? target : (level ?? "–")}
          </text>
          <text
            x="150"
            y="196"
            textAnchor="middle"
            className="fill-faint font-mono text-[13px] uppercase tracking-[0.12em]"
          >
            {limit != null ? `Limit ${limit}` : "Volume"}
          </text>
        </svg>
        <p className="text-center text-[14px] text-dim">Turn the ring to change the volume.</p>
      </div>
    </>
  );
}
