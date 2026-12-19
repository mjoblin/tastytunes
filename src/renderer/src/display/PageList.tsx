import { useEffect, useRef, useState } from "react";
import { REPEAT_TIP, RepeatGlyph } from "@/components/playback/Transport";
import { LayoutGrid, List, Shuffle, X } from "lucide-react";
import type {
  DisplayFavoriteRow,
  DisplayModes,
  DisplayPlaylistRow,
  DisplayPresetRow,
  DisplayQueueRow,
} from "@shared/displayControl";
import { cx, fmtDuration } from "@/lib/format";
import { screenIcon } from "@/lib/screens";
import { CloseButton } from "@/components/controls/CloseButton";
import { Chip } from "@/components/chrome/Chrome";
import { MediaRow } from "@/components/media/MediaRow";
import { FACT_SEP } from "@/lib/mediaFacts";
import { scrollToTop } from "@/lib/scroll";
import { MediaTile } from "@/components/media/MediaTile";
import { playFavorite, playPlaylist, steer } from "./control";
import { TUNING_WINDOW_MS } from "@/hooks/useStationTuning";
import { useTapWait } from "./useTapWait";
import { markStillStands, presetAnswered } from "./presetWait";
import { PANEL_BODY, PANEL_EDGE_PX, PageTabs } from "./PageTabs";
import { PANEL_FLOATING } from "@/lib/pageSheet";
import { keepListView, listView, type ListTab, type ListView } from "./pageSettings";
import { useSaidPress } from "./pagePress";

/**
 * THE LIST (0.18.0, display/PageTransport's seams): the queue view and its neighbors as tabs in one
 * panel above the buttons, its modes, and its four kinds of row (the queue, the playlists, the
 * presets, the favorites), each tap through the press hook (display/pagePress) and the tap's wait
 * (display/useTapWait).
 */

/** The tab a remote's tile asked the list to open on, taken as the list opens. */
let askedTab: ListTab | null = null;
export const askListTab = (tab: ListTab): void => {
  askedTab = tab;
};
const takeAskedTab = (): ListTab | null => {
  const t = askedTab;
  askedTab = null;
  return t;
};

/** The Queue, Presets and Playlists icons, the app's own (its screen registry's). */
export const QueueIcon = screenIcon("queue");
export const PresetsIcon = screenIcon("presets");
export const PlaylistsIcon = screenIcon("playlists");

/** The list's button, wherever it stands (beside the transport, or in the corner beside Liner
 *  Notes where the volume stands at the side): named for what it opens on, the queue first, else
 *  the presets, else the playlists, and its sign the same; "Close the list" while it is open. */
export function listButton(
  control: { queue: unknown; presets: unknown },
  open: boolean,
  size: number,
): { label: string; icon: React.ReactNode } {
  const label = open
    ? "Close the list"
    : control.queue
      ? "Queue"
      : control.presets
        ? "Presets"
        : "Playlists";
  const icon = control.queue ? (
    <QueueIcon size={size} />
  ) : control.presets ? (
    <PresetsIcon size={size} />
  ) : (
    <PlaylistsIcon size={size} />
  );
  return { label, icon };
}
const FavoritesIcon = screenIcon("favorites");

/** The list's tabs in their order, with what each is called and drawn as. */
export const LIST_TABS: ReadonlyArray<{ id: ListTab; label: string; icon: React.ReactNode }> = [
  { id: "queue", label: "Queue", icon: <QueueIcon size={16} /> },
  { id: "presets", label: "Presets", icon: <PresetsIcon size={16} /> },
  { id: "playlists", label: "Playlists", icon: <PlaylistsIcon size={16} /> },
  { id: "favorites", label: "Favorites", icon: <FavoritesIcon size={16} /> },
];
/** The same, at a tile's size. */
export const TILE_ICON: Record<ListTab, React.ReactNode> = {
  queue: <QueueIcon size={22} />,
  presets: <PresetsIcon size={22} />,
  playlists: <PlaylistsIcon size={22} />,
  favorites: <FavoritesIcon size={22} />,
};

/**
 * THE LIST, VIEWED (steps two and three, and the playlists after): the queue's window the display
 * server sent, the presets and the app's playlists, as tabs where there is more than one (Presets
 * and Playlists alone where there is no queue), the playing one marked and in view when it opens,
 * each row the app's own (components/media/MediaRow, the menu bar panel's rows: one home) at its
 * full, finger-sized height. A tap plays that row; nothing edits. Above the buttons, so play and
 * pause stay in reach; a touch outside closes it.
 */
export function ListPanel({
  queue,
  presets,
  playlists,
  favorites,
  modes,
  bottom,
  open,
  faded,
  onClose,
}: {
  queue: DisplayQueueRow[] | null;
  presets: DisplayPresetRow[] | null;
  playlists: DisplayPlaylistRow[] | null;
  favorites: DisplayFavoriteRow[] | null;
  /** The queue's shuffle and repeat, drawn over the queue's rows. */
  modes: DisplayModes | null;
  /** The top of the buttons: the panel keeps above them. */
  bottom: string;
  /** Whether it is open: a closing panel is still drawn while it fades (hooks/useFadePresence). */
  open: boolean;
  /** Its fade's classes. */
  faded: string;
  onClose(): void;
}): React.JSX.Element {
  const here = LIST_TABS.filter((t) => ({ queue, presets, playlists, favorites })[t.id] != null);
  const [tab, setTab] = useState<ListTab>(() => takeAskedTab() ?? here[0]?.id ?? "queue");
  // the chosen tab while it has something to show, else the first that does
  const showing: ListTab = here.some((t) => t.id === tab) ? tab : (here[0]?.id ?? "queue");
  // rows or cards, each tab its own, kept in this browser (the menu bar panel's choice)
  const [views, setViews] = useState<Record<ListTab, ListView>>(() => ({
    queue: listView("queue"),
    presets: listView("presets"),
    playlists: listView("playlists"),
    favorites: listView("favorites"),
  }));
  const view = views[showing];
  const flip = (): void => {
    const next: ListView = view === "cards" ? "rows" : "cards";
    keepListView(showing, next);
    setViews((v) => ({ ...v, [showing]: next }));
  };
  const square =
    "grid h-11 w-11 shrink-0 place-items-center rounded-lg text-dim motion-safe:active:scale-90 [-webkit-tap-highlight-color:transparent]";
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
          "absolute top-[calc(env(safe-area-inset-top,0px)+1.5rem+var(--page-corner))] left-1/2 z-50 flex w-[min(max(36rem,60vw),60rem,calc(100%_-_2rem))] -translate-x-1/2 flex-col select-none",
          PANEL_FLOATING,
          faded,
        )}
        style={{ bottom }}
      >
        {/* 8px from the panel's edge all round */}
        <div className="flex shrink-0 items-center gap-2 p-2 pb-0">
          {here.length > 1 ? (
            <div className="min-w-0 flex-1 overflow-x-auto">
              <PageTabs<ListTab>
                tabs={here.map((t) => ({ ...t, attrs: { "data-page-list-tab": t.id } }))}
                value={showing}
                onChange={setTab}
              />
            </div>
          ) : (
            <span className="flex-1 pl-3 text-[15px] font-medium text-ink">
              {LIST_TABS.find((t) => t.id === showing)?.label}
            </span>
          )}
          <button
            type="button"
            data-page-list-view={view}
            aria-label={view === "cards" ? "View as rows" : "View as cards"}
            onClick={flip}
            className={square}
          >
            {view === "cards" ? <List size={20} /> : <LayoutGrid size={20} />}
          </button>
          <CloseButton label="Close the list" onClick={onClose} />
        </div>
        {showing === "queue" && modes && <QueueModes modes={modes} />}
        {showing === "queue" && queue ? (
          <QueueRows key={`queue-${view}`} rows={queue} cards={view === "cards"} />
        ) : showing === "playlists" && playlists ? (
          <PlaylistRows key={`playlists-${view}`} rows={playlists} cards={view === "cards"} />
        ) : showing === "favorites" && favorites ? (
          <FavoriteRows key={`favorites-${view}`} rows={favorites} cards={view === "cards"} />
        ) : (
          <PresetRows key={`presets-${view}`} rows={presets ?? []} cards={view === "cards"} />
        )}
      </div>
    </>
  );
}

/**
 * THE QUEUE'S SHUFFLE AND REPEAT (0.18.0): two toggles over the queue's rows, as the
 * streamer and the window's bar have them, each named by what it is now (Shuffle; Repeat, Repeat
 * all, Repeat one) and in the accent while on. A tap steps it the window's way from what the
 * streamer has (main/app/display), the line bringing the new state back.
 */
function QueueModes({ modes }: { modes: DisplayModes }): React.JSX.Element {
  const toggle = (on: boolean): string =>
    cx(
      "inline-flex h-11 items-center gap-2 rounded-full px-4 text-[14px] ring-1 motion-safe:active:scale-[0.97] [-webkit-tap-highlight-color:transparent]",
      on ? "bg-accentdim text-accent ring-accent/50" : "bg-panel/70 text-dim ring-edge",
    );
  return (
    <div data-page-queue-modes className="flex shrink-0 items-center gap-2 px-3 pt-2">
      {modes.canShuffle && (
        <button
          type="button"
          data-page-mode="shuffle"
          aria-pressed={modes.shuffle}
          onClick={() => void steer("shuffle")}
          className={toggle(modes.shuffle)}
        >
          <Shuffle size={17} />
          Shuffle
        </button>
      )}
      {modes.canRepeat && (
        <button
          type="button"
          data-page-mode="repeat"
          aria-pressed={modes.repeat !== "off"}
          onClick={() => void steer("repeat")}
          className={toggle(modes.repeat !== "off")}
        >
          <RepeatGlyph size={17} mode={modes.repeat} />
          {REPEAT_TIP[modes.repeat]}
        </button>
      )}
    </div>
  );
}

/** The list's body: the page's panels' one body (PageTabs' PANEL_BODY), the playing row's ring
 *  clear of its edges' ramps at rest and at full scroll. */
const LIST_EDGE_PX = PANEL_EDGE_PX;
const listBody = PANEL_BODY;
const rowsBody = cx(listBody, "space-y-1.5");
// the panel 60% of a wide screen (never under 36rem, at most 60rem): five cards across on an 11-inch
// tablet in landscape, six on a 13-inch, four in portrait, two on a phone, so more than one row
// shows on a short screen
const cardsBody = cx(listBody, "grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-2.5");

/**
 * The list opens on the playing one, at its top (8px of ring room), container-scoped, never the
 * page; and again while the list settles to its size in its first moments (the panel's height
 * follows the buttons', measured as it opens), so the landing holds.
 */
function useLandOn(ref: React.RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const land = (): void => scrollToTop(el, LIST_EDGE_PX);
    land();
    const box = el.closest(".overflow-y-auto");
    const seen = box ? new ResizeObserver(land) : null;
    if (box) seen?.observe(box);
    const settled = setTimeout(() => seen?.disconnect(), 800);
    return () => {
      clearTimeout(settled);
      seen?.disconnect();
    };
  }, [ref]);
}

/** The queue's rows: the playing track marked and in view as they open. */
function QueueRows({
  rows,
  cards,
}: {
  rows: DisplayQueueRow[];
  cards: boolean;
}): React.JSX.Element {
  const playingRow = useRef<HTMLDivElement | null>(null);
  // the playing track at the top as it opens (or where the queue is parked), what comes next below
  useLandOn(playingRow);
  const press = useSaidPress();
  if (cards)
    return (
      <div className={cardsBody}>
        {rows.map((r) => (
          <div key={r.id} ref={r.playing || r.parked ? playingRow : undefined} className="min-w-0">
            <MediaTile
              attrs={{ "data-page-queue-row": String(r.id) }}
              art={r.art}
              kind="track"
              title={r.title}
              sub={r.artist}
              playing={r.playing}
              onPress={() => void press(() => steer("playQueue", r.id))}
            />
          </div>
        ))}
      </div>
    );
  return (
    <div className={rowsBody}>
      {rows.map((r) => (
        <div key={r.id} ref={r.playing || r.parked ? playingRow : undefined}>
          <MediaRow
            touch
            attrs={{ "data-page-queue-row": String(r.id) }}
            title={r.title}
            subtitle={[r.artist, r.album].filter(Boolean).join(FACT_SEP) || undefined}
            kind="track"
            artUrl={r.art}
            playing={r.playing}
            parked={r.parked}
            duration={r.duration}
            onClick={() => void press(() => steer("playQueue", r.id))}
          />
        </div>
      ))}
    </div>
  );
}

/**
 * The app's playlists, as the menu bar panel draws them: the track count (how far, while one is on
 * its way into the queue) and the running time, the first picture. A tap plays it, the window's
 * Play: it replaces the queue a track at a time, the row saying how far, the others dimmed until
 * it is done (two at once would fight for the queue; main refuses a second). Stop loading on the
 * loading row, as the menu bar panel has it (a line across the top as cards): a wrong tap on a
 * long playlist has its remedy here, what is already queued staying.
 */
function PlaylistRows({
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
      <div className={cardsBody}>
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
    <div className={rowsBody}>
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

/** The presets' rows, as the menu bar panel draws them (their slot numbers, the playing one lit):
 *  a tap recalls at once, the row tuning until it lights, or says it came to nothing. */
function PresetRows({
  rows,
  cards,
}: {
  rows: DisplayPresetRow[];
  cards: boolean;
}): React.JSX.Element {
  const playingRow = useRef<HTMLDivElement | null>(null);
  useLandOn(playingRow);
  // tuning until it lights or the app finds it loaded nothing (display/useTapWait), a mark that
  // stood at the tap not counted until the row is seen without it (display/presetWait); as the
  // favorites' rows, the spinner ends on an answer that isn't "done" (it spun its whole wait for
  // a tap refused or never heard), and a busy answer is asked once more
  const [markStood, setMarkStood] = useState<number | null>(null);
  const rowOf = (id: number): DisplayPresetRow | undefined => rows.find((p) => p.id === id);
  const { tapped: tuning, tap } = useTapWait<number>(
    (id) => presetAnswered(rowOf(id), markStood === id),
    TUNING_WINDOW_MS,
  );
  useEffect(() => {
    if (markStood == null) return;
    if (
      !markStillStands(
        true,
        rows.find((p) => p.id === markStood),
      )
    )
      setMarkStood(null);
  }, [markStood, rows]);
  const press = useSaidPress();
  const play = (id: number): void => {
    setMarkStood(rowOf(id)?.dead ? id : null);
    void tap(id, () => press(() => steer("playPreset", id)));
  };
  if (cards)
    return (
      <div className={cardsBody}>
        {rows.map((p) => (
          <div key={p.id} ref={p.lit ? playingRow : undefined} className="min-w-0">
            <MediaTile
              attrs={{ "data-page-preset-row": String(p.id) }}
              art={p.art}
              kind="preset"
              title={p.name}
              sub={p.dead && tuning !== p.id ? "Nothing played" : null}
              playing={p.lit}
              tuning={tuning === p.id && !p.lit}
              onPress={() => play(p.id)}
            />
          </div>
        ))}
      </div>
    );
  return (
    <div className={rowsBody}>
      {rows.map((p) => {
        const isTuning = tuning === p.id;
        return (
          <div key={p.id} ref={p.lit ? playingRow : undefined}>
            <MediaRow
              touch
              attrs={{ "data-page-preset-row": String(p.id) }}
              slot={p.id}
              title={p.name}
              subtitle={p.dead && !isTuning ? "Nothing played" : undefined}
              kind="preset"
              artUrl={p.art}
              playing={p.lit}
              tuning={isTuning && !p.lit}
              onClick={() => play(p.id)}
            />
          </div>
        );
      })}
    </div>
  );
}

/**
 * The app's favorites (0.18.0), as its Favorites screen lists them, the newest hearted first: a
 * station by its icon, an album by its cover and artist, a track by its cover, artist and album.
 * A tap plays it as the window does (main/app/display playFavoriteHere), the row tuning until what
 * plays turns to it, the playing one marked and in view as they open. No heart is taken away here.
 */
/** The favorites' kinds in the window's order, and the one this screen last showed (for the page's
 *  life). */
const FAVORITE_KINDS = [
  { kind: "station", label: "Stations" },
  { kind: "album", label: "Albums" },
  { kind: "track", label: "Tracks" },
] as const;
type FavoriteKind = (typeof FAVORITE_KINDS)[number]["kind"];
let favoriteKindShown: FavoriteKind | "all" = "all";

function FavoriteRows({
  rows,
  cards,
}: {
  rows: DisplayFavoriteRow[];
  cards: boolean;
}): React.JSX.Element {
  const playingRow = useRef<HTMLDivElement | null>(null);
  useLandOn(playingRow);
  // tuning until it plays (display/useTapWait)
  const { tapped: tuning, tap } = useTapWait<string>(
    (key) => rows.find((f) => f.key === key)?.playing === true,
    TUNING_WINDOW_MS,
  );
  const press = useSaidPress();
  const play = (key: string): void => {
    void tap(key, () => press(() => playFavorite(key)));
  };
  // ONE KIND OR ALL (the window's Favorites' own choice): chips for the kinds there are, where
  // there is more than one; All shows each kind under its heading, in the window's order
  const present = FAVORITE_KINDS.filter((k) => rows.some((r) => r.kind === k.kind));
  const [kind, setKindState] = useState(favoriteKindShown);
  const setKind = (k: FavoriteKind | "all"): void => {
    favoriteKindShown = k;
    setKindState(k);
  };
  const showing = kind !== "all" && present.some((k) => k.kind === kind) ? kind : "all";
  const groups = present
    .filter((k) => showing === "all" || k.kind === showing)
    .map((k) => ({ ...k, rows: rows.filter((r) => r.kind === k.kind) }));
  const headed = groups.length > 1;
  const row = (f: DisplayFavoriteRow): React.JSX.Element =>
    cards ? (
      <div key={f.key} ref={f.playing ? playingRow : undefined} className="min-w-0">
        <MediaTile
          attrs={{ "data-page-favorite-row": f.kind }}
          art={f.art}
          kind={f.kind}
          title={f.title}
          sub={f.detail}
          playing={f.playing}
          tuning={tuning === f.key && !f.playing}
          onPress={() => play(f.key)}
        />
      </div>
    ) : (
      <div key={f.key} ref={f.playing ? playingRow : undefined}>
        <MediaRow
          touch
          attrs={{ "data-page-favorite-row": f.kind }}
          title={f.title}
          subtitle={f.detail ?? undefined}
          kind={f.kind}
          artUrl={f.art}
          playing={f.playing}
          tuning={tuning === f.key && !f.playing}
          onClick={() => play(f.key)}
        />
      </div>
    );
  return (
    <>
      {present.length > 1 && (
        // the app's own chips, the chosen kind in the accent as the window's Favorites marks it;
        // room under them in the row that scrolls sideways, which cut their rings and lower edge
        <div
          data-page-favorite-kinds
          className="flex shrink-0 gap-2 overflow-x-auto px-3 pt-2 pb-1.5"
        >
          {[{ kind: "all" as const, label: "All" }, ...present].map((k) => (
            <Chip
              key={k.kind}
              type="button"
              size="touch"
              state={showing === k.kind ? "active" : "idle"}
              data-page-favorite-kind={k.kind}
              aria-pressed={showing === k.kind}
              onClick={() => setKind(k.kind)}
              className="shrink-0 [-webkit-tap-highlight-color:transparent] motion-safe:active:scale-[0.97]"
            >
              {k.label}
            </Chip>
          ))}
        </div>
      )}
      <div className={listBody}>
        {groups.map((g, gi) => (
          <section key={g.kind} data-page-favorite-group={g.kind} className={cx(gi > 0 && "mt-4")}>
            {headed && <div className="microlabel px-2 pb-2 text-dim">{g.label}</div>}
            <div
              className={
                cards
                  ? "grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-2.5"
                  : "space-y-1.5"
              }
            >
              {g.rows.map(row)}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
