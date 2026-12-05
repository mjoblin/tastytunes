import { useCallback, useEffect, useRef, useState } from "react";
import { KEYBOARD_NAV_ATTR } from "@/lib/inputModality";
import { createPortal } from "react-dom";
import { cx } from "@/lib/format";
import { raisePace } from "@/lib/volumePace";

interface SliderProps {
  /** 0..1 */
  value: number;
  onCommit(value: number): void;
  /** Live value while dragging (optional — e.g. show scrub time) */
  onScrub?(value: number): void;
  /** Drag aborted (Escape) — nothing was committed. */
  onCancel?(): void;
  disabled?: boolean;
  ariaLabel: string;
  /** 'hover' (default) reveals the thumb on hover/drag; 'always' keeps it visible. */
  thumb?: "hover" | "always";
  /**
   * While dragging, float a bubble over the thumb showing this label — the
   * playhead's scrub timestamp, read where the eye already is rather than in
   * the readout off at the end of the bar. Omitted, the slider is unchanged.
   */
  scrubLabel?(value: number): string;
  /**
   * Replace the VISUAL track only (EXPERIMENT: the seek bar's waveform). All
   * interaction machinery — drag, scrub, capture, escape — stays here, one
   * home; the renderer receives the shown 0..1 value and draws.
   */
  track?(shown: number): React.JSX.Element;
  /** Reserve the tall (waveform) height even without a track renderer, so
   *  the centerline never moves as coverage comes and goes — the plain line
   *  simply rests on the same center. */
  tall?: boolean;
  /** A taller drawn track's height class (the Track tab's waveform, 0.18.0); the bar's h-8 by
   *  default. */
  trackHeight?: string;
  /** One arrow key's step, 0..1 (Page Up and Page Down take five). */
  step?: number;
  /** THE TRANSPORT'S SLIDERS (the playheads, the volume) take their keys only when Tab brought
   *  them there: a click leaves the arrows to the app's shortcuts (volume, next and previous)
   *  rather than moving a seek bar someone only clicked. A value slider (a card size, a sync, a
   *  preset's volume) leaves it off and keeps its arrows after a click. */
  keysAfterTab?: boolean;
  /** A VOLUME'S GUARD: a press more than this far above the thumb nudges it up by this much and
   *  starts no drag, and End doesn't send it to the top. A stray click or tap lands anywhere, and a
   *  jump there could be far too loud before anyone reacts; a drag from the thumb still goes as far
   *  as it's taken, heard as it moves and stopped by letting go. The click leaves the slider
   *  focused, so its keys are guarded too: a key raises by raiseBy at most (Page Up included), and
   *  a held one is paced as the volume shortcut is (lib/volumePace). Down is never guarded. */
  raiseBy?: number;
  /** A DRAG TAKEN AWAY LETS GO (0.18.0, the Track tab's waveform on a tablet): a finger more than
   *  this many px above or below the track drops its scrub (the value shown again, no bubble), and
   *  lifting there commits nothing; brought back, the drag goes on. Off where it isn't given. */
  cancelAway?: number;
}

/**
 * A SLIDER OVER A SAVED SETTING (0.13.0-rc.4, View options: on release a slider popped back to
 * its previous value before returning to the value just set). A save round-trips through main
 * before the store has the new value, and the sliders showed the saved value again the moment the
 * drag ended; the value they were let go at now holds until the saved one arrives (or a moment
 * passes, should main settle on another). `onLive`, where a view can follow the drag, hears each
 * value as it moves, and the saved value the drag began from when the drag is abandoned; onCommit
 * hears that start too, for an undo.
 */
export function useSliderDraft(
  value: number,
  {
    onCommit,
    onLive,
  }: { onCommit(next: number, start: number): void; onLive?(next: number): void },
): { shown: number; scrub(v: number): void; cancel(): void; commit(v: number): void } {
  const [draft, setDraft] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const start = useRef<number | null>(null);
  useEffect(() => {
    if (dragging || draft == null) return;
    // the saved value has arrived, or main settled on another: let it show
    const t = setTimeout(() => setDraft(null), value === draft ? 0 : 2000);
    return () => clearTimeout(t);
  }, [value, draft, dragging]);
  return {
    shown: draft ?? value,
    scrub: (v) => {
      start.current ??= value;
      setDragging(true);
      setDraft(v);
      onLive?.(v);
    },
    cancel: () => {
      const from = start.current ?? value;
      start.current = null;
      setDragging(false);
      setDraft(null);
      onLive?.(from);
    },
    commit: (v) => {
      const from = start.current ?? value;
      start.current = null;
      setDragging(false);
      setDraft(v);
      onCommit(v, from);
    },
  };
}

/** A pointer-driven slider styled as a thin faceplate track with an accent fill. */
export function Slider({
  value,
  onCommit,
  onScrub,
  onCancel,
  disabled,
  ariaLabel,
  thumb = "hover",
  scrubLabel,
  track,
  tall,
  trackHeight = "h-8",
  step = 0.02,
  raiseBy,
  keysAfterTab = false,
  cancelAway,
}: SliderProps): React.JSX.Element {
  const trackRef = useRef<HTMLDivElement>(null);
  const [pace] = useState(raisePace);
  const [dragValue, setDragValue] = useState<number | null>(null);
  // Screen coordinates for the scrub bubble, recomputed per pointer move. Kept
  // as state (not derived at render from the ratio) because the bubble is
  // PORTALED to <body> and therefore positioned in viewport space — it needs
  // the track's live rect, which only the pointer handlers have.
  const [bubble, setBubble] = useState<{ left: number; top: number } | null>(null);
  // Hover preview: the same bubble, before any button is pressed — the seek
  // bar is usually CLICKED rather than dragged, and a click needs to know
  // where it will land before it commits. Hover never moves the thumb; only
  // the bubble follows the cursor.
  const [hoverValue, setHoverValue] = useState<number | null>(null);
  const placeBubble = useCallback((ratio: number): void => {
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    // Clamp so a scrub at either extreme doesn't hang off the window. 34px is
    // half a wide timestamp ("1:02:03") plus its padding.
    const x = Math.min(Math.max(rect.left + ratio * rect.width, 34), window.innerWidth - 34);
    // Anchor from the track's CENTER, not its top: the plain and waveform
    // tracks differ in height, and a top-anchored bubble floated higher above
    // the tall one, reading as detached. Center minus 18
    // reproduces the plain track's exact gap on both. A taller drawn track
    // (trackHeight) keeps the tall one's gap above its top, off the drawing.
    setBubble({ left: x, top: rect.top + Math.min(rect.height / 2, 16) - 18 });
  }, []);

  // Claimed synchronously on pointerdown and released by whichever handler ends
  // the drag FIRST. React's handlers run at the root before a window listener
  // sees the same event, and neither has re-rendered by then — a state flag
  // would be stale and the drag would commit twice.
  const dragRef = useRef(false);
  // the drag taken away (cancelAway): its scrub dropped, a lift there committing nothing
  const awayRef = useRef(false);
  const [away, setAway] = useState(false);
  const isAway = (clientY: number): boolean => {
    const rect = trackRef.current?.getBoundingClientRect();
    return (
      cancelAway != null &&
      rect != null &&
      (clientY < rect.top - cancelAway || clientY > rect.bottom + cancelAway)
    );
  };
  const goAway = (on: boolean): void => {
    awayRef.current = on;
    setAway(on);
  };

  const ratioFromX = useCallback((clientX: number): number => {
    const track = trackRef.current;
    if (!track) return 0;
    const rect = track.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  }, []);
  const ratioFromEvent = useCallback(
    (e: React.PointerEvent): number => ratioFromX(e.clientX),
    [ratioFromX],
  );

  // Escape aborts an in-flight drag without committing.
  const dragging = dragValue !== null;
  useEffect(() => {
    if (!dragging) return;
    const end = (): void => {
      dragRef.current = false;
      awayRef.current = false;
      setAway(false);
      setDragValue(null);
      setHoverValue(null);
      setBubble(null);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        // the drag's Escape, not the keyboard's release (hooks/useShortcuts)
        e.preventDefault();
        end();
        onCancel?.();
      }
    };
    // Safety net for a release the track never hears — the pointer leaving the
    // window, or capture broken out from under us. Without it the drag stays
    // claimed: the slider freezes at the dragged value (it renders dragValue,
    // not the live one) and any scrub bubble is stranded on screen.
    const onUp = (e: PointerEvent): void => {
      if (!dragRef.current) return;
      const v = ratioFromX(e.clientX);
      const wasAway = awayRef.current;
      end();
      if (wasAway) onCancel?.();
      else onCommit(v);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [dragging, onCancel, onCommit, ratioFromX]);

  const shown = (away ? null : dragValue) ?? Math.max(0, Math.min(1, value));

  return (
    <div
      ref={trackRef}
      role="slider"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(shown * 100)}
      aria-valuetext={scrubLabel ? scrubLabel(shown) : undefined}
      aria-disabled={disabled || undefined}
      // THE KEYBOARD MOVES IT (0.10.0, the accessibility floor): a Tab stop, arrows by a
      // step, Page Up and Page Down by five, Home and End to the ends, each committed at
      // once; the key goes no further, so the app's own arrow shortcuts (seek, volume)
      // never act on it twice. A transport slider's only when Tab reached it (keysAfterTab)
      tabIndex={disabled ? -1 : 0}
      onKeyDown={(e) => {
        // a transport slider's keys only when Tab brought it here (keysAfterTab, a list's rule,
        // hooks/useListKeys); lib/inputModality's mark tells a Tab from a click
        if (keysAfterTab && !document.documentElement.hasAttribute(KEYBOARD_NAV_ATTR)) return;
        const by: Record<string, number> = {
          ArrowRight: step,
          ArrowUp: step,
          ArrowLeft: -step,
          ArrowDown: -step,
          PageUp: step * 5,
          PageDown: -step * 5,
        };
        let next: number | null = null;
        // a guarded slider raises by raiseBy at most, Page Up's five steps included
        if (e.key in by)
          next = shown + (raiseBy != null ? Math.min(by[e.key], raiseBy) : by[e.key]);
        else if (e.key === "Home") next = 0;
        else if (e.key === "End" && raiseBy == null) next = 1;
        if (next == null || disabled) return;
        e.preventDefault();
        e.stopPropagation();
        // and a held raise is paced as the volume shortcut's is; a lowering never
        if (raiseBy != null && !pace(e.repeat, next > shown)) return;
        onCommit(Math.max(0, Math.min(1, next)));
      }}
      className={cx(
        "group relative flex items-center no-drag",
        track || tall ? trackHeight : "h-4",
        disabled ? "opacity-35 pointer-events-none" : "cursor-pointer",
      )}
      onPointerDown={(e) => {
        const v = ratioFromEvent(e);
        if (raiseBy != null && v > shown + raiseBy) {
          // well above the thumb: a nudge up, no drag (see raiseBy)
          onCommit(Math.min(1, shown + raiseBy));
          return;
        }
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = true;
        goAway(false);
        setDragValue(v);
        placeBubble(v);
        onScrub?.(v);
      }}
      onPointerMove={(e) => {
        const v = ratioFromEvent(e);
        if (dragValue === null) {
          // hover preview — no scrub, no thumb move, label only
          if (scrubLabel) {
            setHoverValue(v);
            placeBubble(v);
          }
          return;
        }
        // taken away: the scrub dropped till the finger comes back (cancelAway)
        if (isAway(e.clientY)) {
          if (!awayRef.current) {
            goAway(true);
            setBubble(null);
            onCancel?.();
          }
          return;
        }
        if (awayRef.current) goAway(false);
        setDragValue(v);
        placeBubble(v);
        onScrub?.(v);
      }}
      onPointerLeave={() => {
        // A drag that wanders off the track keeps its bubble (the pointer is
        // captured and still scrubbing); a hover that leaves loses it.
        setHoverValue(null);
        if (!dragRef.current) setBubble(null);
      }}
      onPointerUp={(e) => {
        if (!dragRef.current) return;
        dragRef.current = false;
        const v = ratioFromEvent(e);
        setDragValue(null);
        // lifted away (cancelAway): nothing committed, the scrub already dropped
        if (awayRef.current || isAway(e.clientY)) {
          goAway(false);
          setHoverValue(null);
          setBubble(null);
          onCancel?.();
          return;
        }
        // Release with the pointer still over the track and the bubble simply
        // becomes the hover preview — blinking it out only to bring it back on
        // the next mouse move would read as a glitch.
        const rect = trackRef.current?.getBoundingClientRect();
        const overTrack =
          rect != null &&
          e.clientX >= rect.left &&
          e.clientX <= rect.right &&
          e.clientY >= rect.top &&
          e.clientY <= rect.bottom;
        if (scrubLabel && overTrack) {
          setHoverValue(v);
          placeBubble(v);
        } else {
          setHoverValue(null);
          setBubble(null);
        }
        onCommit(v);
      }}
      onPointerCancel={() => {
        if (!dragRef.current) return;
        dragRef.current = false;
        goAway(false);
        setDragValue(null);
        setBubble(null);
        onCancel?.();
      }}
    >
      <div
        className={cx(
          "relative w-full overflow-visible",
          track ? trackHeight : "h-[3px] rounded-full bg-veil2",
        )}
      >
        {track ? (
          track(shown)
        ) : (
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-accent"
            style={{ width: `${shown * 100}%` }}
          />
        )}
        <div
          className={cx(
            "absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-3 w-3 rounded-full bg-accent",
            "shadow-[0_0_8px_rgb(var(--accent-rgb)_/_0.7)] transition-opacity",
            dragValue !== null || thumb === "always"
              ? "opacity-100"
              : "opacity-0 group-hover:opacity-100 group-kbd:opacity-100",
          )}
          style={{ left: `${shown * 100}%` }}
        />
      </div>
      {/* Portaled to <body> like the collapsed nav rail's hover bubble: the
          playhead lives inside the playback bar, and a bubble drawn in place
          would be clipped by it. z-50 = the app's menu tier. */}
      {scrubLabel &&
        bubble &&
        (dragValue ?? hoverValue) !== null &&
        createPortal(
          <div
            data-scrub-bubble
            className="fixed z-50 pointer-events-none px-2 py-1 rounded-md bg-raised text-ink text-[11px] font-mono tabular-nums whitespace-nowrap ring-1 ring-edge2 shadow-[0_8px_24px_rgb(0_0_0_/_0.35)]"
            style={{ left: bubble.left, top: bubble.top, transform: "translate(-50%, -100%)" }}
          >
            {scrubLabel((dragValue ?? hoverValue) as number)}
          </div>,
          document.body,
        )}
    </div>
  );
}
