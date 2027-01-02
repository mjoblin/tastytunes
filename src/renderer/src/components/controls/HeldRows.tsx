import { useLayoutEffect, useRef } from "react";
import { cx } from "@/lib/format";
import { openAtChoice } from "@/lib/scroll";

/**
 * A LIST OF CHOICES UNDER THE ROW THAT TAKES THE CHOICE AWAY (0.20.0), for the window's pickers and
 * a second screen's: the row stays in sight above what scrolls, and the rows dissolve before they
 * reach it (styles.css fade-top). Held inside the scroller it needed a ground of its own, and on a
 * card the covers show through that was a dark block. The card is a column with 6px around its
 * rows (p-1.5), which the scroller reaches past, so its bar sits at the card's edge.
 */
export function HeldRows({
  held,
  className,
  children,
}: {
  /** The row above the rest, where the list has one. */
  held?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const rows = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => openAtChoice(rows.current), []);
  return (
    <>
      {held && <div className="shrink-0">{held}</div>}
      <div
        ref={rows}
        data-held-rows
        className={cx(
          "relative -mx-1.5 -mb-1.5 min-h-0 overflow-y-auto overscroll-contain px-1.5 pb-1.5 pt-1.5",
          held
            ? "fade-top rounded-b-[inherit] [--fade-top-clear:0px] [--fade-top-solid:6px]"
            : "-mt-1.5 rounded-[inherit]",
          className,
        )}
      >
        {children}
      </div>
    </>
  );
}
