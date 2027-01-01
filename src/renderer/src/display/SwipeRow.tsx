import { useLayoutEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { cx } from "@/lib/format";
import { ASIDE_GAP_PX, ASIDE_PX, asideAt, axisOf, staysOpen } from "./rowSwipe";

/**
 * A LIST'S ROWS SLID ASIDE FOR A BUTTON (0.20.0, the queue's on a second screen): a row swiped left
 * shows its Remove, and only a tap on that takes it out, so neither a swipe nor a missed tap ever
 * does. One stands open at a time: a tap anywhere else in the list, a scroll or another row's swipe
 * shuts it, and does nothing more. The Delete key opens the row it is on, for a keyboard. The
 * playlists' rows too, whose button asks first (`asks`).
 */
type RowId = number | string;
export interface RowSwipes {
  /** The row that stands open, by its id. */
  open: RowId | null;
  setOpen(id: RowId | null): void;
  /** A finger that slid a row has just lifted: the click its lift makes is no tap. */
  slid: React.RefObject<boolean>;
  /** What the list's scrolling body wears. */
  list: Pick<React.ComponentProps<"div">, "onScroll" | "onPointerDownCapture" | "onClickCapture">;
}

export function useRowSwipes(): RowSwipes {
  const [open, setOpen] = useState<RowId | null>(null);
  const slid = useRef(false);
  return {
    open,
    setOpen,
    slid,
    list: {
      onScroll: () => setOpen(null),
      onPointerDownCapture: () => {
        slid.current = false;
      },
      onClickCapture: (e) => {
        const onButton = (e.target as Element).closest("[data-swipe-remove]") != null;
        if (!slid.current && (open == null || onButton)) return;
        e.stopPropagation();
        e.preventDefault();
        if (!slid.current) setOpen(null);
      },
    },
  };
}

/** How long a removed row stays shut away for the app's word that it is gone, before it comes back. */
const GONE_MS = 5_000;

export function SwipeRow({
  id,
  swipes,
  label,
  asks,
  onRemove,
  stays = false,
  moves = false,
  rowRef,
  children,
}: {
  id: RowId;
  swipes: RowSwipes;
  /** What the button says ("Remove Low Water from the queue"). */
  label: string;
  /** What the button asks before it takes a whole collection out (a playlist), the row standing open
   *  meanwhile; whether it is to go. None for an item, whose swipe and tap are enough. */
  asks?(): Promise<boolean>;
  /** Takes it out; whether the app did. */
  onRemove(): Promise<boolean>;
  /** It can't be taken out now, so it doesn't slide. */
  stays?: boolean;
  /** One of the rows a grip moves (display/useRowOrder). */
  moves?: boolean;
  rowRef?: React.Ref<HTMLDivElement>;
  children: React.ReactNode;
}): React.JSX.Element {
  const { open: openId, setOpen, slid } = swipes;
  const open = openId === id;
  const [going, setGoing] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);
  const button = useRef<HTMLButtonElement | null>(null);
  const hold = useRef<{
    fromX: number;
    fromY: number;
    across: boolean;
    wasOpen: boolean;
    aside: number;
    speed: number;
    lastX: number;
    lastAt: number;
  } | null>(null);
  // the row's place is written straight to it, so a finger's every move draws no list again
  const place = (aside: number): void =>
    box.current?.style.setProperty("--aside", `${aside.toFixed(1)}px`);
  // (one being taken out goes from where it stands)
  useLayoutEffect(() => {
    if (!going) place(open ? ASIDE_PX : 0);
  }, [open, going]);
  // a row still here long after the app said it was gone comes back
  useLayoutEffect(() => {
    if (!going) return;
    const t = setTimeout(() => setGoing(false), GONE_MS);
    return () => clearTimeout(t);
  }, [going]);
  const settle = (stays: boolean): void => {
    hold.current = null;
    box.current?.removeAttribute("data-swiping");
    place(stays ? ASIDE_PX : 0);
    if (stays) setOpen(id);
    else if (open) setOpen(null);
  };
  const take = async (): Promise<void> => {
    const goes = asks ? await asks() : true;
    setOpen(null);
    if (!goes) return;
    setGoing(true);
    if (!(await onRemove())) setGoing(false);
  };
  return (
    <div
      ref={rowRef}
      data-order-row={moves || undefined}
      className={cx(
        "grid duration-200 ease-out motion-reduce:transition-none",
        // (its margin eased only as it goes: a last row moved up takes one on, at once)
        going
          ? "mb-0! grid-rows-[0fr] opacity-0 transition-[grid-template-rows,opacity,margin]"
          : "grid-rows-[1fr] transition-[grid-template-rows,opacity]",
      )}
    >
      <div
        ref={box}
        data-swipe-row={going ? "going" : open ? "open" : "shut"}
        // standing open, a stroke either way is the row's; shut, one to the right is the screen's step
        // back (PageLiner). Never the browser's to pan with but up and down
        data-own-slide={open || undefined}
        className={cx(
          "group/swipe swipe-fade relative min-h-0 min-w-0 touch-pan-y",
          going && "overflow-hidden",
        )}
        onDragStart={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          hold.current = null;
          if (!e.isPrimary || e.button !== 0 || going || stays) return;
          if (button.current?.contains(e.target as Node)) return;
          hold.current = {
            fromX: e.clientX,
            fromY: e.clientY,
            across: false,
            wasOpen: open,
            aside: 0,
            speed: 0,
            lastX: e.clientX,
            lastAt: e.timeStamp,
          };
        }}
        onPointerMove={(e) => {
          const h = hold.current;
          if (!h) return;
          if (!h.across) {
            const axis = axisOf(e.clientX - h.fromX, e.clientY - h.fromY);
            if (!axis) return;
            // along is the list's scroll, and there is nothing to the right of a shut row
            if (axis === "along" || (!h.wasOpen && e.clientX > h.fromX)) {
              hold.current = null;
              return;
            }
            h.across = true;
            h.fromX = e.clientX;
            slid.current = true;
            box.current?.setAttribute("data-swiping", "");
            e.currentTarget.setPointerCapture(e.pointerId);
            if (openId != null && !h.wasOpen) setOpen(null);
          }
          const ms = e.timeStamp - h.lastAt;
          if (ms > 0) h.speed = h.speed * 0.4 + ((e.clientX - h.lastX) / ms) * 0.6;
          h.lastX = e.clientX;
          h.lastAt = e.timeStamp;
          h.aside = asideAt(e.clientX - h.fromX, h.wasOpen);
          place(h.aside);
        }}
        onPointerUp={(e) => {
          const h = hold.current;
          if (!h?.across) {
            hold.current = null;
            return;
          }
          // a finger that rested before it lifted flicked nothing
          settle(staysOpen(h.aside, e.timeStamp - h.lastAt > 80 ? 0 : h.speed));
        }}
        onPointerCancel={() => {
          const h = hold.current;
          if (h?.across) settle(staysOpen(h.aside, 0));
          hold.current = null;
        }}
        onKeyDown={(e) => {
          if (e.key === "Delete" && !open && !stays) {
            e.preventDefault();
            setOpen(id);
            button.current?.focus({ preventScroll: true });
          } else if (e.key === "Escape" && open) {
            e.stopPropagation();
            setOpen(null);
          }
        }}
      >
        <button
          ref={button}
          type="button"
          data-swipe-remove
          aria-label={label}
          tabIndex={open ? 0 : -1}
          onClick={() => void take()}
          className="absolute inset-y-0 right-0 grid place-items-center rounded-xl bg-alert/15 text-alert ring-1 ring-inset ring-alert/40 transition-[clip-path] duration-200 ease-out group-data-swiping/swipe:transition-none active:bg-alert/25 motion-reduce:transition-none [-webkit-tap-highlight-color:transparent]"
          style={{
            width: ASIDE_PX - ASIDE_GAP_PX,
            clipPath: `inset(0 0 0 calc(100% + ${ASIDE_GAP_PX}px - var(--aside, 0px)) round 12px)`,
          }}
        >
          <Trash2 size={20} />
        </button>
        <div
          className="transition-transform duration-200 ease-out group-data-swiping/swipe:transition-none motion-reduce:transition-none"
          style={{ transform: "translateX(calc(-1 * var(--aside, 0px)))" }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
