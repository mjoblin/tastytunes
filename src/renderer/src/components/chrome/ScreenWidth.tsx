import { useLayoutEffect, useRef } from "react";
import { SCREEN_WIDTHS, type ScreenWidth, type ScreenWidthKey } from "@shared/model";
import { useStore } from "@/store";
import { cx } from "@/lib/format";
import { useDragExtent } from "@/hooks/useDragExtent";
import { PanelResizeHandle } from "@/components/controls/PanelResizeHandle";

/**
 * A SCREEN'S OWN WIDTH, DRAGGED (0.20.0): a screen of rows or words starts as wide as reads well,
 * or as the window (SCREEN_WIDTHS), and is dragged wider or narrower by its column's right edge,
 * each screen remembering its own. Dragged all the way it stays with the window's edge as the
 * window is resized. Rows are what a width is for: they stretch, a title ever further from its
 * time, where cards make more columns and always fill the window. The drawers' grip and hook, on the
 * side it grows from; the window's screens alone, a second screen's having their own column
 * (lib/pageSheet).
 *
 * The width is a custom property on the screen (useWidthRoot), which its column and anything as wide
 * as it read; a drag writes the property alone, so no list or tab is drawn again as it moves.
 */
const WIDTH = "--screen-width";

/** Narrower than this a row's words have no room beside its controls. */
const MIN_WIDTH = 480;
/** Some want more. Liner Notes: narrower, the words beside a tab's picture run to a few to a line.
 *  Settings: a row's choices drop under its words.
 *  Stats: a tile's figure breaks over two lines. */
const MIN_OF: Partial<Record<ScreenWidthKey, number>> = {
  linerNotes: 740,
  settings: 620,
  historyStats: 600,
};

const NAME: Record<ScreenWidthKey, string> = {
  linerNotes: "Liner Notes",
  radio: "Radio",
  favorites: "Favorites",
  history: "History",
  historyStats: "Stats",
  search: "Search",
  settings: "Settings",
  device: "Device",
  queue: "Queue",
  playlists: "Playlists",
  presets: "Presets",
};

/** The window's width is Infinity here (the drag's `fills`), and all of its parent's on the page. */
const sizeOf = (width: ScreenWidth): number => (width === "window" ? Infinity : width);
const cssOf = (size: number): string => (size === Infinity ? "100%" : `${size}px`);

const useSavedWidth = (of: ScreenWidthKey): number =>
  useStore((s) => sizeOf(s.settings.screenWidths?.[of] ?? SCREEN_WIDTHS[of]));

/** What the element holding a screen's columns wears: whose width it is, and the width kept. */
export function useWidthRoot(of: ScreenWidthKey): {
  "data-width-of": ScreenWidthKey;
  style: React.CSSProperties;
} {
  const width = useSavedWidth(of);
  return { "data-width-of": of, style: { [WIDTH]: cssOf(width) } as React.CSSProperties };
}

/** The room a column stands in: its parent's, within that one's own padding. */
function roomOf(grip: Element): number {
  const room = grip.closest("[data-width-column]")?.parentElement;
  if (!room) return window.innerWidth;
  const { paddingLeft, paddingRight } = getComputedStyle(room);
  return Math.floor(room.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight));
}

/** The grip on a column's right edge: the last thing in a [data-width-column], under a screen's
 *  useWidthRoot. A frame has it inside its border; bare rows have it just past their ends. */
export function WidthEdge({
  of,
  framed = false,
}: {
  of: ScreenWidthKey;
  framed?: boolean;
}): React.JSX.Element {
  const saved = useSavedWidth(of);
  const at = useRef<HTMLDivElement>(null);
  const { size, dragging, snapped, handleProps } = useDragExtent({
    saved,
    save: (size) => {
      const { settings, saveSettings } = useStore.getState();
      const width: ScreenWidth = size === Infinity ? "window" : size;
      return saveSettings({ screenWidths: { ...settings.screenWidths, [of]: width } });
    },
    detent: sizeOf(SCREEN_WIDTHS[of]),
    min: MIN_OF[of] ?? MIN_WIDTH,
    max: roomOf,
    axis: "x",
    grow: 1,
    fills: true,
    undoLabel: `Resize ${NAME[of]}`,
  });
  useLayoutEffect(() => {
    at.current?.closest<HTMLElement>("[data-width-of]")?.style.setProperty(WIDTH, cssOf(size));
  }, [size]);
  return (
    <div ref={at} className="contents">
      <PanelResizeHandle
        dragging={dragging}
        snapped={snapped}
        handleProps={handleProps}
        side={framed ? "right" : "past"}
        label={`Resize ${NAME[of]}`}
      />
    </div>
  );
}

/**
 * A ROW OF CONTROLS OVER A COLUMN, AS WIDE AS IT. A screen's title row belongs to the window, its
 * controls at the window's edge on every screen; a row under it belongs to the list, so what ends
 * it (a sort, Save image) stands at the list's end and follows its edge as it is dragged. The room
 * at the right is the list's scroll bar's (10px, styles.css), which the row hasn't one of: it goes
 * straight inside the padding the list's scroller has, and that scroller keeps its bar's room
 * (scrollbar-gutter).
 */
export function WidthRow({
  className,
  children,
  ...rest
}: React.ComponentProps<"div">): React.JSX.Element {
  return (
    <div className="pr-2.5">
      <div {...rest} className={cx("max-w-(--screen-width)", className)}>
        {children}
      </div>
    </div>
  );
}

/** A screen's column of bare rows or cards, with its edge. */
export function WidthColumn({
  of,
  className,
  children,
}: {
  of: ScreenWidthKey;
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="relative max-w-(--screen-width)" data-width-column>
      <div className={cx(className)}>{children}</div>
      <WidthEdge of={of} />
    </div>
  );
}
