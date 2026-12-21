/**
 * WHO HAS THE KEYBOARD (0.12.0, his report: ⌘← moved the app behind the Info window). While a
 * modal is open (any ModalShell: Info, the shortcuts sheet, About, the dialogs), or a popover
 * card (a ⋯ menu, since 0.14.0's K4), the keys are its own: nothing behind it may act on them. Before this, every screen's own key listener
 * had to remember that and none did: the Library's Backspace went up a level behind Info, and
 * the Queue's Delete removed the selected tracks behind it.
 *
 * ModalShell holds the keyboard while it is open. A screen listens through onScreenKey, which
 * stays quiet while a modal holds it (the lint rule window-keydown keeps raw window listeners
 * to the few that own their keys: the app's shortcuts, a popover's or a drag's Escape, the
 * focus-ring modality). The app's shortcuts (useShortcuts) ask modalHasKeyboard and route the
 * keys a modal uses to it.
 *
 * WHAT IS OPEN ON TOP (0.18.0, a second screen's Back): a modal hands its own close as it takes the
 * keyboard, so the page can ask how many are open that it may close, and close the top one first.
 * Back on a page closed the screen under the booklet, or stepped it behind the link card, since
 * what opens inside a screen was counted nowhere. A menu takes the keyboard with no close: Back
 * leaves it to its own Escape.
 */
/** The holders, newest last: a modal with its close, a menu without. */
const holders: Array<{ close: (() => void) | null }> = [];
const heard = new Set<() => void>();
const changed = (): void => {
  for (const h of heard) h();
};

/** A modal takes the keyboard, with its close when Back may close it; the returned function gives
 *  it back (once). */
export function holdKeyboard(close?: () => void): () => void {
  const holder = { close: close ?? null };
  holders.push(holder);
  changed();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const at = holders.indexOf(holder);
    if (at >= 0) holders.splice(at, 1);
    changed();
  };
}

export function modalHasKeyboard(): boolean {
  return holders.length > 0;
}

/** How many open modals Back may close. */
export function closableModals(): number {
  return holders.filter((h) => h.close != null).length;
}

/** Closes the newest modal Back may close: whether there was one. Closed, it is no longer one to
 *  close, though it holds the keyboard until it is gone: a second Back before then closes the one
 *  under it, never this one twice. */
export function closeTopModal(): boolean {
  for (let i = holders.length - 1; i >= 0; i--) {
    const close = holders[i].close;
    if (close) {
      holders[i].close = null;
      close();
      changed();
      return true;
    }
  }
  return false;
}

/** Hears the holders change (a page's count of what is open on top). */
export function onHoldersChange(fn: () => void): () => void {
  heard.add(fn);
  return () => heard.delete(fn);
}

/** SPACE ON A FOCUSED CONTROL PRESSES THE CONTROL, nothing else: a window listener hears the key
 *  too (preventDefault doesn't stop bubbling), so one press pressed the button and played or
 *  paused under it. Space only: a focused button has no use for the arrows and the letters. */
export const spacePresses = (e: Pick<KeyboardEvent, "key" | "target">): boolean =>
  e.key === " " &&
  e.target instanceof Element &&
  e.target.matches('button, [role="button"], a[href], summary');

/** A screen's window key listener, quiet while a modal has the keyboard. */
export function onScreenKey(handler: (e: KeyboardEvent) => void): () => void {
  const listener = (e: KeyboardEvent): void => {
    if (holders.length > 0) return;
    handler(e);
  };
  window.addEventListener("keydown", listener);
  return () => window.removeEventListener("keydown", listener);
}
