import { cx } from "@/lib/format";
import { PANEL_ON_SHEET, SHEET_COLUMN, SHEET_WIDE_COLUMN } from "@/lib/pageSheet";
import { usePhone } from "./upright";

/**
 * THE PANEL UNDER A SCREEN'S HEAD (0.20.0): Radio's stations, Search's finds and the Library's
 * covers, each in the one frame (lib/pageSheet) down to the screen's foot, its body scrolling
 * inside, with wash beside it that closes the screen at a tap (display/sheetClose). Lists read in
 * Liner Notes' column; the Library's is wider, for its covers. A phone has no room beside a wall of
 * covers, so the Library's takes the whole screen there, without a frame.
 */
export function SheetPanel({
  wide = false,
  attrs,
  children,
}: {
  /** The Library's, for covers. */
  wide?: boolean;
  attrs: Record<`data-${string}`, string>;
  children: React.ReactNode;
}): React.JSX.Element {
  const phone = usePhone();
  const framed = !(wide && phone);
  return (
    <div
      className={cx(
        "flex min-h-0 flex-1 flex-col",
        framed && "pb-[max(1.25rem,env(safe-area-inset-bottom,0px))]",
        framed && (wide ? SHEET_WIDE_COLUMN : SHEET_COLUMN),
      )}
    >
      <div
        {...attrs}
        className={cx(
          "flex w-full min-h-0 flex-1 flex-col overflow-hidden",
          !wide && "max-w-[820px]",
          framed && PANEL_ON_SHEET,
        )}
      >
        {children}
      </div>
    </div>
  );
}
