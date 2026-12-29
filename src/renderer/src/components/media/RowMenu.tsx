import { useState } from "react";
import type { StreamingSubject } from "@shared/streaming";
import { PopoverCard } from "@/components/chrome/Overlay";
import { MENU_ROW, StreamingRows } from "@/components/media/StreamingMenu";

/**
 * The row ⋯ / right-click menu: a truncated title, then plain verbs. One
 * component because three screens (Favorites, Queue, Playlists) had grown
 * byte-identical private copies — the third one's own comment called itself
 * "third instance", which is the cue to extract.
 *
 * The portal, backdrop, clamp and card surface come from PopoverCard.
 */
export function RowMenu({
  title,
  at,
  items,
  onClose,
}: {
  /** What the menu is about — a track or favorite title, shown truncated. */
  title: string;
  at: { x: number; y: number };
  /** A disabled item stays visible with its reason as a hint line (the
   *  library menus' shape): a vanished verb teaches nothing. */
  items: Array<{
    label: string;
    run: () => void;
    disabled?: boolean;
    hint?: string;
    /** Opens the streaming services in the menu's place, where run would act. */
    streaming?: StreamingSubject;
  }>;
  onClose(): void;
}): React.JSX.Element {
  const [streaming, setStreaming] = useState<StreamingSubject | null>(null);
  return (
    <PopoverCard
      // its own list from the first arrow, and clamped to the screen by its own height
      key={streaming ? "streaming" : "verbs"}
      at={at}
      width="w-52"
      onClose={onClose}
      rightClickCloses
      className="p-1.5 space-y-0.5"
    >
      {streaming ? (
        <StreamingRows subject={streaming} onClose={onClose} />
      ) : (
        <>
          <div className="px-2.5 pt-1 pb-1.5 text-[11px] text-faint truncate">{title}</div>
          {items.map((it) => (
            <button
              key={it.label}
              disabled={it.disabled}
              aria-disabled={it.disabled || undefined}
              data-menu-disabled={it.disabled ? it.label : undefined}
              onClick={() => {
                if (it.disabled) return;
                if (it.streaming) {
                  setStreaming(it.streaming);
                  return;
                }
                onClose();
                it.run();
              }}
              className={
                it.disabled
                  ? "w-full px-2.5 py-1.5 rounded-lg text-left text-[13px] text-faint cursor-default"
                  : MENU_ROW
              }
            >
              {it.label}
              {it.hint ? (
                <span data-menu-hint className="block text-[11px] leading-snug text-faint/80">
                  {it.hint}
                </span>
              ) : null}
            </button>
          ))}
        </>
      )}
    </PopoverCard>
  );
}
