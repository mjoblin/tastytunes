import { useControl } from "./control";
import type { PageLayers } from "./layers";
import { setListTab, useListTab, useLocked } from "./controlSettings";
import { listButton, listTabs } from "./PageList";

/**
 * THE LIST'S BUTTON IN THE CORNER (0.18.0-rc.5): on every screen, a tablet, a computer's window or
 * a phone, the queue, presets and playlists' button stands at the top left beside Liner Notes
 * (PageLinerButtons), with the other screens over the page, so it is in one place wherever it is
 * looked for: what it opens on (PageList listButton: the queue where there is one), open or closed,
 * on this screen's layers. Under the list as a tablet has it (PageListScreen) it is put away with the
 * rest, and that screen's own close and button close it.
 * Nothing in the phone remote, whose tiles open the list on each of its tabs (display/PageRemote),
 * nor where the transport draws nothing (locked, the controls off, declined, or waiting to be
 * allowed).
 */
export function useCornerList(
  layers: PageLayers,
  remote: boolean,
): { label: string; icon: React.ReactNode; open: boolean; onPress(): void } | null {
  const control = useControl();
  const [lockedHere] = useLocked();
  const kept = useListTab();
  const open = layers.layer === "list";
  const usable =
    !lockedHere &&
    control.state !== "off" &&
    control.state !== "declined" &&
    control.state !== "asking";
  if (remote || !listTabs(control).length || !usable) return null;
  const { label, icon } = listButton(control, kept, open, 22);
  return {
    label,
    icon,
    open,
    onPress: () => {
      if (!open && control.queue) setListTab("queue");
      layers.setLayer("list", !open);
    },
  };
}
