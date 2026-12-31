import { useFadePresence } from "@/hooks/useFadePresence";
import { cx } from "@/lib/format";
import { SHEET_CLOSE_TOP } from "@/lib/pageSheet";
import { PAGE_DISC } from "@/components/controls/CloseButton";
import { setListTab, useLocked } from "./controlSettings";
import { useControl } from "./control";
import type { PageLayers } from "./layers";
import { listTabs, QueueIcon } from "./PageList";
import { ListPanel } from "./PageListPanel";
import { Disc } from "./pagePress";

/**
 * THE QUEUE, ONE TAP FROM THE SCREENS OVER THE PAGE (0.20.0): from Liner Notes, the Library, Radio and
 * Search it was four (the close, a touch for the buttons, the list's own, its Queue tab). A button in
 * their controls bar beside the volume, or beside the close where there is no bar (a phone, the bar
 * switched off), opens the page's one list over the screen being read, on the queue, and closing it
 * comes back to that screen as it was: as a screen of its own over the bar (PageListScreen), or where
 * there is none as the panel it is on a phone (QueueOverSheet). The list is the page's own layer
 * (display/layers), so Back, a minute with nobody there and the streamer going to sleep close it as
 * they do on the display.
 */
export interface SheetQueue {
  /** The list is open over the screen. */
  open: boolean;
  /** There is a queue to open on: the button keeps its place, dimmed, while there is none. */
  has: boolean;
  onOpen(open: boolean): void;
}

/** What the button does on this screen, or null where the app doesn't let it steer; `close` closes
 *  the list. */
export function useSheetQueue(layers: PageLayers, close: () => void): SheetQueue | null {
  const control = useControl();
  const [locked] = useLocked();
  if (locked || control.state !== "allowed") return null;
  return {
    open: layers.layer === "list",
    has: control.queue != null,
    onOpen: (open) => {
      if (!open) return close();
      setListTab("queue");
      layers.setLayer("list", true);
    },
  };
}

const says = (queue: SheetQueue): string => (queue.open ? "Close the list" : "Queue");

/** The button in the controls bar (PageSheetBar), one of its discs. */
export function QueueDisc({ queue }: { queue: SheetQueue }): React.JSX.Element {
  return (
    <Disc
      label={says(queue)}
      size="bar"
      active={queue.open}
      disabled={!queue.has && !queue.open}
      onPress={() => queue.onOpen(!queue.open)}
      attrs={{ "data-page-sheet-queue-button": "" }}
    >
      <QueueIcon size={19} />
    </Disc>
  );
}

/** And beside the screen's close, where it has no bar, the close's own disc. The head's controls end
 *  clear of both (styles.css, data-page-sheet-queue-corner). */
export function QueueCorner({ queue }: { queue: SheetQueue }): React.JSX.Element {
  return (
    <button
      type="button"
      data-page-sheet-queue-button
      data-page-sheet-queue-corner
      aria-label={says(queue)}
      aria-expanded={queue.open}
      disabled={!queue.has && !queue.open}
      onClick={() => queue.onOpen(!queue.open)}
      className={cx(
        PAGE_DISC,
        "absolute right-[4.25rem] z-10 disabled:opacity-40 disabled:active:scale-100",
        SHEET_CLOSE_TOP,
      )}
    >
      <QueueIcon size={20} />
    </button>
  );
}

/** The list as a panel over the screen, the screen dimmed under it. A touch beside it, on
 *  the screen's own close too, closes the list and nothing else (SHEET_KEEPS), and a sideways stroke
 *  on it is its rows' (data-own-slide), never a step back. */
export function QueueOverSheet({ queue }: { queue: SheetQueue }): React.JSX.Element {
  const control = useControl();
  const fade = useFadePresence(queue.open && listTabs(control).length > 0, { rise: true });
  return (
    <div data-page-sheet-queue data-own-slide>
      {/* black in either theme, as the display dims under its buttons, and up under a status bar;
          always here, so it comes and goes at its own pace */}
      <div
        aria-hidden
        className={cx(
          "pointer-events-none absolute inset-x-0 bottom-0 top-[calc(-1*env(safe-area-inset-top,0px))] z-[44] bg-black/60 transition-opacity duration-300",
          queue.open ? "opacity-100" : "opacity-0",
        )}
      />
      {fade.mounted && (
        <ListPanel
          over="sheet"
          lines={control}
          modes={control.modes ?? null}
          saves={control.queue != null && control.albums === true}
          bottom="0.75rem"
          open={queue.open}
          faded={fade.faded}
          onClose={() => queue.onOpen(false)}
        />
      )}
    </div>
  );
}
