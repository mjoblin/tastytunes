import { X } from "lucide-react";
import { cx } from "@/lib/format";
import { onDisplayPage } from "@/lib/onDisplayPage";

/** A second screen's round button at a finger's size (44 px): the ringed disc the close is, and
 *  the buttons beside it in a panel's header (display/PageList), so they read as one set. */
export const PAGE_DISC =
  "grid h-11 w-11 shrink-0 place-items-center rounded-full bg-panel/85 text-dim ring-1 ring-edge backdrop-blur motion-safe:active:scale-90 [-webkit-tap-highlight-color:transparent]";

/**
 * The one dismiss-a-surface control: a circular close "x" with the app's
 * standard hover fill. Every modal / panel / overlay / mini-player close uses
 * it so they can't drift apart (this replaced a split where panels had the
 * circle-fill and modals had a plain color-only hover).
 *
 * NOT for destructive per-row "remove" x's (e.g. queue rows) — those keep
 * their own alert-colored idiom so a delete never looks like a dismiss.
 *
 * `className` carries positioning/tooltip extras (e.g. `no-drag`, the
 * `tip-*` classes, absolute placement); `tip` sets the tooltip text.
 *
 * ON A SECOND SCREEN (0.18.0) it is touched, not clicked: a finger's size (44 px), a ringed disc
 * that reads over a picture or inside a panel alike, the one close every surface there uses (the
 * Liner Notes screen, the list, the scenes, the sleep timer, the booklet, a card), where three
 * styles had grown; a small card's in the same look a size down (pageSize "sm").
 */
export function CloseButton({
  onClick,
  size = 16,
  label = "Close",
  tip,
  className,
  attrs,
  pageSize = "lg",
}: {
  onClick: () => void;
  size?: number;
  /** On a second screen: "lg", a finger's 44 px, for a screen or a panel; "sm", a 32 px disc for a
   *  small card (an album's, a performer's, the signal's), its touch still reaching 44 px. */
  pageSize?: "lg" | "sm";
  label?: string;
  tip?: string;
  className?: string;
  /** Data attributes for a surface's own close (a test's handle). */
  attrs?: Record<`data-${string}`, string>;
}): React.JSX.Element {
  if (onDisplayPage())
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        data-page-close
        {...attrs}
        className={cx(
          pageSize === "lg"
            ? PAGE_DISC
            : "relative grid h-8 w-8 shrink-0 place-items-center rounded-full bg-panel/85 text-dim ring-1 ring-edge backdrop-blur motion-safe:active:scale-90 [-webkit-tap-highlight-color:transparent] after:absolute after:-inset-1.5 after:content-['']",
          className,
        )}
      >
        <X size={pageSize === "lg" ? 20 : 16} />
      </button>
    );
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      data-tip={tip}
      {...attrs}
      className={cx(
        // NO transition — hover and press SNAP, like the palette's rows. This
        // control mounts inside backdrop-blurred surfaces (every ModalShell,
        // the lyrics/artist panels), where each animated frame re-runs the
        // blur on software rendering: a 150ms transition crawled at
        // ~117ms/frame there, an untransitioned flip pays one ~50ms frame
        // (both measured, 2026-08-04).
        "p-1.5 rounded-full text-dim hover:text-ink hover:bg-veil2 motion-safe:active:scale-90",
        className,
      )}
    >
      <X size={size} />
    </button>
  );
}
