import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/** How long the page's buttons stay after a touch. */
export const SHOWN_MS = 4_000;
/** How long after the buttons show a tap on one is still taken as only showing them: their fade
 *  in (duration-300 on each of them), when a quick second tap would press one not yet seen. */
export const SETTLING_MS = 300;
/** How long a small panel open holds the buttons up with no touch, before both close (the list stays,
 *  display/layers staysOpen); and a finger the page never heard lift, before the buttons go as after
 *  its lift. */
export const HOLD_IDLE_MS = 60_000;

/** Whether a press's click only shows the buttons: they were hidden when it landed, or it was a
 *  finger (or a pen) on a control still fading in (`sinceShown`, ms since they showed). A mouse's
 *  click on one is meant: the pointer moving showed the buttons, and it went to one it could see.
 *  So is any press on a control while the buttons stand (`standing`: the phone remote's layout
 *  keeps them up, whatever the four seconds say). */
export const swallows = (
  shown: boolean,
  sinceShown: number,
  control: boolean,
  touch: boolean,
  standing = false,
): boolean => !(standing && control) && (!shown || (touch && control && sinceShown < SETTLING_MS));

/** Whether a press brings the buttons up: not one that puts them away (`away`), none while a
 *  screen covers the page, and none on a control while the buttons stand (`standing`: the phone
 *  remote's own are already up, so a press on Next or a tile brings up nothing more, and the
 *  corner buttons that would come over the remote's head come only for a touch away from them). */
export const raises = (
  away: boolean,
  covered: boolean,
  standing: boolean,
  control: boolean,
): boolean => !away && !covered && !(standing && control);

/** Whether a swallowed press is kept whole from what it landed on: a control that acts on the
 *  finger itself, going down and lifting, rather than on its click (the seek bar, which seeks at
 *  the lift; the power disc, which acts on a hold), where swallowing the click alone would still
 *  let it act. */
export const keptWhole = (swallowed: boolean, onPress: boolean): boolean => swallowed && onPress;

/** What a minute with nobody at the screen lets go of: a panel open closes ("close", the buttons
 *  going four seconds later as after any touch; the page leaves the list); with none open, a finger whose lift
 *  never came lets the buttons go as its lift would have ("hide"), and as they go, the controls
 *  that held it let it go too (the seek bar's mark, the power disc's press); otherwise nothing. */
export const lapsed = (hold: boolean, down: boolean): "close" | "hide" | null =>
  hold ? "close" : down ? "hide" : null;

/**
 * THE PAGE'S TOUCH SURFACE (0.17.0, Display on other screens): one home for when the page's own
 * buttons show (the corner buttons, display/ScenePanel; the transport, display/PageTransport). A touch
 * anywhere shows them for SHOWN_MS, the time starting again at every touch and held while a finger
 * is down or `hold` is true (a panel or a list open); on a computer the pointer moving shows them
 * too, never a still one. THE FIRST TOUCH ONLY SHOWS: a touch on a page whose buttons are hidden is swallowed before
 * its click reaches anything, so a tap where the play button will appear never presses it, and so
 * is a tap on a control in the SETTLING_MS they take to fade in.
 * A TOUCH AWAY FROM THEM PUTS THEM AWAY: with the buttons up and nothing open, a deliberate tap on
 * the picture, away from every control, lets them go at once (the dim lifting at its own pace)
 * rather than holding them up another four seconds. With a panel or a list open, a tap outside
 * only closes that.
 * THE HOLD HAS A LIMIT: a panel left open lets go after HOLD_IDLE_MS with nobody at the screen
 * (`onIdle` closes it), and the four seconds run as after any touch, so the buttons still go, and it
 * can rest (display/rest). The list stays open, a phone's buttons with it, and rests as the screens
 * over the page do (display/sheetUse). The same minute lets go
 * of a finger the page never heard lift (low on an iPad a sideways drag is the system's,
 * display/PageTransport), whether or not anything is open: it is armed at every press.
 * COVERED, NOTHING IS SWALLOWED: while Liner Notes or the booklet covers the page (`covered`), its
 * buttons can't be seen, so a tap there is the reader's, never one that only shows them (a tab of
 * Liner Notes took a second tap, or a longer press, four seconds after the last).
 * STANDING, NOTHING ON A CONTROL IS SWALLOWED: while the phone remote's layout keeps the buttons up
 * (`standing`), a tap on one is meant (four quiet seconds made every first tap on Pause, a tile or
 * the level only show buttons already showing), and brings up nothing more (raises): the corner
 * buttons, over the remote's head, come for a touch away from its controls.
 */

/** A control, or anything a touch on means to use (a panel's, a list's, the sleep timer's sheet's
 *  or the seek bar's own area). */
const CONTROL =
  'button, a, input, select, textarea, label, [role="button"], [role="switch"], [role="tab"], [role="slider"], [data-page-scenes], [data-page-queue], [data-page-sleep-sheet], [data-page-seek]';
export const onControl = (t: EventTarget | null): boolean =>
  t instanceof Element && t.closest(CONTROL) != null;
/** A control that acts on the finger itself rather than on its click (keptWhole). */
const ON_PRESS = "[data-page-seek], [data-page-hold]";
const onPress = (t: EventTarget | null): boolean =>
  t instanceof Element && t.closest(ON_PRESS) != null;
/** Until when a scroll is the page's own, and so nobody at the screen. */
let ownScrollTill = 0;
/** How long a glide the page makes itself may scroll. */
const OWN_SCROLL_MS = 1_000;
/** Says the page is about to scroll something itself (the queue following what plays). */
export const scrollsItself = (): void => void (ownScrollTill = Date.now() + OWN_SCROLL_MS);

/** Calls `touched` at every sign of someone at the screen (a press, a pointer moved, a scroll, the
 *  wheel, a letter typed: a tablet's keyboard is no part of the page, so typing a name touched
 *  nothing, and the list closed under it), until the returned stop. */
export function onTouches(touched: () => void): () => void {
  const moved = (e: PointerEvent): void => {
    // a still pointer's move is the page changing under it, nobody at the screen
    if (e.pointerType === "mouse" && e.movementX === 0 && e.movementY === 0) return;
    touched();
  };
  const scrolled = (): void => {
    if (Date.now() >= ownScrollTill) touched();
  };
  const opts = { capture: true, passive: true };
  window.addEventListener("pointerdown", touched, opts);
  window.addEventListener("pointermove", moved, opts);
  window.addEventListener("scroll", scrolled, opts);
  window.addEventListener("wheel", touched, opts);
  window.addEventListener("input", touched, opts);
  return () => {
    window.removeEventListener("pointerdown", touched, opts);
    window.removeEventListener("pointermove", moved, opts);
    window.removeEventListener("scroll", scrolled, opts);
    window.removeEventListener("wheel", touched, opts);
    window.removeEventListener("input", touched, opts);
  };
}

/** Where the music's own buttons are, which a touch on a dimmed screen still means. */
const PLAYBACK = "[data-page-sheet-bar], [data-page-transport]";

/** Whether a press only wakes a screen: it rested, or woke so little before that the press is the one
 *  that woke it, and it isn't on one of the music's own buttons. */
export const onlyWakes = (resting: boolean, sinceWoke: number, playback: boolean): boolean =>
  (resting || sinceWoke < SETTLING_MS) && !playback;

/**
 * THE FIRST TOUCH ON A DIMMED SCREEN ONLY WAKES IT (0.20.0): with the list or a screen open over the
 * page (`open`), left till it rested, a touch to see it again landed on whatever was under it, a row of
 * the queue among them, and played it. The music's own buttons still act: a tap on play is meant. The
 * display itself has its own rule (useTouchShown).
 */
export function useWakingTouch(resting: boolean, open: boolean): void {
  const wokeAt = useRef(-Infinity);
  const rested = useRef(resting);
  useLayoutEffect(() => {
    if (rested.current && !resting) wokeAt.current = Date.now();
    rested.current = resting;
  }, [resting]);
  useEffect(() => {
    if (!open) return;
    let swallow = false;
    const pressed = (e: PointerEvent): void => {
      const playback = onControl(e.target) && (e.target as Element).closest(PLAYBACK) != null;
      swallow = onlyWakes(rested.current, Date.now() - wokeAt.current, playback);
    };
    const clicked = (e: MouseEvent): void => {
      if (!swallow) return;
      swallow = false;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("pointerdown", pressed, true);
    window.addEventListener("click", clicked, true);
    return () => {
      window.removeEventListener("pointerdown", pressed, true);
      window.removeEventListener("click", clicked, true);
    };
  }, [open]);
}

export function useTouchShown(
  hold: boolean,
  onIdle?: () => void,
  covered = false,
  standing = false,
): {
  /** The page's buttons show. */
  shown: boolean;
  /** Put them away at once: a panel closed by its X, a tap beside it or Back, from a touch, comes
   *  back to the plain display, not to the buttons a touch shows (they had stood four seconds
   *  more). After a mouse's press it leaves them: the pointer's next move would bring them back at
   *  once, a blink. */
  putAway(): void;
} {
  const [shown, setShown] = useState(false);
  const coveredRef = useRef(covered);
  coveredRef.current = covered;
  const standingRef = useRef(standing);
  standingRef.current = standing;
  const shownRef = useRef(false);
  /** When the buttons last came up. */
  const shownAt = useRef(0);
  const holdRef = useRef(hold);
  const idleRef = useRef(onIdle);
  const down = useRef(false);
  /** Whether the last press was a finger's (or a pen's), not a mouse's. */
  const touched = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // both touch only refs and state's setter, so they never change
  const show = useCallback((on: boolean): void => {
    if (on && !shownRef.current) shownAt.current = Date.now();
    shownRef.current = on;
    setShown(on);
  }, []);
  const later = useCallback((): void => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!holdRef.current && !down.current) timer.current = setTimeout(() => show(false), SHOWN_MS);
  }, [show]);
  useEffect(() => {
    holdRef.current = hold;
    if (hold) {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    } else if (shownRef.current) later();
  }, [hold, later]);
  useEffect(() => {
    idleRef.current = onIdle;
  }, [onIdle]);
  // the hold's limit, and a finger's: every touch, pointer move or scroll starts the minute again,
  // with a panel or a list open or not
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    function arm(): void {
      clearTimeout(t);
      t = setTimeout(() => {
        // a finger down this long with no word from it is a lift that never came
        const lets = lapsed(holdRef.current, down.current);
        down.current = false;
        if (lets === "close") idleRef.current?.();
        else if (lets === "hide") later();
      }, HOLD_IDLE_MS);
    }
    arm();
    const stop = onTouches(arm);
    return () => {
      clearTimeout(t);
      stop();
    };
  }, [hold, later]);
  useEffect(() => {
    // whether this touch's click is the one that showed the buttons
    let swallow = false;
    // whether this touch, away from every control, puts the buttons away when it lifts
    let away = false;
    const pressed = (e: PointerEvent): void => {
      touched.current = e.pointerType !== "mouse";
      if (e.pointerType === "mouse" && e.button !== 0) return;
      swallow =
        !coveredRef.current &&
        swallows(
          shownRef.current,
          Date.now() - shownAt.current,
          onControl(e.target),
          e.pointerType !== "mouse",
          standingRef.current,
        );
      // the click's swallowing never reaches a control that acts on the finger itself: a quick
      // second tap low on the screen would start the seek bar's seek, so the press stops here
      if (keptWhole(swallow, onPress(e.target))) e.stopPropagation();
      away = shownRef.current && !holdRef.current && !onControl(e.target);
      down.current = true;
      // a touch on a screen over the page (Liner Notes, the Library, Radio) is that screen's, and
      // brings up nothing under it; nor does one on the remote's standing controls (raises)
      if (raises(away, coveredRef.current, standingRef.current, onControl(e.target))) show(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
    const lifted = (): void => {
      if (!down.current) return;
      down.current = false;
      if (away) {
        away = false;
        show(false);
        return;
      }
      later();
    };
    const moved = (e: PointerEvent): void => {
      if (e.pointerType !== "mouse" || down.current) return;
      // a pointer that hasn't moved: the browser's own move when the page changes under a still
      // cursor (a track change, the screen going dark), which would show the buttons unasked
      if (e.movementX === 0 && e.movementY === 0) return;
      if (coveredRef.current) return;
      show(true);
      later();
    };
    const clicked = (e: MouseEvent): void => {
      if (!swallow) return;
      swallow = false;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("pointerdown", pressed, true);
    window.addEventListener("pointerup", lifted, true);
    window.addEventListener("pointercancel", lifted, true);
    window.addEventListener("pointermove", moved);
    window.addEventListener("click", clicked, true);
    return () => {
      window.removeEventListener("pointerdown", pressed, true);
      window.removeEventListener("pointerup", lifted, true);
      window.removeEventListener("pointercancel", lifted, true);
      window.removeEventListener("pointermove", moved);
      window.removeEventListener("click", clicked, true);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [show, later]);
  // A SCREEN OVER THE PAGE PUTS THE BUTTONS UNDER IT AWAY (0.18.0): as it opens they go (out of
  // sight under it), and no touch on it brings them back, so closing it comes back to the display
  // at rest with nothing to fade; they had stood under it, shown, and faded out as it closed, a
  // flash of them on the way back to the plain display
  useEffect(() => {
    if (!covered || !shownRef.current) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    show(false);
  }, [covered, show]);
  const putAway = useCallback((): void => {
    if (!touched.current) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    down.current = false;
    show(false);
  }, [show]);
  return { shown, putAway };
}
