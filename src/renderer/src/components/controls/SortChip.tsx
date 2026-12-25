import { useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { AnchoredItem, AnchoredList } from "@/components/controls/AnchoredList";
import { HeaderChip } from "@/components/chrome/Chrome";

/**
 * The sort control chip + popover (lifted from LibraryScreen so the library
 * lenses share it): the accent when any non-neutral sort or reverse is active;
 * clicking the active sort flips its direction unless it's noReverse.
 */
export function SortChip<T extends string>({
  sorts,
  neutral,
  value,
  reversed,
  onChange,
  onToggleReverse,
}: {
  sorts: Array<{ value: T; label: string; noReverse?: boolean }>;
  /** The unlit default (server order / relevance). */
  neutral: T;
  value: T;
  reversed: boolean;
  onChange(value: T): void;
  onToggleReverse(): void;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <HeaderChip
        active={value !== neutral || reversed}
        data-tip="Sort"
        aria-label="Sort"
        onClick={() => setOpen((o) => !o)}
        className="tip-bottom p-2"
      >
        <ArrowUpDown size={16} />
      </HeaderChip>
      {open && (
        <AnchoredList side="right" onClose={() => setOpen(false)}>
          {sorts.map((s) => {
            const active = s.value === value;
            const turns = active && !s.noReverse;
            return (
              <AnchoredItem
                key={s.value}
                current={active}
                label={s.label}
                ariaLabel={turns ? `${s.label}, click to reverse` : s.label}
                end={turns && (reversed ? <ArrowUp size={13} /> : <ArrowDown size={13} />)}
                onClick={() => {
                  // clicking the active sort flips its direction
                  if (turns) return onToggleReverse();
                  setOpen(false);
                  if (!active) onChange(s.value);
                }}
              />
            );
          })}
          {/* balanced: a larger text size that does wrap it breaks into even lines */}
          <div className="px-2.5 pt-1 pb-0.5 text-[10.5px] text-faint text-balance">
            Click the active sort to reverse it
          </div>
        </AnchoredList>
      )}
    </div>
  );
}
