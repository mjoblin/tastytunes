/**
 * A TIP A FINGER CAN SEE (0.18.0-rc.5): a tip shows under a mouse after a dwell (styles.css
 * [data-tip]), and a finger never hovers, so on a tablet or a phone no tip ever showed: why a Liner
 * Notes tab is dimmed, a dynamic range bar's track and number, a member's years on the band chart,
 * what someone did on a track. A tap on a thing with a tip and no action of its own (a bar, a dot,
 * a heading), or on a control that can't act now (a dimmed tab), shows its tip in a bubble for
 * TAP_TIP_MS, over the thing where there is room, else under it, kept inside the screen. Anything
 * that acts on a tap keeps acting. The next tap anywhere, or a scroll, puts it away. The page's own
 * taps reach it (display/fastTap), so only a finger's. While a finger is what touches the page, the
 * hover tips stay away (TOUCH_TIPS on the root, styles.css): an iPad keeps a touched thing hovered,
 * so a tapped bar showed its hover tip and the bubble both; a mouse or a trackpad moving brings them
 * back (an iPad with a trackpad case).
 */

/** Set on the page's root while a finger is what touches it: the hover tips held back. */
export const TOUCH_TIPS = "data-touch-tips";

/** How long a tapped tip shows. */
export const TAP_TIP_MS = 3_000;
/** How far from the screen's edges, and from the thing, the bubble keeps. */
export const TIP_GAP_PX = 8;

/** What acts on a tap of its own: a tip inside one is its, not the tap's. */
const ACTS = 'a[href], button, [role="button"], input, select, textarea, label, summary';

/** Whether a tap shows a thing's tip: it has one, and it isn't inside a control that can act now
 *  (a dimmed control's tip shows; a working one's tap is its action). */
export const tapShowsTip = (
  tip: string | null | undefined,
  control: { canAct: boolean } | null,
): boolean => !!tip && (control == null || !control.canAct);

/** The tipped thing a tap landed on, where the tap shows its tip (tapShowsTip); else null. */
export function tipOf(el: Element | null): HTMLElement | null {
  const tipped = el?.closest<HTMLElement>("[data-tip]") ?? null;
  if (!tipped) return null;
  const control = tipped.closest(ACTS);
  const canAct =
    control != null &&
    !control.matches(":disabled") &&
    control.getAttribute("aria-disabled") !== "true";
  return tapShowsTip(tipped.dataset.tip, control ? { canAct } : null) ? tipped : null;
}

/** Where the bubble goes: centred on the thing, above it where it fits, else below, and kept
 *  TIP_GAP_PX inside the screen's edges. */
export function tipPlace(
  box: { left: number; top: number; right: number; bottom: number },
  size: { w: number; h: number },
  screen: { w: number; h: number },
): { left: number; top: number; below: boolean } {
  const centre = (box.left + box.right) / 2;
  const left = Math.max(TIP_GAP_PX, Math.min(centre - size.w / 2, screen.w - size.w - TIP_GAP_PX));
  const above = box.top - TIP_GAP_PX - size.h;
  const below = above < TIP_GAP_PX;
  const top = below ? Math.min(box.bottom + TIP_GAP_PX, screen.h - size.h - TIP_GAP_PX) : above;
  return { left, top, below };
}

/** The page's one tapped tip: shown for a tap on a tipped thing, put away by the next tap, a
 *  scroll, or its time. */
export function installTapTip(doc: Document = document): {
  tapped(el: Element): void;
  uninstall(): void;
} {
  let bubble: HTMLDivElement | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const hide = (): void => {
    if (timer) clearTimeout(timer);
    timer = null;
    bubble?.remove();
    bubble = null;
  };
  const tapped = (el: Element): void => {
    const was = bubble?.dataset.for;
    hide();
    const tipped = tipOf(el);
    if (!tipped) return;
    const text = tipped.dataset.tip ?? "";
    // a second tap on the same thing puts its tip away
    if (was === text) return;
    const b = doc.createElement("div");
    b.className = "tap-tip";
    b.setAttribute("role", "tooltip");
    b.dataset.tapTip = "";
    b.dataset.for = text;
    b.textContent = text;
    doc.body.appendChild(b);
    const at = tipPlace(
      tipped.getBoundingClientRect(),
      { w: b.offsetWidth, h: b.offsetHeight },
      { w: doc.documentElement.clientWidth, h: doc.documentElement.clientHeight },
    );
    b.style.left = `${at.left}px`;
    b.style.top = `${at.top}px`;
    bubble = b;
    timer = setTimeout(hide, TAP_TIP_MS);
  };
  // a finger down: the hover tips held back; a mouse or trackpad moving: back again
  const touched = (): void => doc.documentElement.setAttribute(TOUCH_TIPS, "");
  const pointed = (e: PointerEvent): void => {
    if (e.pointerType === "mouse") doc.documentElement.removeAttribute(TOUCH_TIPS);
  };
  doc.addEventListener("scroll", hide, { capture: true, passive: true });
  doc.addEventListener("touchstart", touched, { capture: true, passive: true });
  doc.addEventListener("pointermove", pointed, { capture: true, passive: true });
  return {
    tapped,
    uninstall: () => {
      hide();
      doc.removeEventListener("scroll", hide, { capture: true });
      doc.removeEventListener("touchstart", touched, { capture: true });
      doc.removeEventListener("pointermove", pointed, { capture: true });
    },
  };
}
