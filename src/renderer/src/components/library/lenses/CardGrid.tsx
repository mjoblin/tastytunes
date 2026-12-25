import { SortBreak } from "./SortBreak";
import type { CardGridLayout } from "./useCardGrid";

/**
 * A CARD GRID DRAWN (0.19.0): the rows near the viewport between their spacers past the windowing
 * threshold, else every card in one auto-fill grid, and the heading where an order's known part ends
 * (lenses/SortBreak), over its own row or across the grid's columns. The window's Albums, Artists
 * and Tracks and a second screen's Library each wrote this out; what lays it out is useCardGrid.
 */
export function CardGrid({
  layout,
  heading,
  roomAbove = 0,
  item,
}: {
  layout: CardGridLayout;
  /** The heading over the rest, for the orders that have one. */
  heading?: { of: "albums" | "artists"; words?: string };
  /** Room over the first card, for a hovered card's growth and ring under the scroller's edge. */
  roomAbove?: number;
  /** Card `i`, keyed. */
  item(i: number): React.JSX.Element;
}): React.JSX.Element | null {
  const { count, breakAt, windowed, win, wholeRef, gap, gridColumns, grid } = layout.drawn;
  const items = (from: number, to: number): React.JSX.Element[] =>
    Array.from({ length: Math.max(0, to - from) }, (_, i) => item(from + i));
  if (!windowed) {
    const all = items(0, count);
    if (heading && breakAt != null && breakAt < count)
      all.splice(
        breakAt,
        0,
        <SortBreak key="break" {...heading} style={{ gridColumn: "1 / -1" }} />,
      );
    return (
      <div
        ref={wholeRef}
        style={{
          display: "grid",
          gridTemplateColumns: gridColumns("auto-fill"),
          gap,
          paddingTop: roomAbove,
        }}
      >
        {all}
      </div>
    );
  }
  // no columns are known until the width is measured, before the first paint
  if (layout.width === 0) return null;
  const columns: React.CSSProperties = {
    display: "grid",
    gridTemplateColumns: gridColumns(layout.cols),
    gap,
  };
  return (
    // overflow-anchor off (the Queue's rule): Chromium's scroll anchoring moved the restored spot
    // as the spacers' estimated heights became measured ones
    <div data-cards-windowed style={{ paddingTop: roomAbove, overflowAnchor: "none" }}>
      {win.padTop > 0 && <div style={{ height: win.padTop }} />}
      {Array.from({ length: win.last - win.first + 1 }, (_, i) => win.first + i).map((r) => {
        const cards = items(grid.rowStart(r), grid.rowEnd(r));
        return heading && r === grid.headedRow ? (
          <div key={r} data-card-row data-win-kind="headed" style={{ marginBottom: gap }}>
            <SortBreak {...heading} />
            <div style={columns}>{cards}</div>
          </div>
        ) : (
          <div key={r} data-card-row style={{ ...columns, marginBottom: gap }}>
            {cards}
          </div>
        );
      })}
      {win.padBottom > 0 && <div style={{ height: win.padBottom }} />}
    </div>
  );
}
