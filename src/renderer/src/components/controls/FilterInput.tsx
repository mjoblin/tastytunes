import { useEffect, useRef } from "react";
import { Search, X } from "lucide-react";
import { cx, fmtCount } from "@/lib/format";

/**
 * Compact text filter for the list screens' headers. `/` focuses it from
 * anywhere (useShortcuts); Escape and Enter hand the keyboard back without
 * clearing, the ✕ (or ⌘⌫) clears. Shows shown/total while
 * active; the value lives in the store per screen (session only), so an
 * active filter is always visible in the box.
 */
export function FilterInput({
  value,
  onChange,
  shown,
  total,
  onSubmit,
  lead,
  fill = false,
  size = "md",
  placeholder = "Filter",
  counted = true,
}: {
  value: string;
  onChange(value: string): void;
  shown: number;
  total: number;
  /** Optional Enter action (the Library escalates a filter to a full search). */
  onSubmit?(): void;
  /** A control inside the box after the magnifier, a hairline before the text: the Tracks lens's
   *  "search in" (0.13.0-rc.4). */
  lead?: React.ReactNode;
  /** The box takes its parent's width, the text the room left (the Artists view: the box as wide
   *  as the Artists column below it, which it filters). */
  fill?: boolean;
  /** "touch": a finger's height and reading size, for a second screen (the Library's search). */
  size?: "md" | "touch";
  placeholder?: string;
  /** false: no count beside the words (a find whose results are a list of their own). */
  counted?: boolean;
}): React.JSX.Element {
  const touch = size === "touch";
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Clicks on non-focusable chrome don't move focus off an input, so the
  // caret would keep blinking — blur explicitly when a press lands outside.
  useEffect(() => {
    const onPointerDown = (e: PointerEvent): void => {
      if (
        document.activeElement === inputRef.current &&
        !wrapRef.current?.contains(e.target as Node)
      ) {
        inputRef.current?.blur();
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      // unmounting while focused (screen switch) must restore window dragging
      document.documentElement.classList.remove("filter-focused");
    };
  }, []);

  return (
    <div
      ref={wrapRef}
      // the whole box reads as an input — clicking anywhere in it focuses
      onClick={() => inputRef.current?.focus()}
      className={cx(
        // it may give its text room back when its row is tight (a narrow window), down to 48px
        touch
          ? cx(
              "no-drag flex items-center gap-2 h-11 pl-4 rounded-full ring-1 transition-all min-w-0",
              value ? "pr-0" : "pr-4",
            )
          : "no-drag flex items-center gap-1.5 h-8 pl-2.5 pr-1.5 rounded-lg ring-1 transition-all min-w-0",
        fill && "w-full",
        value ? "ring-accent/50 bg-accentdim" : "ring-edge bg-panel/70 focus-within:ring-edge2",
      )}
    >
      <Search
        size={touch ? 17 : 13}
        className={cx("shrink-0", value ? "text-accent" : "text-faint")}
      />
      {lead && (
        <>
          {lead}
          <span aria-hidden className="w-px h-4 shrink-0 bg-edge2" />
        </>
      )}
      <input
        ref={inputRef}
        data-filter-input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          // ESCAPE RELEASES FOCUS, NEVER CLEARS. A filter is
          // persistent state — remembered per screen and per folder — and the
          // most reflexive key on the keyboard must not destroy it; it used to
          // clear first and release on a second press, which cost the filter
          // every time someone wanted their hotkeys back. Clearing is the ✕
          // and ⌘⌫. Enter releases focus too: the natural end of typing hands
          // the hotkeys back without a reach for Escape.
          if (e.key === "Escape") {
            e.stopPropagation();
            (e.target as HTMLInputElement).blur();
          }
          if (e.key === "Enter") {
            e.preventDefault();
            if (onSubmit) onSubmit();
            else (e.target as HTMLInputElement).blur();
          }
        }}
        onFocus={() => document.documentElement.classList.add("filter-focused")}
        onBlur={() => document.documentElement.classList.remove("filter-focused")}
        placeholder={placeholder}
        spellCheck={false}
        // names as they were typed: a tablet's keyboard changed an artist's to an ordinary word, and
        // its return key says what it does here
        autoCorrect="off"
        autoCapitalize="off"
        enterKeyHint="search"
        // 128px of text (0.16.0-rc.8; 80 since 0.12.0 held ten characters, and two words like a
        // title scrolled): a word or two, not long strings, the count's slot beside it sized
        // separately, so a toolbar still fits most before it wraps
        className={cx(
          // a hint longer than its box ends in "…", never through a letter
          "bg-transparent outline-none text-ink text-ellipsis placeholder:text-faint",
          // 16 px on a touch screen: below it, an iPad's Safari zooms the page to the field
          // the words a size down while it's empty: they only need to be read, and at 16 px they
          // stood out over the screen's own (0.18.0)
          touch ? "text-[16px] placeholder:text-[14px]" : "text-[12.5px]",
          fill ? "flex-1 min-w-0" : "w-32 min-w-12",
        )}
      />
      {/* count + clear always occupy their space so the box never changes
          width — the slot is sized from THIS listing's total ("345/345"
          worst case), so no count it can ever show grows it */}
      {/* a touch field keeps its room for the words until something is typed, the count's and the
          ✕'s alike (a phone's field is narrow, and a second screen's header doesn't mind it
          changing) */}
      {counted && (!touch || value) && (
        <span
          className="font-mono text-[10.5px] text-dim tabular-nums text-right"
          style={{
            minWidth: touch ? undefined : `${Math.max(9, fmtCount(total).length * 2 + 1)}ch`,
          }}
        >
          {value ? `${fmtCount(shown)}/${fmtCount(total)}` : ""}
        </span>
      )}
      <button
        aria-label="Clear filter"
        onClick={() => onChange("")}
        className={cx(
          "rounded-full text-dim hover:text-ink hover:bg-veil2 motion-safe:active:scale-90 transition-all",
          touch
            ? cx("h-11 w-11 shrink-0 place-items-center", value ? "grid" : "hidden")
            : cx("p-1", !value && "invisible pointer-events-none"),
        )}
      >
        <X size={touch ? 17 : 12} />
      </button>
    </div>
  );
}
