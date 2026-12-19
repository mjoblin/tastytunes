import { useControl } from "./control";
import type { PageLayers } from "./layers";
import { useLocked } from "./controlSettings";
import { listButton } from "./PageList";
import { useFaderScreen } from "./VolumeFader";

/**
 * THE LIST'S BUTTON IN THE CORNER (0.18.0-rc.5): on a screen the volume fader can stand on
 * (VolumeFader useFaderScreen), at the side or kept to the bottom, the queue, presets and
 * playlists' button stands at the top left beside Liner Notes (PageLinerButtons), with the other
 * screens over the page. The same button as the row's (PageList listButton): what it opens on, open or
 * closed, on this screen's layers. Nothing where the row keeps it, or where the row draws nothing
 * (locked, the controls off, declined, or waiting to be allowed).
 */
export function useCornerList(
  layers: PageLayers,
  remote: boolean,
): { label: string; icon: React.ReactNode; open: boolean; onPress(): void } | null {
  const control = useControl();
  const [lockedHere] = useLocked();
  const faderScreen = useFaderScreen(remote);
  const open = layers.layer === "list";
  const list =
    control.queue != null ||
    control.presets != null ||
    control.playlists != null ||
    control.favorites != null;
  const usable =
    !lockedHere &&
    control.state !== "off" &&
    control.state !== "declined" &&
    control.state !== "asking";
  if (!faderScreen || !list || !usable) return null;
  const { label, icon } = listButton(control, open, 22);
  return { label, icon, open, onPress: () => layers.setLayer("list", !open) };
}
