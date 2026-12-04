/**
 * THE BROWSER'S BACK OVER THE PAGE (0.18.0, Display on other screens): what the page opens over
 * itself (Liner Notes, the Library and Radio, the list, the sleep timer, the volume ring, the
 * scene panel) holds entries of the browser's own history while it is open, so Back (an Android
 * phone's, Safari's swipe from the edge, a mouse's side button) steps back within it or closes it,
 * and never leaves the page. Without them, Back with the Library open went to whatever came before
 * the page, or closed a Home Screen app.
 *
 * ONE ENTRY FOR EACH STEP, PUT ONLY ON A TAP: an entry when something opens, one more for each
 * step forward within the screens over the page (another tab, an album held), each put as the tap
 * that made it lands; Back takes one and the page steps back once. NEVER AN ENTRY FROM INSIDE A
 * BACK: Chrome skips the page's entries on its Back button once one is added with no touch since
 * the last Back, so the one entry put again from inside each Back left the second Back in a row
 * dead on a computer (the browser answered there was nothing to go back to; Liner Notes stayed
 * open), and on Android closing the tab. What steps back another way (the swipe, the screen's own
 * keys) takes one entry with it, and a close takes all that are left, so the history behind the
 * page is as it was. Each entry carries its depth, so a page reloaded on one of its own entries, or
 * a Forward onto them with less open, steps off them to where the page stands.
 */

/** The window's history and its pops, as the page uses them (a stand-in in the tests). */
export interface BackWindow {
  history: Pick<History, "state" | "pushState" | "go">;
  addEventListener(type: "popstate", fn: (e: { state: unknown }) => void): void;
  removeEventListener(type: "popstate", fn: (e: { state: unknown }) => void): void;
}

const MARK = "tastytunesOpen";
/** Whether a history entry is one the page put for what it has open. */
export const ownEntry = (state: unknown): boolean =>
  typeof state === "object" && state !== null && (state as Record<string, unknown>)[MARK] === true;
/** How many steps over the page an entry stands for: 0 for one not the page's. */
export const depthOf = (state: unknown): number => {
  if (!ownEntry(state)) return 0;
  const d = (state as Record<string, unknown>).depth;
  return typeof d === "number" && Number.isInteger(d) && d > 0 ? d : 1;
};

export interface BrowserBack {
  /** How many steps over the page are open now: 0 nothing, 1 something open, one more for each
   *  step forward within the screens over the page. Called as they change, never from a Back. */
  update(steps: number): void;
  stop(): void;
}

/**
 * Back while something is open calls `stepBack` once for each entry it took, each a step back
 * within the screens over the page or a close; the page then says its steps again (update), which
 * now match the entries.
 */
export function browserBack(win: BackWindow, stepBack: () => void): BrowserBack {
  let steps = 0;
  // a move of the page's own (taking entries) on its way: its pop is not the reader's Back
  let leaving = false;
  const here = (): number => depthOf(win.history.state);
  const put = (depth: number): void => {
    try {
      win.history.pushState({ [MARK]: true, depth }, "");
    } catch {
      // a browser that refuses (too many in a moment): Back leaves the page, as before
    }
  };
  const meet = (): void => {
    const have = here();
    if (steps > have) for (let d = have + 1; d <= steps; d++) put(d);
    else if (steps < have) {
      leaving = true;
      win.history.go(steps - have);
    }
  };
  const onPop = (): void => {
    if (leaving) {
      leaving = false;
      // what is open changed while the move was on its way: meet it now
      meet();
      return;
    }
    const have = here();
    // the reader's Back took entries: the page steps back as many times, and puts none; it stands
    // where the entries do now (a second Back before the page says so steps from here)
    if (have < steps) {
      for (let n = steps - have; n > 0; n--) stepBack();
      steps = have;
    }
    // Forward onto the page's entries with less open: back off them, to where the page stands
    else if (have > steps) {
      leaving = true;
      win.history.go(steps - have);
    }
  };
  win.addEventListener("popstate", onPop);
  return {
    update: (now) => {
      steps = Math.max(0, now);
      if (!leaving) meet();
    },
    stop: () => win.removeEventListener("popstate", onPop),
  };
}
