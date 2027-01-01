import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { cx } from "@/lib/format";
import { openAtChoice } from "@/lib/scroll";
import { LIST_PX, listShift } from "./pickerPlace";

/**
 * A CHOICE ON A SECOND SCREEN (0.18.0): a finger-sized pill that opens its options as a short list
 * of finger-sized rows under it, the choice ticked, a tap outside closing it (and doing nothing
 * else, wherever it lands). The Library's order
 * and Radio's genre and decade alike (the window's Radio has its two pickers since fifteen chips
 * wrapped), so a choice on the page looks and behaves one way.
 */
export function PagePicker<T extends string>({
  options,
  value,
  onChange,
  label,
  listLabel,
  icon,
  align = "left",
  lit = false,
  labelOnPhone = true,
  chevron = false,
  clearLabel,
  onClear,
  attrs,
  listAttrs,
}: {
  options: ReadonlyArray<{ value: T; label: string }>;
  /** The choice, or null while none is (a filter not in force). */
  value: T | null;
  onChange(v: T): void;
  /** What the pill says: the choice's name, or the picker's own while none is chosen. */
  label: string;
  /** The list's name, for a screen reader. */
  listLabel: string;
  icon?: React.ReactNode;
  /** Which edge of the pill the list hangs from. */
  align?: "left" | "right";
  /** The pill lit as a chosen chip is (a filter in force). */
  lit?: boolean;
  /** The pill's words on a phone too (the Library's order shows its icon alone there). */
  labelOnPhone?: boolean;
  /** A down arrow after the words, for a pill that names a filter rather than showing an icon
   *  (Radio's genre and decade, as the window's pickers do). */
  chevron?: boolean;
  /** A first row that takes the choice away, shown while there is one ("Any genre"). */
  clearLabel?: string;
  onClear?: () => void;
  attrs?: Record<`data-${string}`, string>;
  listAttrs?: Record<`data-${string}`, string>;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  // where the pill's foot stood when the list opened: the list takes the room under it and scrolls
  // inside, so a long one (Radio's ten genres, about 500px) never runs past a short screen's edge
  // (a phone on its side, a short browser window)
  const pill = useRef<HTMLButtonElement>(null);
  const [foot, setFoot] = useState(0);
  // and how far it moves sideways to stay whole on the screen (display/pickerPlace)
  const [shift, setShift] = useState(0);
  const toggle = (): void => {
    if (!open && pill.current) setFoot(Math.round(pill.current.getBoundingClientRect().bottom));
    if (!open && pill.current)
      setShift(listShift(align, pill.current.getBoundingClientRect(), window.innerWidth));
    setOpen((o) => !o);
  };
  // A TAP ANYWHERE ELSE CLOSES THE LIST AND NO MORE: the sheet under the list catches it, except in
  // a panel, whose blur keeps a fixed sheet to the panel's own size (New releases' how far back),
  // so a tap on the wash beside it closed the screen; taken here before the page hears it
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent): void => {
      if (root.current?.contains(e.target as Node)) return;
      e.stopPropagation();
      e.preventDefault();
      setOpen(false);
    };
    document.addEventListener("click", away, true);
    return () => document.removeEventListener("click", away, true);
  }, [open]);
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (open) openAtChoice(list.current);
  }, [open]);
  const row = (selected: boolean): string =>
    cx(
      "flex h-11 w-full items-center justify-between rounded-xl px-3 text-left text-[15px]",
      selected ? "bg-veil2 text-ink" : "text-dim",
    );
  return (
    // (a filter's pill gives way on a phone, its words shortened, rather than wrap the row)
    <div ref={root} className={cx("relative", chevron ? "min-w-0 sm:shrink-0" : "shrink-0")}>
      <button
        ref={pill}
        type="button"
        {...attrs}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={toggle}
        className={cx(
          "flex h-11 max-w-full items-center gap-2 rounded-full px-4 text-[14px] ring-1 [-webkit-tap-highlight-color:transparent] motion-safe:active:scale-[0.97]",
          lit ? "bg-veil2 text-ink ring-edge2" : "bg-panel/70 text-dim ring-edge",
        )}
      >
        {icon}
        <span className={labelOnPhone ? "min-w-0 truncate" : "max-sm:sr-only"}>{label}</span>
        {chevron && (
          <ChevronDown
            size={14}
            className={cx("-mr-1 shrink-0", lit ? "text-accent/70" : "text-faint")}
          />
        )}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} />
          <div
            ref={list}
            role="listbox"
            aria-label={listLabel}
            {...listAttrs}
            className={cx(
              "absolute top-full z-30 mt-2 overflow-y-auto overscroll-contain rounded-2xl bg-panel p-1.5 shadow-xl ring-1 ring-edge",
              align === "right" ? "right-0" : "left-0",
            )}
            // the visible height less the pill's foot, the list's 8px gap and 12px clear of the edge
            // and its safe area; three rows at the least
            style={{
              width: LIST_PX,
              translate: `${shift}px`,
              maxHeight: `max(144px, calc(100dvh - ${foot + 8}px - 12px - env(safe-area-inset-bottom, 0px)))`,
            }}
          >
            {/* (the way back out stays in sight however far down the choice is) */}
            {clearLabel && onClear && value != null && (
              <div className="sticky top-0 z-10 -mx-1.5 -mt-1.5 bg-panel px-1.5 pt-1.5">
                <button
                  type="button"
                  role="option"
                  aria-selected={false}
                  onClick={() => {
                    setOpen(false);
                    onClear();
                  }}
                  className={row(false)}
                >
                  {clearLabel}
                </button>
              </div>
            )}
            {options.map((o) => (
              <button
                key={o.value}
                type="button"
                role="option"
                aria-selected={o.value === value}
                onClick={() => {
                  setOpen(false);
                  onChange(o.value);
                }}
                className={row(o.value === value)}
              >
                {o.label}
                {o.value === value && <Check size={16} className="text-accent" />}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
