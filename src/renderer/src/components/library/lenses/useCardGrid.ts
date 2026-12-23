import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useWindowedList, type WindowedList } from "@/hooks/useWindowedList";
import { SORT_BREAK_H } from "./SortBreak";
import { cardRows, stepInRows } from "./cardRows";

// The lenses' card grid, moved out of the Albums lens (0.13.0 round 12) when the Artists lens
// took cards too: one home for how a lens's cards are laid out, windowed and brought back to
// the spot a trip away left.

/** Past this many cards a lens's grid windows its rows (0.11.0 sweep, for review). */
export const WINDOW_CARDS_ABOVE = 120;

/**
 * THE SCROLLBAR'S ROOM, HELD FROM THE START (0.13.0: the Albums lens's grid seemed to grow its
 * cards as it opened). A windowed grid counts its columns from its width before
 * any row exists, so before the rows overflow and the 10 px scrollbar arrives; where those 10 px
 * took a column away (a window just above a column boundary) the grid painted one more column,
 * then every card grew a fifth (160 to 202 px, S147). The lens's scroller keeps the scrollbar's
 * gutter whether it scrolls or not, so the width the grid measures is the width it keeps.
 */
export const CARD_GRID_SCROLLER: React.CSSProperties = { scrollbarGutter: "stable" };

/**
 * WINDOWED CARDS (0.11.0 sweep): past a lens's threshold the cards grid renders only the rows of
 * cards near the scroller's viewport, as many columns as auto-fill would give (from the measured
 * width inside the scroller, its scrollbar excluded), the rows' pitch measured by
 * useWindowedList. Until the width is measured (the layout effect, before the first paint) it
 * renders none: it rendered every tile, and at 5,000 albums that first pass, its pictures each
 * reading their ancestors' styles, took 1.5 of the lens's 1.9 s to open (0.13.0, the scale
 * fixture). Below the threshold every tile renders, in an auto-fill grid. `bodyRef` goes on the
 * element inside the scroller whose width the columns share.
 */
export function useCardGrid({
  scrollRef,
  count,
  cardSize,
  cardGap,
  fillRows,
  windowed,
  rowSelector,
  restoreTop,
  breakAt = null,
  lineHeight,
}: {
  scrollRef: React.RefObject<HTMLDivElement | null>;
  /** How many cards. */
  count: number;
  cardSize: number;
  cardGap: number;
  fillRows: boolean;
  /** Render only the rows near the viewport (the lens's threshold passed). */
  windowed: boolean;
  /** The windowed rows' selector, for their measured pitch. */
  rowSelector: string;
  /** The scroller's spot when the lens was last left, read once as it mounts. */
  restoreTop: number;
  /** Where an order's known part ends (lenses/SortBreak): the card there starts a fresh row, a
   *  heading above it. */
  breakAt?: number | null;
  /** A list instead of a grid (a second screen's Library as rows, 0.18.0): one column of lines
   *  this tall, `cardGap` between them, windowed and brought back the same way. */
  lineHeight?: number;
}): {
  bodyRef: React.RefObject<HTMLDivElement | null>;
  /** The measured width inside the scroller; 0 until the first layout. */
  width: number;
  cols: number;
  win: WindowedList;
  /** The grid's columns: `cols` for a windowed row, "auto-fill" for the whole grid. */
  gridColumns(n: number | "auto-fill"): string;
  /** The windowed rows' cards: the first of row `r`, one past its last, and the row card `i` is
   *  in (a break starts a fresh row, so the rows after it count from it). */
  rowStart(r: number): number;
  rowEnd(r: number): number;
  rowOf(i: number): number;
  /** The row a break heads, its heading above its cards (data-win-kind "headed"), or null. */
  headedRow: number | null;
  /** The arrow keys' step through the same rows (hooks/useListKeys), where a break leaves some of
   *  them short; undefined without one, every row then full but the last. */
  step: ((key: string, at: number) => number | null) | undefined;
} {
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    setWidth(el.getBoundingClientRect().width);
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const cols = lineHeight ? 1 : Math.max(1, Math.floor((width + cardGap) / (cardSize + cardGap)));
  const colWidth = fillRows ? (width - cardGap * (cols - 1)) / cols : cardSize;
  // A BREAK STARTS A FRESH ROW: the rows before it hold the known part, the rest count from it
  const grid = cardRows(count, cols, breakAt);
  const { rows, rowStart, rowEnd, rowOf, headedRow } = grid;
  const step =
    headedRow == null
      ? undefined
      : (key: string, at: number): number | null => stepInRows(key, at, count, grid);
  const kinds = useMemo(
    () =>
      headedRow == null
        ? undefined
        : Array.from({ length: rows }, (_, r) => (r === headedRow ? "headed" : "row")),
    [rows, headedRow],
  );
  // the art is square; the title and its second line below it (and the heading, over its row)
  const rowH = lineHeight ? lineHeight + cardGap : Math.round(colWidth) + 52 + cardGap;
  const win = useWindowedList({
    scrollRef,
    count: windowed ? rows : 0,
    itemSelector: rowSelector,
    kinds,
    estimate: headedRow == null ? rowH : { row: rowH, headed: rowH + SORT_BREAK_H },
    overscan: 3,
    enabled: windowed && width > 0,
  });
  // A TRIP AWAY COMES BACK TO THE SPOT, once the grid can hold it: the windowed grid holds no
  // rows until it has measured its width, and a scrollTo then clamped the spot to 0 (the
  // useScrollMemory rule), so settle a few frames, and apply once more after the rows it lands
  // on have been measured (their height was an estimate until then)
  const target = useRef(restoreTop);
  useEffect(() => {
    const top = target.current;
    if (top <= 0) return;
    let frames = 0;
    let landed = 0;
    let raf = requestAnimationFrame(function apply() {
      const sc = scrollRef.current;
      if (!sc) return;
      if (landed > 0 || sc.scrollHeight - sc.clientHeight >= top || frames++ > 30) {
        sc.scrollTo({ top });
        if (++landed >= 3 || Math.abs(sc.scrollTop - top) < 1) return;
      }
      raf = requestAnimationFrame(apply);
    });
    return () => cancelAnimationFrame(raf);
  }, [scrollRef]);
  const gridColumns = (n: number | "auto-fill"): string =>
    lineHeight
      ? "minmax(0, 1fr)"
      : fillRows
        ? `repeat(${n}, minmax(${cardSize}px, 1fr))`
        : `repeat(${n}, ${cardSize}px)`;
  return { bodyRef, width, cols, win, gridColumns, rowStart, rowEnd, rowOf, headedRow, step };
}
