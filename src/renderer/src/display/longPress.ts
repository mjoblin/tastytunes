/**
 * A LONG PRESS DOES NOTHING OF THE BROWSER'S (0.20.0): on a second screen a finger resting on a cover
 * or an artist brought up the browser's own menu for the picture (save, copy, share), the picture
 * lifted out of its card. Safari's is turned off in the styles (-webkit-touch-callout, .display-page);
 * the other browsers ask through a contextmenu event, answered here. A field keeps its own, which is
 * where paste is, and a mouse keeps its right-click.
 */
export const keepsLongPress = "input, textarea, [contenteditable='true']";

/** Whether this menu is a finger's or a pen's long press on something that isn't a field. */
export const isPageLongPress = (pointerType: string | undefined, onField: boolean): boolean =>
  (pointerType === "touch" || pointerType === "pen") && !onField;

/** Holds back the browser's menu for a long press; the uninstall. */
export function installLongPress(doc: Document = document): () => void {
  const asked = (e: MouseEvent): void => {
    const on = e.target instanceof Element ? e.target : null;
    // a contextmenu is a pointer event where the browser says what pressed, a mouse event elsewhere
    const { pointerType } = e as Partial<PointerEvent>;
    if (isPageLongPress(pointerType, on?.closest(keepsLongPress) != null)) e.preventDefault();
  };
  doc.addEventListener("contextmenu", asked, { capture: true });
  return () => doc.removeEventListener("contextmenu", asked, { capture: true });
}
