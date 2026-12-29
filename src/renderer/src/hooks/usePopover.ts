import { useEffect, useLayoutEffect, useRef, useState } from "react";

/** What closes each popover open now. */
const open = new Set<() => void>();

/** Closes whatever popover is open: a card over the whole app is opening (App). */
export function closePopovers(): void {
  for (const close of [...open]) close();
}

/**
 * Popover plumbing shared by every transient popover in the app (⋯ menus,
 * preset picker, sort chip, sleep timer, device switcher, signal lamp,
 * preset-volume): Escape closes (capture phase, so the app's Escape cascade
 * underneath doesn't also fire), and drag regions go inert while open so the
 * full-window click-catcher can hear clicks on the header (app-region
 * swallows pointer events natively). Every popover MUST mount this — a
 * popover without it leaks Escape to whatever sits underneath. A card over the whole app
 * (the command palette, the shortcuts) opening closes it too: it had stayed on top of the
 * card and taken its first Escape.
 */
export function usePopoverChrome(onClose: () => void): void {
  // the latest closer through a ref, so the chrome is installed ONCE per popover: callers
  // pass a fresh arrow every render, and an effect keyed on it removed and re-added the
  // root class on every render of the owner, which anything watching the root's classes
  // saw as change after change (the scene palette's observer, 2026-09-12: a loop that
  // hung the renderer when the signal lamp's popover opened on Now Playing)
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    document.documentElement.classList.add("popover-open");
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeRef.current();
      }
    };
    window.addEventListener("keydown", onKey, true);
    const close = (): void => closeRef.current();
    open.add(close);
    return () => {
      open.delete(close);
      document.documentElement.classList.remove("popover-open");
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);
}

/**
 * Component form of usePopoverChrome for popovers rendered inside a
 * conditional (`{open && ...}`) — mount it alongside the panel instead of
 * restructuring the component around the hook rule.
 */
export function PopoverChrome({ onClose }: { onClose(): void }): null {
  usePopoverChrome(onClose);
  return null;
}

/** Clamp a click-anchored popover fully on-screen using its MEASURED size. */
export function useClampedPosition(
  ref: React.RefObject<HTMLDivElement | null>,
  x: number,
  y: number,
): { left: number; top: number } {
  const [pos, setPos] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setPos({
      left: Math.max(12, Math.min(x, window.innerWidth - r.width - 12)),
      top: Math.max(12, Math.min(y, window.innerHeight - r.height - 12)),
    });
  }, [ref, x, y]);
  return pos;
}
