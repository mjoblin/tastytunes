import { X } from "lucide-react";
import type { DisplayPlaylistRow } from "@shared/displayControl";
import { MediaTile } from "@/components/media/MediaTile";
import { PANEL_CARDS, PANEL_ROWS } from "./PageTabs";
import { PlaylistLine, playlistLine, usePlaylistTap } from "./pageRows";

/**
 * The app's playlists, as the menu bar panel draws them, as rows or as cards (display/pageRows the
 * tap and the row). As cards Stop loading is a line across the top.
 */
export function PlaylistRows({
  rows,
  cards,
}: {
  rows: DisplayPlaylistRow[];
  cards: boolean;
}): React.JSX.Element {
  const { loadingId, play, stop } = usePlaylistTap(rows);
  const loadingRow = rows.find((r) => r.loading != null) ?? null;
  if (cards)
    return (
      <div className={PANEL_CARDS}>
        {loadingRow && (
          <button
            type="button"
            data-page-playlist-stop
            onClick={stop}
            className="col-span-full flex h-11 items-center justify-center gap-2 rounded-lg text-[14px] text-dim ring-1 ring-edge motion-safe:active:scale-[0.98] [-webkit-tap-highlight-color:transparent]"
          >
            <X size={16} />
            Stop loading “{loadingRow.name}”
          </button>
        )}
        {rows.map((p) => (
          <div key={p.id} className="min-w-0">
            <MediaTile
              attrs={{ "data-page-playlist-row": p.id }}
              art={p.art}
              kind="album"
              title={p.name}
              sub={playlistLine(p, loadingId)}
              playing={false}
              tuning={loadingId === p.id}
              dimmed={loadingId != null && loadingId !== p.id}
              onPress={() => loadingId == null && play(p.id)}
            />
          </div>
        ))}
      </div>
    );
  return (
    <div className={PANEL_ROWS}>
      {rows.map((p) => (
        <PlaylistLine key={p.id} row={p} loadingId={loadingId} onPlay={play} onStop={stop} />
      ))}
    </div>
  );
}
