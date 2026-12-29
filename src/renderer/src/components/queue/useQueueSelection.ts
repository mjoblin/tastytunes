import { useCallback, useEffect, useMemo } from "react";
import { useRowSelection } from "@/components/library/useRowSelection";
import type { QueueListItem } from "@shared/smoip";
import { useStore } from "@/store";
import { isFavorited, setFavorites } from "@/lib/favorites";
import { fromQueueItem, refToFavorite } from "@/lib/mediaRef";
import { onScreenKey } from "@/lib/keyboardOwner";
import { takeFromQueue, type QueueMotion } from "@/lib/queueEdits";
import { trackCount } from "@/lib/releaseFacts";

// The Queue's SELECTION, lifted out of QueueScreen (2026-09-13, after the drag
// hook): the multi-select over the visible rows — the Finder chords, the
// bare-click rule, the pruning as the queue changes, ⌘A, Escape and the
// blank-click clearing are the one row grammar in useRowSelection (folded onto
// it the same evening, over the queue ids) — plus what is the Queue's own: the
// album header's chord, Delete as Remove with its one undo, the batch heart, and
// the bar's block moves. The screen keeps the rows and the bar and takes the
// state back under the old names; the block move belongs to the drag hook and
// reaches the selection late-bound.

/** What the selection reads that the screen declares after it (the drag hook's block move). */
export interface SelectionLate {
  applyBlockMove(blockIds: number[], at: number, undoLabel: string): boolean;
}

type Store = ReturnType<typeof useStore.getState>;

export function useQueueSelection(d: {
  /** The visible rows (a filter narrows them). */
  items: QueueListItem[];
  allItems: QueueListItem[];
  favorites: Store["favorites"];
  scrollElRef: { current: HTMLDivElement | null };
  /** The drag hook's live flag: an Escape that cancels a drag must not also clear the selection. */
  dragLiveRef: { current: boolean };
  /** How the screen draws an edit (lib/queueEdits). */
  motion: QueueMotion;
  late: { current: SelectionLate };
}) {
  const { items, allItems, favorites, scrollElRef, dragLiveRef, motion, late } = d;
  // the row grammar over the visible queue ids (a row without an id is not a
  // row you can pick); the drag's live flag holds Escape for the drag
  const keys = useMemo(() => items.flatMap((it) => (it.id != null ? [it.id] : [])), [items]);
  const {
    selected,
    setSelected,
    rowClick: keyClick,
    anchor: selAnchor,
  } = useRowSelection<number>({ keys, holdEscape: dragLiveRef });
  /** True = the click was a selection chord; the caller must not play. */
  const rowClick = (item: QueueListItem, e: React.MouseEvent): boolean =>
    item.id == null ? false : keyClick(item.id, e);
  /** ⌘-click on an album header toggles its whole run. */
  const groupModClick = (ids: number[], e: React.MouseEvent): boolean => {
    if (!(e.metaKey || e.ctrlKey)) {
      // a bare header click in selection mode exits it too (jump suspended)
      if (selected.size > 0) {
        setSelected(new Set());
        return true;
      }
      return false;
    }
    setSelected((prev) => {
      const next = new Set(prev);
      const allIn = ids.every((id) => next.has(id));
      for (const id of ids) if (allIn) next.delete(id);
      if (!allIn) for (const id of ids) next.add(id);
      return next;
    });
    return true;
  };
  const removeSelected = useCallback((): void => {
    const chosen = items.filter((it) => it.id != null && selected.has(it.id));
    setSelected(new Set());
    takeFromQueue(
      chosen,
      {
        label: chosen.length === 1 ? "Remove Track" : `Remove ${chosen.length} Tracks`,
        said: `Removed ${trackCount(chosen.length)}`,
      },
      motion,
    );
  }, [items, selected, setSelected, motion]);
  // Delete/Backspace is Remove from queue while a selection stands — the
  // Finder/Spotify key (⌘A and Escape are the grammar's, in useRowSelection).
  // Never inside a text box.
  // Quiet while a modal has the keyboard (lib/keyboardOwner): Info over the Queue once took
  // a Backspace as Remove from queue.
  useEffect(() => {
    if (selected.size === 0) return;
    return onScreenKey((e) => {
      const t = e.target;
      if (t instanceof HTMLElement && t.matches("input, textarea, [contenteditable]")) return;
      if (e.key === "Delete" || e.key === "Backspace") removeSelected();
    });
  }, [selected.size, removeSelected]);

  // The selection's favorites as ONE verb with the album-header rule: adds
  // what's missing, and only reads "Remove" when every member is already
  // there. The hearts light up on the rows themselves, so no toast.
  const selFavs = items.flatMap((it) => {
    if (it.id == null || !selected.has(it.id)) return [];
    const ref = fromQueueItem(it);
    const fav = ref ? refToFavorite(ref) : null;
    return fav ? [fav] : [];
  });
  const selAllHearted = selFavs.length > 0 && selFavs.every((f) => isFavorited(f, favorites));
  const heartSelected = (): void => void setFavorites(selFavs, !selAllHearted);

  /** The bar's block moves — unambiguous even under a filter (the visible
   *  selection goes to the very top or bottom of the FULL queue, keeping its
   *  relative order), so unlike drags these stay live while filtering. */
  const moveSelected = (where: "top" | "bottom"): void => {
    const ids = items.flatMap((it) => (it.id != null && selected.has(it.id) ? [it.id] : []));
    if (ids.length === 0) return;
    if (
      !late.current.applyBlockMove(
        ids,
        where === "top" ? 0 : allItems.length - ids.length,
        `Move ${ids.length} ${ids.length === 1 ? "Track" : "Tracks"} to ${where === "top" ? "Top" : "Bottom"}`,
      )
    )
      return;
    // the landing must be SEEN: follow the block to its end of the list, or
    // "Move to bottom" reads as nothing happening. An INSTANT jump — a smooth
    // scroll dies with the reorder's re-render — and the FLIP supplies the
    // motion: the rows fly in from off-screen (under reduced motion both are
    // skipped and it is a clean jump).
    const sc = scrollElRef.current;
    if (sc) sc.scrollTo({ top: where === "top" ? 0 : sc.scrollHeight });
  };

  return {
    selected,
    setSelected,
    selAnchor,
    rowClick,
    groupModClick,
    removeSelected,
    selFavs,
    selAllHearted,
    heartSelected,
    moveSelected,
  };
}
