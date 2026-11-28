import { cx } from "@/lib/format";

/**
 * The app's switch, extracted from Settings' Toggle so inline spots (the
 * sleep popover, schedule cards) speak the same control language — "sm" is
 * the compact size those tight rows need. Disabled keeps it visible: a rule
 * worth knowing (an end-of-track timer can't fade) reads better greyed than
 * hidden.
 */
export function Switch({
  checked,
  onChange,
  size = "md",
  disabled = false,
  label,
}: {
  checked: boolean;
  onChange(next: boolean): void;
  /** "lg": a finger's size, for a page on a tablet (display/ScenePanel). */
  size?: "md" | "sm" | "lg";
  disabled?: boolean;
  /** Its name for assistive technology, where no visible label wraps it. */
  label?: string;
}): React.JSX.Element {
  const sm = size === "sm";
  const lg = size === "lg";
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.preventDefault();
        if (!disabled) onChange(!checked);
      }}
      className={cx(
        "relative shrink-0 rounded-full transition-colors",
        sm ? "h-4 w-7" : lg ? "h-7 w-12" : "h-5 w-9",
        checked ? "bg-accent" : "bg-veil2 ring-1 ring-edge",
        disabled && "opacity-40 pointer-events-none",
      )}
    >
      <span
        className={cx(
          "absolute top-0.5 rounded-full bg-bg transition-all",
          sm ? "h-3 w-3" : lg ? "h-6 w-6" : "h-4 w-4",
          checked ? (sm ? "left-[14px]" : lg ? "left-[22px]" : "left-[18px]") : "left-0.5",
        )}
      />
    </button>
  );
}
