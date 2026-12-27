import { cx } from "@/lib/format";
import { touchSized } from "@/lib/onDisplayPage";

/** THE LINE THAT OPENS A SECTION'S REST, AND CLOSES IT AGAIN (0.19.0): one quiet line under what
 *  shows, in Liner Notes' related artists, an album's versions and a track's lyrics, a finger's size
 *  on a second screen. */
export function MoreLine({
  open,
  onToggle,
  more,
  less = "Show less",
  ...attrs
}: {
  open: boolean;
  onToggle(): void;
  /** What it says while closed. */
  more: string;
  less?: string;
} & { [data: `data-${string}`]: string | boolean | undefined }): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      {...attrs}
      className={cx(
        "self-start text-faint hover:text-ink transition-colors",
        touchSized() ? "min-h-11 text-[13px]" : "text-[11.5px]",
      )}
    >
      {open ? less : more}
    </button>
  );
}
