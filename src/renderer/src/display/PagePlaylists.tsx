import { X } from "lucide-react";
import type { DisplayPlaylistRow } from "@shared/displayControl";
import { fmtDuration } from "@/lib/format";
import { MediaRow } from "@/components/media/MediaRow";
import { MediaTile } from "@/components/media/MediaTile";
import { TUNING_WINDOW_MS } from "@/hooks/useStationTuning";
import { playPlaylist, steer } from "./control";
import { useTapWait } from "./useTapWait";
import { PANEL_CARDS, PANEL_ROWS } from "./PageTabs";
import { useSaidPress } from "./pagePress";

/**
 * The app's playlists, as the menu bar panel draws them: the track count (how far, while one is on
 * its way into the queue) and the running time, the first picture. A tap plays it, the window's
 * Play: it replaces the queue a track at a time, the row saying how far, the others dimmed until
 * it is done (two at once would fight for the queue; main refuses a second). Stop loading on the
 * loading row, as the menu bar panel has it (a line across the top as cards): a wrong tap on a
 * long playlist has its remedy here, what is already queued staying.
 */
export function PlaylistRows({
  rows,
  cards,
}: {
  rows: DisplayPlaylistRow[];
  cards: boolean;
}): React.JSX.Element {
  // the tap's own answer, sooner than the line's first word of loading (display/useTapWait): it
  // has landed once any playlist is loading
  const running = rows.find((r) => r.loading != null)?.id ?? null;
  const { tapped: asked, tap } = useTapWait<string>(() => running != null, TUNING_WINDOW_MS);
  const loadingId = running ?? asked;
  const press = useSaidPress();
  const play = (id: string): void => {
    void tap(id, () => press(() => playPlaylist(id)));
  };
  const loadingRow = rows.find((r) => r.loading != null) ?? null;
  const stop = (e?: React.MouseEvent): void => {
    e?.stopPropagation();
    void steer("stopPlaylist");
  };
  const line = (p: DisplayPlaylistRow): string =>
    p.loading
      ? `Loading ${p.loading.done} of ${p.loading.total}…`
      : loadingId === p.id
        ? "Loading…"
        : `${p.tracks} ${p.tracks === 1 ? "track" : "tracks"}`;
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
              sub={line(p)}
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
        <div key={p.id}>
          <MediaRow
            touch
            attrs={{ "data-page-playlist-row": p.id }}
            title={p.name}
            subtitle={line(p)}
            meta={p.secs != null ? fmtDuration(p.secs) : undefined}
            kind="album"
            artUrl={p.art}
            tuning={loadingId === p.id}
            dimmed={loadingId != null && loadingId !== p.id}
            actions={
              p.loading ? (
                <button
                  type="button"
                  data-page-playlist-stop
                  aria-label="Stop loading"
                  onClick={stop}
                  className="grid h-11 w-11 place-items-center rounded-lg text-dim motion-safe:active:scale-90 [-webkit-tap-highlight-color:transparent]"
                >
                  <X size={20} />
                </button>
              ) : undefined
            }
            onClick={loadingId == null ? () => play(p.id) : undefined}
          />
        </div>
      ))}
    </div>
  );
}
