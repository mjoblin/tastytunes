import type { DisplayModes } from "@shared/displayControl";
import { CloseButton, PAGE_DISC } from "@/components/controls/CloseButton";
import { cx } from "@/lib/format";
import { PANEL_FLOATING } from "@/lib/pageSheet";
import { setListTab } from "./controlSettings";
import { LIST_TABS, ListButtons, useListShown, type ListLines } from "./PageList";
import { PageTabs } from "./PageTabs";
import type { ListTab } from "./pageSettings";
import { QueueTools, useSaveQueue } from "./QueueTools";

/**
 * THE LIST, VIEWED (steps two and three, and the playlists after): the queue's window the display
 * server sent, the presets and the app's playlists, as tabs where there is more than one (Presets
 * and Playlists alone where there is no queue), opening on the queue from its buttons, or with none on
 * the one it was left on, the playing one marked and in view when it opens,
 * each row the app's own (components/media/MediaRow, the menu bar panel's rows: one home) at its
 * full, finger-sized height. A tap plays that row. The queue alone is edited here (0.20.0): one of its
 * rows swiped left shows its Remove (display/SwipeRow), and Save as playlist keeps the whole of it.
 * Above the buttons, so play and pause stay in reach; a touch outside closes it. A phone's form of it,
 * and the sleeping screen's; a tablet's is a screen like the others (display/PageListScreen).
 */
export function ListPanel({
  lines,
  modes,
  saves = false,
  over = "display",
  bottom,
  open,
  faded,
  onClose,
}: {
  lines: ListLines;
  /** Shuffle and repeat, drawn over the queue's rows while they are the queue's. */
  modes: DisplayModes | null;
  /** Whether the queue may be kept as a playlist from here. */
  saves?: boolean;
  /** Over the display, or over a screen on it (PageSheetQueue), whose place is under the status bar
   *  already: the panel's top is one height either way. */
  over?: "display" | "sheet";
  /** The top of the buttons: the panel keeps above them. */
  bottom: string;
  /** Whether it is open: a closing panel is still drawn while it fades (hooks/useFadePresence). */
  open: boolean;
  /** Its fade's classes. */
  faded: string;
  onClose(): void;
}): React.JSX.Element {
  const list = useListShown(lines);
  const { here, showing } = list;
  const save = useSaveQueue();
  const many = here.length > 3;
  // on a phone three are too many as well: their words and the list's buttons don't share a line
  const phoneLines = here.length > 2;
  return (
    <>
      {/* a touch outside closes it; gone the moment it closes, so a touch during the fade-out
          reaches the page */}
      {open && <div className="absolute inset-0 z-[45]" onClick={onClose} />}
      <div
        // marked open only while it is: a closing panel, still drawn as it fades, is not the list
        data-page-queue={open || undefined}
        data-page-list={showing}
        className={cx(
          "@container absolute left-1/2 z-50 flex w-[min(max(36rem,60vw),60rem,calc(100%_-_2rem))] -translate-x-1/2 flex-col select-none",
          over === "display"
            ? "top-[calc(env(safe-area-inset-top,0px)+1.5rem+var(--page-corner))]"
            : "top-[calc(1.5rem+var(--page-corner))]",
          PANEL_FLOATING,
          faded,
        )}
        style={{ bottom }}
      >
        {/* 8px from the panel's edge all round */}
        {/* with four tabs or five a phone gives them the line with the close button, the queue's
            modes and the other buttons sharing the one under it; how the tabs are drawn where they
            don't all fit is styles.css's (data-page-list-head="many") */}
        <div
          data-page-list-head={many ? "many" : phoneLines ? "three" : ""}
          className="flex shrink-0 flex-wrap items-center gap-2 p-2 pb-0"
        >
          {here.length > 1 ? (
            <div
              className={cx(
                "min-w-0 flex-1 overflow-x-auto",
                phoneLines && "max-[520px]:basis-[calc(100%-3.25rem)]",
              )}
            >
              <PageTabs<ListTab>
                tabs={here.map((t) => ({ ...t, attrs: { "data-page-list-tab": t.id } }))}
                value={showing}
                onChange={setListTab}
              />
            </div>
          ) : (
            <span className="flex-1 pl-3 text-[15px] font-medium text-ink">
              {LIST_TABS.find((t) => t.id === showing)?.label}
            </span>
          )}
          {/* the header's buttons the close's ringed disc, so the three read as one set, evenly
              apart (a plain glyph beside a disc read as nearer the disc) */}
          {(list.locate || list.view) && (
            <div
              className={cx(
                "flex items-center gap-2",
                phoneLines && "max-[520px]:order-3 max-[520px]:ml-auto",
              )}
            >
              <ListButtons
                list={list}
                className={cx(PAGE_DISC, "disabled:opacity-40 disabled:active:scale-100")}
                size={20}
              />
            </div>
          )}
          <CloseButton label="Close the list" onClick={onClose} />
          {showing === "queue" && (modes?.queue || saves) && (
            <QueueTools
              modes={modes?.queue ? modes : null}
              save={saves ? save : null}
              className="order-2 basis-full pl-1"
            />
          )}
        </div>
        {list.body}
      </div>
      {save.card}
    </>
  );
}
