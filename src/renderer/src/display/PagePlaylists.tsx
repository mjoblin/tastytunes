import { X } from "lucide-react";
import type { DisplayPlaylistRow } from "@shared/displayControl";
import { PAGE_DISC } from "@/components/controls/CloseButton";
import { MediaTile } from "@/components/media/MediaTile";
import { cx } from "@/lib/format";
import { deletePlaylist, wasDone } from "./control";
import { useDeleteAsk } from "./DeletePlaylistCard";
import { saidPress } from "./pagePress";
import { PlaylistLine, playlistLine, playlistRests, usePlaylistTap } from "./pageRows";
import { PANEL_CARDS, PANEL_ROWS } from "./PageTabs";
import { SwipeRow, useRowSwipes } from "./SwipeRow";

/**
 * The app's playlists, as the menu bar panel draws them, as rows or as cards (display/pageRows the
 * tap and the row). As cards Stop loading stands on the one that loads, as on its row: a line over
 * the cards moved them all down under the finger, and back up when it was done. A row swiped left
 * shows its Delete, as the queue's do their Remove (SwipeRow), and that asks first; the one loading
 * stays put, its Stop loading being on it.
 */
export function PlaylistRows({
  rows,
  cards,
}: {
  rows: DisplayPlaylistRow[];
  cards: boolean;
}): React.JSX.Element {
  const { loadingId, play, stop } = usePlaylistTap(rows);
  const swipes = useRowSwipes();
  const { asks, card } = useDeleteAsk();
  if (cards)
    return (
      <div className={PANEL_CARDS}>
        {rows.map((p) => (
          <div key={p.id} className="relative min-w-0">
            <MediaTile
              attrs={{ "data-page-playlist-row": p.id }}
              art={p.art}
              artKey={p.artKey}
              kind="album"
              title={p.name}
              sub={playlistLine(p, loadingId)}
              playing={false}
              tuning={loadingId === p.id}
              dimmed={playlistRests(p, loadingId)}
              onPress={() => loadingId == null && play(p.id)}
            />
            {p.loading && (
              <button
                type="button"
                data-page-playlist-stop
                aria-label="Stop loading"
                onClick={stop}
                className={cx(PAGE_DISC, "absolute top-1.5 right-1.5")}
              >
                <X size={20} />
              </button>
            )}
          </div>
        ))}
      </div>
    );
  return (
    <>
      <div className={PANEL_ROWS} {...swipes.list}>
        {rows.map((p) => (
          <SwipeRow
            key={p.id}
            id={p.id}
            swipes={swipes}
            label={`Delete ${p.name}`}
            asks={() => asks(p.name)}
            onRemove={async () => wasDone(await saidPress(() => deletePlaylist(p.id)))}
            stays={loadingId === p.id}
          >
            <PlaylistLine row={p} loadingId={loadingId} onPlay={play} onStop={stop} />
          </SwipeRow>
        ))}
      </div>
      {card}
    </>
  );
}
