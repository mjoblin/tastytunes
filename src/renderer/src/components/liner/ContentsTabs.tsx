import { cx } from "@/lib/format";
import { touchSized } from "@/lib/onDisplayPage";

/** One of the screen's tabs. */
export interface ContentsTab<T extends string> {
  value: T;
  label: string;
  /** Nothing to show there: the tab stands all the same, dimmed and inert, so the row never
   *  reshapes as the music changes. */
  disabled?: boolean;
  /** The words shown on hover (why a tab is dimmed). */
  tip?: string;
  /** data-* for harnesses. */
  attrs?: Record<`data-${string}`, string>;
}

/**
 * LINER NOTES' TABS, A CONTENTS LINE (0.18.0): the pages' names beside the screen's title in the
 * title's own typeface, the open one underlined, as a booklet lists what is inside. The filled
 * toggle (controls/Segmented) picks how a list is shown; these turn the pages of something to
 * read, which is also what tells this screen from the Library, whose lenses have the same names.
 *
 * The line is gold while the pages follow what's playing, as gold is what's playing everywhere;
 * on an album or an artist opened to read about, it is the accent, a tab selected.
 *
 * The box is a toolbar control's (32px, a finger's 44 on a second screen) whatever the typeface:
 * only the word takes the face's optical scale, so the head keeps its height in every one.
 */
export function ContentsTabs<T extends string>({
  tabs,
  value,
  playing,
  onChange,
}: {
  tabs: ReadonlyArray<ContentsTab<NoInfer<T>>>;
  value: T;
  /** The pages follow what's playing. */
  playing: boolean;
  onChange(value: T): void;
}): React.JSX.Element {
  const touch = touchSized();
  return (
    <div
      className={cx(
        "no-drag flex shrink-0 items-center",
        // the first word stands on the title's left edge where the row wraps under it (a phone);
        // beside the title a hairline parts the two
        touch ? "h-11 -ml-3" : "h-8 -ml-2.5",
        "@[540px]:ml-1 @[540px]:before:mr-2 @[540px]:before:h-5 @[540px]:before:w-px @[540px]:before:bg-edge2 @[540px]:before:content-['']",
      )}
    >
      {tabs.map((t) => {
        const on = t.value === value;
        return (
          <button
            key={t.value}
            type="button"
            aria-pressed={on}
            aria-disabled={t.disabled || undefined}
            data-tip={t.tip}
            {...t.attrs}
            onClick={() => {
              if (!t.disabled) onChange(t.value);
            }}
            className={cx(
              // no gap between the buttons, so a press between two words still lands on one
              "flex h-full items-center whitespace-nowrap transition-colors",
              touch ? "px-3 motion-safe:active:scale-95" : "px-2.5",
              t.tip && "tip-bottom",
              // dimmed by its color: the button's opacity would fade its tip as well
              t.disabled
                ? "cursor-default text-faint/70"
                : on
                  ? "text-ink"
                  : "text-dim hover:text-ink",
            )}
          >
            {/* 3px down from the middle, which puts the words on the title's baseline */}
            <span className="relative flex h-8 items-center pt-1.5">
              <span
                className={cx(
                  "font-display font-medium tracking-tight",
                  touch ? "text-[19px]" : "text-[17px]",
                )}
              >
                {t.label}
              </span>
              <span
                aria-hidden
                data-liner-tab-line
                className={cx(
                  "absolute inset-x-0 bottom-0 h-0.5 origin-left rounded-full transition-[scale,background-color] duration-200 motion-reduce:transition-none",
                  playing ? "bg-gold" : "bg-accent",
                  on ? "scale-x-100" : "scale-x-0",
                )}
              />
            </span>
          </button>
        );
      })}
    </div>
  );
}
