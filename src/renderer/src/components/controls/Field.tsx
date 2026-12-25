import { cx } from "@/lib/format";

/**
 * A TEXT FIELD'S LOOK, ONE HOME (0.19.0): the inset well, its edge and how the edge answers focus,
 * the faint placeholder, dimmed while disabled. `className` is the caller's room and type (its
 * width, padding and text size). A name edited in place (a playlist's, a preset's) is the title
 * itself with a line under it, and a filter is a pill of its own (FilterInput): neither is one.
 */
export function Field({ className, ...input }: React.ComponentProps<"input">): React.JSX.Element {
  return (
    <input
      {...input}
      className={cx(
        "bg-bg rounded-lg ring-1 ring-edge outline-none focus:ring-edge2 placeholder:text-faint disabled:opacity-60",
        className,
      )}
    />
  );
}
