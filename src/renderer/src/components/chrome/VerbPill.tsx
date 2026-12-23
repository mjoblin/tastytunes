import { cx } from "@/lib/format";

/**
 * AN ALBUM'S VERBS AS ONE PILL BESIDE ITS PLAY BUTTON (0.18.0): the heart, the book and More (and
 * on Liner Notes' album row, add to playlist and save to preset) share one rounded group, a faint
 * fill in a hairline ring, so a row of verbs reads as one thing beside the filled Play rather than
 * as separate rings. One home for both album views (the Library's album page, Liner Notes' album
 * row), so the two can't drift apart. Narrower than its row, the pill wraps whole.
 */
export function VerbPill({
  children,
  className,
  ...attrs
}: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element {
  return (
    <div
      {...attrs}
      className={cx("inline-flex items-center rounded-full bg-veil ring-1 ring-edge2", className)}
    >
      {children}
    </div>
  );
}

/** A verb's button in the pill: `sm` beside Liner Notes' Play album (14px icons), `md` beside the
 *  album page's Play (16px icons, the pill as tall as Play); lit in the accent when its state is on. */
export function verbPillButton(size: "sm" | "md", lit = false): string {
  return cx(
    size === "sm" ? "w-[30px] h-[31px]" : "w-[36px] h-[34px]",
    "rounded-full grid place-items-center hover:bg-veil2 motion-safe:active:scale-90 transition-all",
    lit ? "text-accent hover:text-ink" : "text-dim hover:text-ink",
  );
}
