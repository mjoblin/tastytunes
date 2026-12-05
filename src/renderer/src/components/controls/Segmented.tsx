import { cx } from "@/lib/format";

export interface SegmentedOption<T> {
  value: T;
  label: string;
  icon?: React.ReactNode;
  /** Optional hover tooltip (uses the app's data-tip treatment). */
  tip?: string;
  /** Rendered but inert and dimmed (e.g. a server with no matches) — the
   *  option stays visible so the control never reshapes with the data. */
  disabled?: boolean;
  /** How many the option holds, in a pill after its label (Choose a picture's sources); null
   *  while it is still being asked, the pill's room kept so the tab keeps its width. */
  count?: number | null;
  /** Data attributes for the option's button (a suite's or a page's hook on one segment). */
  attrs?: Record<`data-${string}`, string>;
}

/**
 * A pill segmented toggle: the active option is filled with the accent, the rest are
 * translucent (bg-panel/70) so the backdrop shows through — matching the
 * queue/preset follow buttons. Generic over the option value type.
 */
export function Segmented<T extends string | number | boolean>({
  value,
  options,
  onChange,
  className,
  modal = false,
  size = "md",
  even = false,
  tipBelow = false,
}: {
  value: T;
  options: Array<SegmentedOption<T>>;
  onChange(value: T): void;
  className?: string;
  /** Inside a ModalShell: no hover transition (its note: they crawl over the blur). */
  modal?: boolean;
  /** "touch": a finger's size, for a page on a tablet (display/ScenePanel), 44px tall; "mid": a
   *  section's own choice on a page (Liner Notes' lineup), 36px, a step under a screen's tabs. */
  size?: "md" | "mid" | "touch";
  /** Every option as wide as the widest, its label centered (a few tabs naming one thing's
   *  views, Liner Notes', where tabs of differing widths read as uneven). */
  even?: boolean;
  /** The options' tips below them rather than above (a control at a screen's top, whose tips
   *  above would run off it). */
  tipBelow?: boolean;
}): React.JSX.Element {
  const touch = size === "touch";
  const mid = size === "mid";
  return (
    <div
      className={cx(
        touch
          ? "no-drag h-11 rounded-lg ring-1 ring-edge bg-panel/70 p-0.5"
          : mid
            ? "no-drag h-9 rounded-lg ring-1 ring-edge bg-panel/70 p-0.5"
            : "no-drag h-8 rounded-lg ring-1 ring-edge bg-panel/70 p-0.5",
        // equal columns, each the widest label's width, in a box no wider than they need
        even ? "grid grid-flow-col auto-cols-[1fr]" : "flex",
        className,
      )}
    >
      {options.map((opt) => (
        <button
          key={String(opt.value)}
          aria-pressed={value === opt.value}
          onClick={() => {
            if (!opt.disabled) onChange(opt.value);
          }}
          aria-disabled={opt.disabled || undefined}
          data-tip={opt.tip}
          {...opt.attrs}
          className={cx(
            // one line always: a two-word label ("All songs") broke in two in a narrow header
            touch
              ? "flex items-center justify-center gap-1.5 px-4 rounded-md text-[14px] whitespace-nowrap motion-safe:active:scale-95"
              : mid
                ? "flex items-center justify-center gap-1.5 px-3.5 rounded-md text-[13px] whitespace-nowrap motion-safe:active:scale-95"
                : cx(
                    "flex items-center gap-1.5 px-3 rounded-md text-[12px] whitespace-nowrap",
                    even && "justify-center",
                  ),
            !modal && "transition-colors",
            opt.tip && (tipBelow ? "tip-bottom" : "tip-top"),
            // dimmed by its color, not the button's opacity, which faded its tip with it
            opt.disabled
              ? "text-faint/50 cursor-default"
              : value === opt.value
                ? "bg-accentdim text-accent"
                : "text-dim hover:text-ink",
          )}
        >
          {opt.icon}
          {opt.label}
          {opt.count !== undefined && (
            // a pill with room for two digits, the count centred in it: a count arriving, or
            // reaching ten, never widens the tab; hidden while it is asked
            <span
              data-segment-count
              className={cx(
                "grid h-4 min-w-[1.375rem] place-items-center rounded-full px-1 text-[10.5px] leading-none tabular-nums",
                opt.count == null && "invisible",
                value === opt.value ? "bg-accent/15 text-accent" : "bg-veil text-faint",
              )}
            >
              {opt.count ?? ""}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
