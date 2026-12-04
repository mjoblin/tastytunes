/**
 * THE BROWSER'S BACK OVER THE PAGE (0.18.0, Display on other screens): what the page opens over
 * itself (Liner Notes, the Library and Radio, the list, the sleep timer, the volume ring, the
 * scene panel) holds one entry of the browser's own history while it is open, so Back (an Android
 * phone's, Safari's swipe from the edge, a mouse's side button) steps back within it or closes it,
 * and never leaves the page. Without the entry, Back with the Library open went to whatever came
 * before the page, or closed a Home Screen app.
 *
 * ONE ENTRY, NEVER MORE: a step back within the screens over the page takes the entry and puts it
 * again, and what closes another way (its close, a tap around it, the screen going dark) takes its
 * entry back with it, so the history behind the page is as it was. A page reloaded on an entry of
 * its own, with nothing open, steps off it; Forward onto one with nothing open does the same.
 */

/** The window's history and its pops, as the page uses them (a stand-in in the tests). */
export interface BackWindow {
  history: Pick<History, "state" | "pushState" | "back">;
  addEventListener(type: "popstate", fn: (e: { state: unknown }) => void): void;
  removeEventListener(type: "popstate", fn: (e: { state: unknown }) => void): void;
}

const MARK = "tastytunesOpen";
/** Whether a history entry is one the page put for what it has open. */
export const ownEntry = (state: unknown): boolean =>
  typeof state === "object" && state !== null && (state as Record<string, unknown>)[MARK] === true;

export interface BrowserBack {
  /** Whether anything is open over the page now. */
  open(now: boolean): void;
  stop(): void;
}

/**
 * Back while something is open calls `back`, which steps back within it (answering true: it is
 * still open, and the entry is put again) or closes it (false).
 */
export function browserBack(win: BackWindow, back: () => boolean): BrowserBack {
  let open = false;
  // a step back of the page's own (taking its entry) on its way: its pop is not the reader's Back
  let leaving = false;
  const put = (): void => {
    try {
      win.history.pushState({ [MARK]: true }, "");
    } catch {
      // a browser that refuses (too many in a moment): Back leaves the page, as before
    }
  };
  const take = (): void => {
    leaving = true;
    win.history.back();
  };
  const onPop = (e: { state: unknown }): void => {
    if (leaving) {
      leaving = false;
      // opened again while the step was on its way
      if (open && !ownEntry(win.history.state)) put();
      return;
    }
    if (ownEntry(e.state)) {
      // Forward onto an entry of the page's with nothing open
      if (!open) take();
      return;
    }
    if (!open) return;
    // Back took the entry: a step back within what is open, or it closes
    if (back()) put();
  };
  win.addEventListener("popstate", onPop);
  return {
    open: (now) => {
      open = now;
      if (leaving) return;
      if (now && !ownEntry(win.history.state)) put();
      else if (!now && ownEntry(win.history.state)) take();
    },
    stop: () => win.removeEventListener("popstate", onPop),
  };
}
