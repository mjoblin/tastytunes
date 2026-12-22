import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { cx } from "@/lib/format";
import { PopoverChrome, usePopoverChrome, useClampedPosition } from "@/hooks/usePopover";
import { useFadePresence } from "@/hooks/useFadePresence";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { holdKeyboard } from "@/lib/keyboardOwner";
import { moveAmongItems, useMenuKeys } from "@/hooks/useMenuKeys";

/**
 * The two overlay shells. Every transient surface in the app is one of these:
 * a POPOVER anchored at a click, or a MODAL centred over a dimmed room.
 *
 * They existed as ~10 hand-rolled copies of the same four lines (portal,
 * backdrop, clamp, card classes) — the copies had already started to drift,
 * which is what a shell prevents.
 */

/**
 * The popover card surface. Exported on its own for the ANCHORED dropdowns
 * (SortChip, the lens rails' "+N more" and picker pills) which position
 * themselves against their trigger with `absolute top-full` and so have no use
 * for the portal or the click-point clamp — they take the surface and nothing
 * else, deliberately.
 *
 * The playback-bar dropdowns (sleep timer, device switcher), the tray panel's
 * streamer list and the preset volume and repair popovers keep their own
 * anchoring (above the bar, under a button, at a row) but draw THIS card
 * (2026-09-13, the glass pass): they once wore their own copy of it with a
 * heavier shadow, which was drift.
 */
// GLASS, like the panels and the picker (a popover floats over live content, so it belongs with
// them): the raised surface at 85 over a blur, denser than the picker's 80 since a menu is rows
// of text that must read over an album grid. Modals and tooltips stay solid, a modal on its
// dimmed room and a tooltip too small and brief to be anything but crisp. A blur the size of a
// menu costs nothing measurable; the one measured problem was animating INSIDE a blurred
// surface on software compositing, which these never do (they mount without a transition)
export const POPOVER_CARD = "rounded-xl ring-1 ring-edge2 bg-raised/85 backdrop-blur-md shadow-xl";

// THE SIDE PANELS (Lyrics, the artist's panel): glass over the screen they open on, at 85 (0.16.0:
// at 60 over a 12px blur, the Now Playing title's big white letters glowed through as a smear
// behind the words; a wider blur would soften it too, but a full-height blur that size is the
// cost software compositing can't carry). One home, so the two can't drift apart.
export const SIDE_PANEL =
  "no-drag absolute inset-y-0 right-0 z-10 max-w-[60%] flex flex-col bg-panel/85 backdrop-blur-md border-l border-edge";

/** What acts on a click, so a click there is never a click away from a side panel. */
const ACTS =
  'button, a, input, textarea, select, label, summary, [role="button"], [role="link"], [role="slider"], [role="separator"], [role="menuitem"], [role="tab"], [contenteditable="true"], [tabindex]:not([tabindex="-1"]), [data-side-panel]';

/**
 * A CLICK AWAY CLOSES A SIDE PANEL (0.17.0): on the screen that hosts the Lyrics and Liner notes
 * panels, a click that lands on nothing that acts closes the open one and does nothing else. A
 * control anywhere (the title's links, the art's chips and ⋯, its resize grip) does what it does
 * and leaves the panel open, and the transport, the seek bar and the volume sit in the playback
 * bar, outside the screen, so playing along with the lyrics never closes them. Not a click away:
 * a press that starts in the panel or on a control and ends elsewhere (a text selection, a drag),
 * a click while text is selected, a click in a popover (portaled, not the screen's own). Spread
 * the handlers on the screen's root; `close` closes whichever panel is open.
 */
export function useSidePanelClickAway(
  open: boolean,
  close: () => void,
): { onPointerDown(e: React.PointerEvent): void; onClick(e: React.MouseEvent): void } {
  const down = useRef<EventTarget | null>(null);
  const empty = (t: EventTarget | null, root: Element): boolean =>
    t instanceof Element && root.contains(t) && t.closest(ACTS) == null;
  return {
    onPointerDown: (e) => {
      down.current = open && e.button === 0 ? e.target : null;
    },
    onClick: (e) => {
      const was = down.current;
      down.current = null;
      if (!open || e.button !== 0) return;
      const selected = window.getSelection();
      if (selected && !selected.isCollapsed) return;
      if (empty(was, e.currentTarget) && empty(e.target, e.currentTarget)) close();
    },
  };
}

/**
 * A popover anchored at a click point: portaled to <body>, backed by a
 * full-window click-catcher, clamped on-screen by its measured size, and
 * mounting the popover chrome (Escape-capture + inert drag regions).
 *
 * PORTALED ON PURPOSE — rows on several of these screens are dnd-kit
 * sortables, and a sortable's transform makes it a containing block that would
 * trap a fixed-position card (see the renderer conventions).
 *
 * `width` is a Tailwind width class and `className` carries the padding and
 * spacing; the card surface itself is never a caller's business.
 */
export function PopoverCard({
  at,
  width,
  onClose,
  rightClickCloses = false,
  className,
  children,
  ...rest
}: {
  /** Where the click happened — the card is clamped to stay fully on-screen. */
  at: { x: number; y: number };
  /** Tailwind width class: w-52, w-[272px]. */
  width: string;
  onClose(): void;
  /** Menus opened by right-click also dismiss on right-click elsewhere. */
  rightClickCloses?: boolean;
  /** Padding/spacing for the card's contents. */
  className?: string;
  children: React.ReactNode;
} & Omit<
  React.HTMLAttributes<HTMLDivElement>,
  "className" | "children" | "style"
>): React.JSX.Element {
  usePopoverChrome(onClose);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const pos = useClampedPosition(boxRef, at.x, at.y);
  // A MENU HOLDS THE KEYBOARD (0.14.0): while it is open, nothing behind it hears a key
  // (the arrows changed the volume under an open menu); the arrows move between its items
  useMenuKeys(true, boxRef);
  const { onKeyDown, ...attrs } = rest;

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-40"
        onClick={onClose}
        onContextMenu={rightClickCloses ? onClose : undefined}
      />
      <div
        ref={boxRef}
        role="dialog"
        tabIndex={-1}
        className={cx("fixed z-50 outline-none", width, POPOVER_CARD, className)}
        style={pos}
        {...attrs}
        onKeyDown={(e) => {
          onKeyDown?.(e);
          if (!e.defaultPrevented) moveAmongItems(e);
        }}
      >
        {children}
      </div>
    </>,
    document.body,
  );
}

/**
 * A centred modal over the dimmed, blurred room: backdrop click closes, the
 * panel swallows its own clicks.
 *
 * `escapeCloses` mounts the popover chrome for modals that own their own open
 * state (the save-queue dialog). The two store-backed overlays — shortcuts and
 * info — are closed by the app's global Escape cascade instead, and mounting a
 * second handler here would just fight it.
 *
 * FADES IN AND OUT (the modals popped while the Now Playing side panels
 * faded). Presence is the shell's, not the caller's: pass `open` and keep the
 * shell MOUNTED across close, and the shell holds the room for one
 * `useFadePresence` beat (140ms — the frost-law budget, see the hook) before
 * rendering nothing. While it fades out it keeps showing the LAST children it
 * was given while open, so a caller whose content is derived from a value
 * that becomes null on close (the Info modal's target) needs no ghost of its
 * own; the exiting surface takes no clicks. A caller that still mounts
 * conditionally gets the fade IN and a pop out — every shell caller passes
 * `open` for that reason.
 */
export function ModalShell({
  open = true,
  onClose,
  escapeCloses = false,
  above = false,
  className,
  style,
  label,
  children,
}: {
  /** Over any popover open behind it, its catcher included (a card asked for from inside one: a
   *  link out from an album's card, whose first tap on Open only closed the card). */
  above?: boolean;
  /** Keep the shell mounted and flip this — the exit fade needs the DOM. */
  open?: boolean;
  onClose(): void;
  escapeCloses?: boolean;
  /** The dialog's name for assistive technology, when its heading does not say it. */
  label?: string;
  /** Panel geometry — width, max-*, flex, padding. The surface is the shell's. */
  className?: string;
  /** Geometry that is measured rather than fixed (the Info modal's held height). */
  style?: React.CSSProperties;
  children: React.ReactNode;
}): React.JSX.Element | null {
  const { mounted, faded } = useFadePresence(open);
  const shown = useRef(children);
  const panelRef = useRef<HTMLDivElement | null>(null);
  // a modal holds keyboard focus while it is open and hands it back when it closes
  useDialogFocus(open && mounted, panelRef, { trap: true });
  // …and the keys: nothing behind it acts on them while it is open (lib/keyboardOwner), which
  // holds its close too, so a second screen's Back closes it before what is under it
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => (open ? holdKeyboard(() => closeRef.current()) : undefined), [open]);
  if (open) shown.current = children;
  if (!mounted) return null;
  return (
    // THE BLUR STAYS; HOVER TRANSITIONS INSIDE THE SHELL GO (2026-08-04,
    // measured round). The frosted backdrop is what dissolves the room's
    // text at the card edge — a dim alone (tried at /70 and /80) leaves
    // sharp glyph fragments there, and both read as ugly. The cost
    // was never the blur at rest: on the software path (GPU-less VMs, RDP)
    // every repaint over the blur re-runs it at ~50-120ms, so an ANIMATED
    // hover (transition-all, ~150ms of frames) crawled at 117ms/frame p95.
    // Untransitioned hovers pay ONE such frame per state flip (50ms p95
    // measured) — the palette has lived exactly this way over the same blur
    // all along. So: no transition-* on hover-styled elements inside a
    // ModalShell. Also measured, don't re-try: blur as a childless sibling
    // layer (108ms p95) and will-change card promotion (117ms) — software
    // compositing re-rasterizes the filter regardless of the layer tree.
    //
    // PORTALED TO <body>, fixed: a modal dims the WHOLE room — nav rail and
    // playback bar included — wherever it happens to render. The save-queue
    // dialog mounts inside the Queue screen's content container, and its
    // inset-0 dimmed only that area while the app-level Info/Shortcuts modals
    // covered the window: coverage must not depend on the mount point.
    createPortal(
      <div
        className={cx(
          // no-drag: a header's drag region is a native hit-test that ignores what covers it, so
          // a press on the dim over it, or on a tall card's top, would move the window
          "no-drag fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center",
          above ? "z-[70]" : "z-30",
          faded,
          !open && "pointer-events-none",
        )}
        data-modal-open={open ? "" : undefined}
        onClick={onClose}
      >
        {escapeCloses && open && <PopoverChrome onClose={onClose} />}
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-label={label}
          tabIndex={-1}
          className={cx(
            "rounded-2xl bg-panel ring-1 ring-edge2 shadow-2xl outline-none",
            className,
          )}
          style={style}
          onClick={(e) => e.stopPropagation()}
        >
          {open ? children : shown.current}
        </div>
      </div>,
      document.body,
    )
  );
}
