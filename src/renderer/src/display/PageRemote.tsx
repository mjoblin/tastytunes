import type { DisplayControl } from "@shared/displayControl";
import { screenIcon } from "@/lib/screens";
import { type ListTab } from "./pageSettings";
import { LIST_TABS, TILE_ICON } from "./PageList";

/**
 * THE PHONE REMOTE'S TILES (0.18.0, display/PageTransport's seams): the tiles over the buttons in
 * the remote layout, each opening the list on its tab, or the Library or Radio over the page.
 */

const LibraryTileIcon = screenIcon("library");
const RadioTileIcon = screenIcon("radio");

/**
 * THE PHONE REMOTE'S TILES (0.18.0): a phone in the hand is a remote more than a display, so with
 * the remote layout on (upright, an allowed screen) the buttons stay up and over them a grid of
 * large tiles opens what there is to play from, a tap away: the queue, the presets, the playlists
 * and the favorites in the list, each on its own tab, and the Library and Radio over the page.
 * Only what this screen has is drawn.
 */
export function RemoteTiles({
  control,
  onList,
  onSheet,
}: {
  control: DisplayControl;
  onList(tab: ListTab): void;
  onSheet(screen: "library" | "radio"): void;
}): React.JSX.Element {
  const tiles: Array<{ key: string; label: string; icon: React.ReactNode; press(): void }> = [
    ...LIST_TABS.filter(
      (t) =>
        ({
          queue: control.queue,
          presets: control.presets,
          playlists: control.playlists,
          favorites: control.favorites ?? null,
        })[t.id] != null,
    ).map((t) => ({
      key: t.id,
      label: t.label,
      icon: TILE_ICON[t.id],
      press: () => onList(t.id),
    })),
    {
      key: "library",
      label: "Library",
      icon: <LibraryTileIcon size={22} />,
      press: () => onSheet("library"),
    },
    ...(control.radio
      ? [
          {
            key: "radio",
            label: "Radio",
            icon: <RadioTileIcon size={22} />,
            press: () => onSheet("radio"),
          },
        ]
      : []),
  ];
  return (
    <div data-page-remote-tiles className="mb-3 grid w-full max-w-[32rem] grid-cols-3 gap-2">
      {tiles.map((t) => (
        <button
          key={t.key}
          type="button"
          data-page-remote-tile={t.key}
          onClick={t.press}
          className="flex h-16 flex-col items-center justify-center gap-1.5 rounded-2xl bg-panel/70 text-[13px] text-dim ring-1 ring-edge backdrop-blur [-webkit-tap-highlight-color:transparent] motion-safe:active:scale-[0.97] [&>svg]:text-ink"
        >
          {t.icon}
          {t.label}
        </button>
      ))}
    </div>
  );
}
