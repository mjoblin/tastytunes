import { useRef } from "react";
import { ScreenTitle } from "@/components/chrome/Chrome";
import { ContentsTabs } from "@/components/liner/ContentsTabs";
import { cx } from "@/lib/format";
import {
  SHEET_HEAD_COLUMN,
  SHEET_HEAD_DISC,
  SHEET_HEAD_GAP,
  SHEET_HEAD_TOP,
} from "@/lib/pageSheet";
import { useControl } from "./control";
import { setListTab } from "./controlSettings";
import { LIST_TABS, ListButtons, listTabs, useListShown } from "./PageList";
import type { ListTab } from "./pageSettings";
import { QueueTools, SaveQueueButton, useSaveQueue } from "./QueueTools";
import { SheetPanel } from "./SheetPanel";
import { useBarModes } from "./sheetBar";

/**
 * THE LIST AS ONE OF THE SCREENS OVER THE PAGE (0.20.0): the queue, presets, playlists, favorites and
 * sources in the panel, the head and the controls bar Liner Notes, the Library, Radio and Search have,
 * wherever the bar has its place (display/sheetBar useBarPlace: any tablet, a computer's window). It
 * was a panel over the display's own buttons from before those screens were, and stood over their bar
 * when it came to be opened from them, one list in two settings. Its tabs are its title, a contents
 * line as Liner Notes' is. Still the page's own layer and no step of the history (display/layers), so
 * closing it comes back to whatever it was opened over, the display or the screen being read as it
 * was. A phone, and a screen whose bar is off, have the panel (display/PageListPanel).
 */
export function PageListScreen(): React.JSX.Element {
  const control = useControl();
  // a break between the app and the streamer offers next to nothing for a moment (display/page), and
  // what was there stands till it is back
  const last = useRef(control);
  if (listTabs(control).length > 0) last.current = control;
  const lines = last.current;
  const list = useListShown(lines);
  const save = useSaveQueue();
  // shuffle and repeat are the bar's from the width it has them, and Save joins the head there;
  // narrower, the three stand over the queue's rows, as in the panel
  const inBar = useBarModes();
  const queue = list.showing === "queue" && lines.queue != null;
  const saves = queue && lines.albums === true;
  const modes = queue && lines.modes?.queue ? lines.modes : null;
  const label = LIST_TABS.find((t) => t.id === list.showing)?.label ?? "Queue";
  return (
    <div data-page-list-screen className="relative flex h-full min-h-0 flex-col">
      <header
        className={cx("flex items-center pb-3", SHEET_HEAD_GAP, SHEET_HEAD_COLUMN, SHEET_HEAD_TOP)}
      >
        {list.here.length > 1 ? (
          <>
            <h1 className="sr-only">{label}</h1>
            <ContentsTabs<ListTab>
              tabs={list.here.map((t) => ({
                value: t.id,
                label: t.label,
                attrs: { "data-page-list-tab": t.id },
              }))}
              value={list.showing}
              playing={false}
              onChange={setListTab}
            />
          </>
        ) : (
          <ScreenTitle>{label}</ScreenTitle>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {saves && inBar && <SaveQueueButton save={save} />}
          <ListButtons list={list} className={SHEET_HEAD_DISC} size={18} />
        </div>
      </header>
      <SheetPanel attrs={{ "data-page-list-panel": "" }}>
        {!inBar && (modes || saves) && (
          <QueueTools modes={modes} save={saves ? save : null} className="p-2 pb-0" />
        )}
        {list.body}
      </SheetPanel>
      {save.card}
    </div>
  );
}
