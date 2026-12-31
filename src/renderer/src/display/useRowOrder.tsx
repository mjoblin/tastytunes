import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { GripVertical } from "lucide-react";
import { glideTo } from "@/lib/scroll";
import {
  edgeSpeed,
  moveFor,
  offSide,
  placeOver,
  sameOrder,
  stepsAside,
  withMoves,
  type RowMove,
} from "./rowOrder";
import { axisOf } from "./rowSwipe";
import type { RowSwipes } from "./SwipeRow";

/** The time a row let go takes to its place (styles.css, [data-order-row]). */
const SETTLE_MS = 180;
/** How long rows stand as they were left for the app's word that they are so. */
const LANDS_MS = 5_000;

interface Held {
  pointer: number;
  /** The row's own place and the one it is over. */
  from: number;
  to: number;
  row: HTMLElement;
  all: HTMLElement[];
  box: HTMLElement;
  /** From one row's top to the next. */
  step: number;
  downX: number;
  downY: number;
  /** Where the finger is, and where the list has scrolled to under it since it came down (its own
   *  count: a browser rounds what it is given). */
  y: number;
  top: number;
  startTop: number;
  /** The finger is plainly going along the list, not across it. */
  along: boolean;
  /** It is off the list's side, the row back in its own place. */
  out: boolean;
  /** The row gliding to a finger come back in. */
  joining?: number;
  frame: number;
  letGo: boolean;
}

/**
 * THE QUEUE'S ORDER, BY A GRIP ON EACH ROW (0.20.0, a second screen's rows): a finger on the grip
 * takes the row with it up and down, the others make room, and near an end of the list it goes by
 * underneath. The rest of the row stays the list's scroll, the tap that plays it and the swipe to its
 * Remove (display/SwipeRow), and a stroke across from the grip is that swipe too. While a row is held
 * the rows keep the order they had, whatever the queue does meanwhile, still saying what plays. Let
 * TAKEN OFF THE LIST'S SIDE, either one, the row goes back to its place, and let go out there nothing
 * is moved and the list is as it was: the way out of a drag not meant, there being no undo here. The
 * finger back over the list has it again. Let go over it, it asks for ONE move, beside a row and not
 * at a number (shared/displayControl moveQueue), and the rows stand as left until the app's line says the same, or it wasn't done. Option with the up
 * and down arrows moves the row a keyboard is on, as in the window. The rows are placed by hand while
 * held, so a finger's every move draws no list again.
 */
export function useRowOrder<T extends { id: number }>(
  rows: readonly T[],
  swipes: RowSwipes,
  /** Asks for it; whether the app did. */
  send: (move: RowMove) => Promise<boolean>,
): {
  rows: readonly T[];
  /** What the row's grip wears; the grip itself is RowGrip. */
  grip(id: number): RowGripProps;
  /** A key pressed on the list; whether it moved a row. */
  onKeyDown(e: React.KeyboardEvent): void;
} {
  const [moves, setMoves] = useState<readonly RowMove[]>([]);
  const held = useRef<Held | null>(null);
  /** The rows as they were taken up. */
  const kept = useRef<readonly T[] | null>(null);
  const settling = useRef<number | undefined>(undefined);
  const landed = moves.length > 0 && sameOrder(withMoves(rows, moves), rows);

  // the app's own line has them so, or never will
  useEffect(() => {
    if (moves.length === 0) return;
    const t = setTimeout(() => setMoves([]), landed ? 0 : LANDS_MS);
    return () => clearTimeout(t);
  }, [moves, landed]);

  const now = new Map(rows.map((r) => [r.id, r]));
  const shown = kept.current ? kept.current.map((r) => now.get(r.id) ?? r) : withMoves(rows, moves);

  /** The rows as `move` leaves them, till the app's line says so or it turns out it wasn't done. */
  const stand = (move: RowMove, asked: Promise<boolean>): void => {
    setMoves((m) => [...m, move]);
    void asked.then((done) => {
      if (!done) setMoves((m) => m.filter((x) => x !== move));
    });
  };

  /** Every row placed by hand back in the list's own hands. */
  const unplace = (h: Held): void => {
    h.row.parentElement?.removeAttribute("data-ordering");
    h.row.removeAttribute("data-lifted");
    for (const el of h.all) el.style.transform = "";
    // a frame on, once the list has drawn: a browser that keeps its place by a row would follow it
    requestAnimationFrame(() => (h.box.style.overflowAnchor = ""));
  };

  const place = (h: Held): void => {
    if (h.out) return;
    const last = h.all.length - 1;
    // scrolled by something else (a wheel)
    if (Math.abs(h.box.scrollTop - h.top) >= 2) h.top = h.box.scrollTop;
    const by = h.y - h.downY + h.top - h.startTop;
    const dy = Math.max(-h.from * h.step, Math.min((last - h.from) * h.step, by));
    h.row.style.transform = `translateY(${dy.toFixed(1)}px)`;
    const to = h.along ? placeOver(h.from, dy, h.step, h.all.length) : h.from;
    if (to === h.to) return;
    for (let i = Math.min(h.to, to, h.from); i <= Math.max(h.to, to, h.from); i++) {
      if (i === h.from) continue;
      const aside = stepsAside(i, h.from, to);
      h.all[i].style.transform = aside ? `translateY(${aside * h.step}px)` : "";
    }
    h.to = to;
  };

  /** The row put back as the finger goes off the list's side, and with it again as it comes back. */
  const sided = (h: Held, x: number): void => {
    const { left, right } = h.box.getBoundingClientRect();
    const out = offSide(x, left, right, window.innerWidth, h.out);
    if (out === h.out) return;
    h.out = out;
    clearTimeout(h.joining);
    h.row.setAttribute("data-lifted", out ? "out" : "joining");
    if (out) {
      h.to = h.from;
      for (const el of h.all) el.style.transform = "";
    } else
      h.joining = window.setTimeout(() => {
        if (!h.letGo && !h.out) h.row.setAttribute("data-lifted", "");
      }, SETTLE_MS);
  };

  /** The list brought along while the finger stays near an end of it. */
  const bring = (h: Held): void => {
    if (h.frame || !h.along || h.out) return;
    let last = performance.now();
    const go = (at: number): void => {
      h.frame = 0;
      if (h.letGo || h.out) return;
      const { top, bottom } = h.box.getBoundingClientRect();
      const speed = edgeSpeed(h.y, top, bottom, h.y - h.downY);
      const end = h.box.scrollHeight - h.box.clientHeight;
      const next = Math.max(0, Math.min(end, h.top + (speed * Math.min(50, at - last)) / 1000));
      last = at;
      if (speed === 0) return;
      if (next !== h.top) {
        h.top = next;
        h.box.scrollTop = next;
        place(h);
      }
      h.frame = requestAnimationFrame(go);
    };
    h.frame = requestAnimationFrame(go);
  };

  /** Let go: to its new place, or back to its own. */
  const letGo = (cancelled: boolean): void => {
    const h = held.current;
    if (!h || h.letGo) return;
    h.letGo = true;
    cancelAnimationFrame(h.frame);
    clearTimeout(h.joining);
    const back = cancelled || h.out;
    if (back) {
      for (const el of h.all) if (el !== h.row) el.style.transform = "";
      // the list where it was when the row was taken up, the row's own place in view
      if (h.top !== h.startTop) glideTo(h.box, h.startTop);
    }
    const to = back ? h.from : h.to;
    h.row.setAttribute("data-lifted", "settling");
    h.row.style.transform = `translateY(${(to - h.from) * h.step}px)`;
    const move = moveFor(kept.current ?? [], h.from, to, new Set(rows.map((r) => r.id)));
    const asked = move && send(move);
    settling.current = window.setTimeout(() => {
      // the rows in their new order and none placed by hand, in one drawing
      flushSync(() => {
        held.current = null;
        kept.current = null;
        if (move && asked) stand(move, asked);
        else setMoves((m) => [...m]);
      });
      unplace(h);
    }, SETTLE_MS);
  };
  useLayoutEffect(
    () => () => {
      clearTimeout(settling.current);
      if (held.current) cancelAnimationFrame(held.current.frame);
      held.current = null;
      kept.current = null;
    },
    [],
  );

  const grip = (id: number): RowGripProps => ({
    onPointerDown: (e) => {
      if (!e.isPrimary || e.button !== 0 || held.current) return;
      const row = e.currentTarget.closest<HTMLElement>("[data-order-row]");
      const list = row?.parentElement;
      const box = row?.closest<HTMLElement>(".overflow-y-auto");
      if (!row || !list || !box) return;
      const all = [...list.querySelectorAll<HTMLElement>(":scope > [data-order-row]")];
      const from = shown.findIndex((r) => r.id === id);
      const next = all[from + 1] ?? all[from - 1];
      const step = next ? Math.abs(next.offsetTop - row.offsetTop) : 0;
      if (all[from] !== row || all.length !== shown.length || step < row.offsetHeight) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      kept.current = shown;
      held.current = {
        pointer: e.pointerId,
        from,
        to: from,
        row,
        all,
        box,
        step,
        downX: e.clientX,
        downY: e.clientY,
        y: e.clientY,
        top: box.scrollTop,
        startTop: box.scrollTop,
        along: false,
        out: false,
        frame: 0,
        letGo: false,
      };
      box.style.overflowAnchor = "none";
      list.setAttribute("data-ordering", "");
      row.setAttribute("data-lifted", "");
    },
    onPointerMove: (e) => {
      const h = held.current;
      if (!h || h.letGo || e.pointerId !== h.pointer) return;
      h.y = e.clientY;
      if (!h.along) {
        const axis = axisOf(e.clientX - h.downX, e.clientY - h.downY);
        // across: the row's swipe has it from here (display/SwipeRow, by the same rule)
        if (axis === "across") return letGo(true);
        h.along = axis === "along";
        if (h.along) {
          swipes.setOpen(null);
          swipes.slid.current = true;
        }
      }
      if (h.along) sided(h, e.clientX);
      place(h);
      bring(h);
    },
    onPointerUp: () => letGo(false),
    onPointerCancel: () => letGo(true),
    onLostPointerCapture: () => letGo(true),
  });

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown") || held.current) return;
    const on = (e.target as Element).closest<HTMLElement>("[data-order-row]");
    if (!on) return;
    e.preventDefault();
    e.stopPropagation();
    const from = [
      ...(on.parentElement?.querySelectorAll(":scope > [data-order-row]") ?? []),
    ].indexOf(on);
    const to = from + (e.key === "ArrowUp" ? -1 : 1);
    if (from < 0 || to < 0 || to >= shown.length) return;
    const move = moveFor(shown, from, to, new Set(rows.map((r) => r.id)));
    const focused = document.activeElement as HTMLElement | null;
    if (!move) return;
    flushSync(() => stand(move, send(move)));
    // a row put elsewhere in the page loses the keyboard
    focused?.focus();
  };

  return { rows: shown, grip, onKeyDown };
}

export type RowGripProps = Pick<
  React.ComponentProps<"button">,
  "onPointerDown" | "onPointerMove" | "onPointerUp" | "onPointerCancel" | "onLostPointerCapture"
>;

/** THE GRIP at a row's end, after its length: the window's own sign for one that moves
 *  (components/controls/OrderHandle), always there, a finger having no hover, and a finger's size.
 *  Not a stop of the keyboard's, whose way is Option and the arrows on the row. */
export function RowGrip({
  title,
  ...held
}: RowGripProps & { /** The row's. */ title: string }): React.JSX.Element {
  return (
    <button
      type="button"
      data-row-grip
      // its strokes are its own, never the screen's step back
      data-own-slide
      aria-label={`Move ${title}`}
      tabIndex={-1}
      onClick={(e) => e.stopPropagation()}
      className="-my-1.5 -mr-3 -ml-2 grid w-11 shrink-0 cursor-grab touch-none place-items-center self-stretch rounded-r-xl text-faint active:cursor-grabbing active:text-ink [-webkit-tap-highlight-color:transparent]"
      {...held}
    >
      <GripVertical size={18} />
    </button>
  );
}
