import { useRef } from "react";
import { cx } from "@/lib/format";
import { POPOVER_CARD } from "@/components/chrome/Overlay";
import { PopoverChrome } from "@/hooks/usePopover";
import { moveAmongItems, useMenuKeys } from "@/hooks/useMenuKeys";
import { HeldRows } from "@/components/controls/HeldRows";

/**
 * THE LIST UNDER A HEADER'S CHIP (0.19.0): the facet pickers' and the sort's, as PopoverCard is the
 * ⋯ menus' at a point. One card, one way out (a click anywhere else, Escape) and one keyboard
 * (hooks/useMenuKeys), so what a list learns next is learned once; the pickers had gone without
 * the menus' keyboard because each drew its own. Mounted while it is open, inside the chip's own
 * relative box.
 */
export function AnchoredList({
  side,
  onClose,
  className,
  attrs,
  held,
  children,
}: {
  /** The chip's edge it hangs from. */
  side: "left" | "right";
  onClose(): void;
  className?: string;
  /** Data attributes for the list itself (a test's handle). */
  attrs?: Record<`data-${string}`, string>;
  /** The row that takes the choice away, held above the rest (HeldRows). */
  held?: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement | null>(null);
  useMenuKeys(true, ref);
  return (
    <>
      <PopoverChrome onClose={onClose} />
      <div className="fixed inset-0 z-20" onClick={onClose} />
      <div
        ref={ref}
        tabIndex={-1}
        onKeyDown={moveAmongItems}
        {...attrs}
        className={cx(
          // 224 px: the longest sorts ("Duration (longest first)") and their hint fit one line
          "absolute top-full mt-1.5 z-30 flex w-56 flex-col p-1.5 outline-none",
          side === "right" ? "right-0" : "left-0",
          POPOVER_CARD,
          className,
        )}
      >
        <HeldRows held={held} className="space-y-0.5">
          {children}
        </HeldRows>
      </div>
    </>
  );
}

/** One of its rows: lit when it is the choice, with a count or a mark at its end. */
export function AnchoredItem({
  current,
  label,
  end,
  onClick,
  ariaLabel,
  attrs,
}: {
  current: boolean;
  label: string | undefined;
  end?: React.ReactNode;
  onClick(): void;
  /** Said in place of the label, where a press does something else than choose it. */
  ariaLabel?: string;
  attrs?: Record<`data-${string}`, string | undefined>;
}): React.JSX.Element {
  return (
    <button
      aria-current={current || undefined}
      aria-label={ariaLabel}
      onClick={onClick}
      {...attrs}
      className={cx(
        "w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-[13px] transition-colors",
        current ? "text-accent bg-accentdim" : "text-dim hover:text-ink hover:bg-veil",
      )}
    >
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {end}
    </button>
  );
}
