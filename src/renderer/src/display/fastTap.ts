/**
 * ONE TAP, ONE PRESS (0.18.0): on an iPad, many of a second screen's taps took two. A finger's tap
 * reaches a page's click through the browser's mouse emulation: Safari moves an imaginary mouse to
 * the finger first, and anything that answers that hover (a tooltip, a control's hover look, a
 * part shown on hover; on an iPad with a trackpad case the page's every hover rule) is taken as a
 * menu opening, the click held back for a second tap. So the page presses its own taps: a finger
 * lifted where it landed, quickly, with nothing scrolling, ends there (the browser's emulation not
 * run), and the page clicks what it landed on itself. A drag, a long press, a second finger, a
 * finger stopping a scroll, and a field, a slider or a control that acts on the finger itself
 * (the seek bar, the power disc) keep the browser's own way. The page's pointer events are
 * untouched, so its touch rule (display/touch) sees each press as before.
 */

/** How far a finger may move and still be a tap, how long it may stay down, and how long after a
 *  scroll a touch is the finger stopping it (the browser's own: it only stops the scroll). */
export const TAP_SLOP_PX = 10;
export const TAP_MAX_MS = 500;
export const SCROLL_SETTLE_MS = 150;

/** What a finger's touch was, for whether the page presses it itself. */
export interface TouchFacts {
  /** Fingers down when it began. */
  fingers: number;
  /** How far it moved, in px, and how long it stayed down, in ms. */
  moved: number;
  held: number;
  /** Ms from the last scroll to its landing; and whether anything scrolled while it was down. */
  sinceScroll: number;
  scrolledDuring: boolean;
  /** It landed on something the browser keeps its own way with (LEFT_NATIVE). */
  native: boolean;
  /** The browser lets the page cancel its lift (it doesn't when it has taken the touch for itself,
   *  or the page answered too slowly): uncancelled, its own click would follow the page's, two
   *  presses for one tap (Pause pressed and pressed back). */
  cancelable: boolean;
}

/** Whether the page presses this touch itself, as a click on what it landed on. */
export const tapsItself = (t: TouchFacts): boolean =>
  t.cancelable &&
  t.fingers === 1 &&
  !t.native &&
  !t.scrolledDuring &&
  t.moved <= TAP_SLOP_PX &&
  t.held <= TAP_MAX_MS &&
  t.sinceScroll >= SCROLL_SETTLE_MS;

/** What keeps the browser's own way with a finger: a field (and a label, its field's), a slider,
 *  and a control that acts on the finger itself rather than on its click. */
export const LEFT_NATIVE =
  'input, textarea, select, label, [contenteditable="true"], [role="slider"], [data-page-seek], [data-page-hold]';

/** Presses a second screen's taps itself (see above), each told to `onTap` first (a tip a finger
 *  can see, display/tapTip); the uninstall. */
export function installFastTap(
  doc: Document = document,
  onTap?: (el: Element) => void,
): () => void {
  let start: {
    fromX: number;
    fromY: number;
    at: number;
    target: Element | null;
    fingers: number;
    sinceScroll: number;
  } | null = null;
  let lastScroll = -Infinity;
  const scrolled = (): void => {
    lastScroll = performance.now();
  };
  const began = (e: TouchEvent): void => {
    const t = e.touches[0];
    const now = performance.now();
    start = t
      ? {
          fromX: t.clientX,
          fromY: t.clientY,
          at: now,
          target: e.target instanceof Element ? e.target : null,
          fingers: e.touches.length,
          sinceScroll: now - lastScroll,
        }
      : null;
  };
  const ended = (e: TouchEvent): void => {
    const s = start;
    start = null;
    const t = e.changedTouches[0];
    if (!s || !t || e.touches.length > 0) return;
    const facts: TouchFacts = {
      fingers: s.fingers,
      moved: Math.hypot(t.clientX - s.fromX, t.clientY - s.fromY),
      held: performance.now() - s.at,
      sinceScroll: s.sinceScroll,
      scrolledDuring: lastScroll > s.at,
      native: s.target == null || s.target.closest(LEFT_NATIVE) != null,
      cancelable: e.cancelable,
    };
    if (!tapsItself(facts)) return;
    // what it landed on, or what is there now where that was redrawn under the finger
    const el = s.target?.isConnected ? s.target : doc.elementFromPoint(t.clientX, t.clientY);
    if (!el) return;
    // no mouse emulation, so no hover and no click held back; the page's own click instead
    e.preventDefault();
    // a tipped thing with no action of its own shows its tip (display/tapTip), a dimmed one too
    onTap?.(el);
    // a field's keyboard is its own to put away (FilterInput blurs on a press outside its box,
    // pointer events untouched here): blurring it here too took its own clear for outside
    // a disabled button takes no click, as the browser's own wouldn't give it one
    if (el.closest("button:disabled")) return;
    el.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        composed: true,
        view: doc.defaultView,
        detail: 1,
        clientX: t.clientX,
        clientY: t.clientY,
        screenX: t.screenX,
        screenY: t.screenY,
      }),
    );
  };
  const cancelled = (): void => {
    start = null;
  };
  doc.addEventListener("scroll", scrolled, { capture: true, passive: true });
  doc.addEventListener("touchstart", began, { capture: true, passive: true });
  // not passive: its default (the mouse emulation and the browser's click) is what it cancels
  doc.addEventListener("touchend", ended, { capture: true, passive: false });
  doc.addEventListener("touchcancel", cancelled, { capture: true, passive: true });
  return () => {
    doc.removeEventListener("scroll", scrolled, { capture: true });
    doc.removeEventListener("touchstart", began, { capture: true });
    doc.removeEventListener("touchend", ended, { capture: true });
    doc.removeEventListener("touchcancel", cancelled, { capture: true });
  };
}
