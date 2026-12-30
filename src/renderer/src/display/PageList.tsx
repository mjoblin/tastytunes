import { useEffect, useRef, useState } from "react";
import { REPEAT_TIP, RepeatGlyph } from "@/components/playback/Transport";
import { Cable, Crosshair, LayoutGrid, List, Shuffle } from "lucide-react";
import type {
  DisplayControl,
  DisplayFavoriteRow,
  DisplayModes,
  DisplayPresetRow,
  DisplayQueueRow,
  DisplaySourceRow,
} from "@shared/displayControl";
import { NOT_IN_LIBRARY } from "@shared/model";
import { cx } from "@/lib/format";
import { screenIcon } from "@/lib/screens";
import { CloseButton, PAGE_DISC } from "@/components/controls/CloseButton";
import { Chip } from "@/components/chrome/Chrome";
import { MediaRow } from "@/components/media/MediaRow";
import { FACT_SEP } from "@/lib/mediaFacts";
import { scrollToTop } from "@/lib/scroll";
import { MediaTile } from "@/components/media/MediaTile";
import { SourceRow } from "@/components/device/SourceRow";
import { useTapWait } from "@/hooks/useTapWait";
import { steer, switchSource, wasDone } from "./control";
import { setListTab, useListTab } from "./controlSettings";
import { FavoriteLine, PresetLine, useFavoriteTap, usePresetTap } from "./pageRows";
import { PANEL_BODY, PANEL_CARDS, PANEL_EDGE_PX, PANEL_ROWS, PageTabs } from "./PageTabs";
import { PlaylistRows } from "./PagePlaylists";
import { PANEL_FLOATING } from "@/lib/pageSheet";
import {
  keepListView,
  listView,
  type ListTab,
  type ListView,
  type ViewedTab,
} from "./pageSettings";
import { saidPress } from "./pagePress";
import { useReducedMotion } from "@/hooks/useReducedMotion";

/**
 * THE LIST (0.18.0, display/PageTransport's seams): the queue view and its neighbors as tabs in one
 * panel above the buttons, its modes, and its five kinds of row (the queue, the playlists, the
 * presets, the favorites, the inputs; the middle three's taps and rows are display/pageRows).
 */

/** The Queue, Presets and Playlists icons, the app's own (its screen registry's). */
export const QueueIcon = screenIcon("queue");
export const PresetsIcon = screenIcon("presets");
export const PlaylistsIcon = screenIcon("playlists");

/** The list's button, in the corner beside Liner Notes: named for the tab it opens on (the one the
 *  list was left on, tabShown), "Close the list" while it is open. Its sign stays the queue's (else
 *  the presets', else the playlists') whichever tab that is, so the button is found where it was: as
 *  the favorites' heart it would read as a button that favorites what plays. */
export function listButton(
  control: ListLines,
  kept: ListTab | null,
  open: boolean,
  size: number,
): { label: string; icon: React.ReactNode } {
  const opensOn = tabShown(listTabs(control), kept);
  const label = open
    ? "Close the list"
    : (LIST_TABS.find((t) => t.id === opensOn)?.label ?? "Queue");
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
  { id: "sources", label: "Sources", icon: <Cable size={16} /> },
];

/** What the control line holds for the tabs. */
export type ListLines = Pick<
  DisplayControl,
  "queue" | "presets" | "playlists" | "favorites" | "sources"
>;
/** The tabs a screen has something for: the list is offered while there is one. */
export const listTabs = (lines: ListLines): typeof LIST_TABS =>
  LIST_TABS.filter((t) => lines[t.id] != null);
/** The tab shown: the one the list was left on while it has something to show, else the first that
 *  does. */
const tabShown = (here: typeof LIST_TABS, kept: ListTab | null): ListTab =>
  (here.find((t) => t.id === kept) ?? here[0])?.id ?? "queue";

/** The same, at a tile's size. */
export const TILE_ICON: Record<ListTab, React.ReactNode> = {
  queue: <QueueIcon size={22} />,
  presets: <PresetsIcon size={22} />,
  playlists: <PlaylistsIcon size={22} />,
  favorites: <FavoritesIcon size={22} />,
  sources: <Cable size={22} />,
};
/** THE TARGET, the window's Queue and Presets screens' (their crosshair): what each tab's button
 *  says, on the tabs that have a playing one to scroll to (a playlist is never marked as playing, and
 *  the inputs are few). */
const LOCATE: Record<ListTab, string | null> = {
  queue: "Scroll to the current track",
  presets: "Scroll to the playing preset",
  playlists: null,
  favorites: "Scroll to the playing favorite",
  sources: null,
};

/**
 * THE LIST, VIEWED (steps two and three, and the playlists after): the queue's window the display
 * server sent, the presets and the app's playlists, as tabs where there is more than one (Presets
 * and Playlists alone where there is no queue), opening on the one it was left on, the playing one
 * marked and in view when it opens,
 * each row the app's own (components/media/MediaRow, the menu bar panel's rows: one home) at its
 * full, finger-sized height. A tap plays that row; nothing edits. Above the buttons, so play and
 * pause stay in reach; a touch outside closes it.
 */
export function ListPanel({
  lines,
  modes,
  bottom,
  open,
  faded,
  onClose,
}: {
  lines: ListLines;
  /** Shuffle and repeat, drawn over the queue's rows while they are the queue's. */
  modes: DisplayModes | null;
  /** The top of the buttons: the panel keeps above them. */
  bottom: string;
  /** Whether it is open: a closing panel is still drawn while it fades (hooks/useFadePresence). */
  open: boolean;
  /** Its fade's classes. */
  faded: string;
  onClose(): void;
}): React.JSX.Element {
  const { queue, presets, playlists, favorites, sources } = lines;
  const here = listTabs(lines);
  const many = here.length > 3;
  const showing = tabShown(here, useListTab());
  // rows or cards, each tab its own, kept in this browser (the menu bar panel's choice)
  const [views, setViews] = useState<Record<ViewedTab, ListView>>(() => ({
    queue: listView("queue"),
    presets: listView("presets"),
    playlists: listView("playlists"),
    favorites: listView("favorites"),
  }));
  const viewed = showing === "sources" ? null : showing;
  const view = viewed ? views[viewed] : "rows";
  const flip = (): void => {
    if (!viewed) return;
    const next: ListView = view === "cards" ? "rows" : "cards";
    keepListView(viewed, next);
    setViews((v) => ({ ...v, [viewed]: next }));
  };
  // the playing one, which each tab's rows land on as they open: the target button takes the list
  // back to it after a finger has scrolled away, gliding there unless motion is reduced; on the
  // tabs that can have one playing, dimmed while none does, keeping its place as the transport's
  // discs do (never following on its own: the list never moves under a finger)
  const playingRow = useRef<HTMLDivElement | null>(null);
  const still = useReducedMotion();
  const locate = LOCATE[showing];
  // the favorites' kind shown is the panel's, the target button being for a row that is there
  const [chosenKind, setChosenKind] = useState(favoriteKindShown);
  const favoriteKind = kindShowing(favorites ?? [], chosenKind);
  const setFavoriteKind = (k: FavoriteKind | "all"): void => {
    favoriteKindShown = k;
    setChosenKind(k);
  };
  const somethingPlaying =
    showing === "queue"
      ? (queue?.some((r) => r.playing || r.parked) ?? false)
      : showing === "presets"
        ? (presets?.some((p) => p.lit) ?? false)
        : showing === "favorites" &&
          (favorites?.some(
            (f) => f.playing && (favoriteKind === "all" || f.kind === favoriteKind),
          ) ??
            false);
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
          "@container absolute top-[calc(env(safe-area-inset-top,0px)+1.5rem+var(--page-corner))] left-1/2 z-50 flex w-[min(max(36rem,60vw),60rem,calc(100%_-_2rem))] -translate-x-1/2 flex-col select-none",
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
          data-page-list-head={many ? "many" : ""}
          className="flex shrink-0 flex-wrap items-center gap-2 p-2 pb-0"
        >
          {here.length > 1 ? (
            <div
              className={cx(
                "min-w-0 flex-1 overflow-x-auto",
                many && "max-[520px]:basis-[calc(100%-3.25rem)]",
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
          {locate && (
            <button
              type="button"
              data-page-list-locate={showing}
              aria-label={locate}
              disabled={!somethingPlaying}
              onClick={() =>
                scrollToTop(playingRow.current, LIST_EDGE_PX, still ? "auto" : "smooth")
              }
              className={cx(
                PAGE_DISC,
                "disabled:opacity-40 disabled:active:scale-100",
                many && "max-[520px]:order-3 max-[520px]:ml-auto",
              )}
            >
              <Crosshair size={20} />
            </button>
          )}
          {viewed && (
            <button
              type="button"
              data-page-list-view={view}
              aria-label={view === "cards" ? "View as rows" : "View as cards"}
              onClick={flip}
              className={cx(
                PAGE_DISC,
                many && "max-[520px]:order-3",
                many && !locate && "max-[520px]:ml-auto",
              )}
            >
              {view === "cards" ? <List size={20} /> : <LayoutGrid size={20} />}
            </button>
          )}
          <CloseButton label="Close the list" onClick={onClose} />
          {showing === "queue" && modes?.queue && <QueueModes modes={modes} />}
        </div>
        {showing === "queue" && queue ? (
          <QueueRows
            key={`queue-${view}`}
            rows={queue}
            cards={view === "cards"}
            playingRow={playingRow}
          />
        ) : showing === "playlists" && playlists ? (
          <PlaylistRows key={`playlists-${view}`} rows={playlists} cards={view === "cards"} />
        ) : showing === "favorites" && favorites ? (
          <FavoriteRows
            key={`favorites-${view}`}
            rows={favorites}
            showing={favoriteKind}
            setKind={setFavoriteKind}
            cards={view === "cards"}
            playingRow={playingRow}
          />
        ) : showing === "sources" && sources ? (
          <SourceRows rows={sources} />
        ) : (
          <PresetRows
            key={`presets-${view}`}
            rows={presets ?? []}
            cards={view === "cards"}
            playingRow={playingRow}
          />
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
      "inline-flex h-11 items-center gap-2 rounded-full px-4 max-[520px]:px-3 text-[14px] ring-1 motion-safe:active:scale-[0.97] [-webkit-tap-highlight-color:transparent]",
      on ? "bg-accentdim text-accent ring-accent/50" : "bg-panel/70 text-dim ring-edge",
    );
  return (
    <div data-page-queue-modes className="order-2 flex shrink-0 basis-full items-center gap-2 pl-1">
      {modes.canShuffle && (
        <button
          type="button"
          data-page-mode="shuffle"
          aria-pressed={modes.shuffle}
          onClick={() => void saidPress(() => steer("shuffle"))}
          className={toggle(modes.shuffle)}
        >
          <Shuffle size={17} />
          <span data-mode-word>Shuffle</span>
        </button>
      )}
      {modes.canRepeat && (
        <button
          type="button"
          data-page-mode="repeat"
          aria-pressed={modes.repeat !== "off"}
          onClick={() => void saidPress(() => steer("repeat"))}
          className={toggle(modes.repeat !== "off")}
        >
          <RepeatGlyph size={17} mode={modes.repeat} />
          <span data-mode-word>{REPEAT_TIP[modes.repeat]}</span>
        </button>
      )}
    </div>
  );
}

/** The list's body: the page's panels' one body (PageTabs' PANEL_BODY), the playing row's ring
 *  clear of its edges' ramps at rest and at full scroll. */
const LIST_EDGE_PX = PANEL_EDGE_PX;
const listBody = PANEL_BODY;
const rowsBody = PANEL_ROWS;
const cardsBody = PANEL_CARDS;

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
  playingRow,
}: {
  rows: DisplayQueueRow[];
  cards: boolean;
  /** The playing one's element, the panel's, for its target button. */
  playingRow: React.RefObject<HTMLDivElement | null>;
}): React.JSX.Element {
  // the playing track at the top as it opens (or where the queue is parked), what comes next below
  useLandOn(playingRow);
  if (cards)
    return (
      <div className={cardsBody}>
        {rows.map((r) => (
          <div key={r.id} ref={r.playing || r.parked ? playingRow : undefined} className="min-w-0">
            <MediaTile
              attrs={{ "data-page-queue-row": String(r.id) }}
              art={r.art}
              fallbackArt={{ artist: r.artist, album: r.album }}
              kind="track"
              title={r.title}
              sub={r.artist}
              playing={r.playing}
              parked={r.parked}
              onPress={() => void saidPress(() => steer("playQueue", r.id))}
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
            fallbackArt={{ artist: r.artist, album: r.album }}
            playing={r.playing}
            parked={r.parked}
            duration={r.duration}
            onClick={() => void saidPress(() => steer("playQueue", r.id))}
          />
        </div>
      ))}
    </div>
  );
}

/** The streamer's inputs (0.20.0), the window's Device › Sources rows: a tap switches to one, half-lit
 *  until the streamer is on it. */
function SourceRows({ rows }: { rows: DisplaySourceRow[] }): React.JSX.Element {
  const { tapped, tap } = useTapWait<string>(
    (id) => rows.find((s) => s.id === id)?.active === true,
  );
  return (
    <div className={rowsBody}>
      {rows.map((s) => (
        <SourceRow
          key={s.id}
          source={s}
          active={s.active}
          tuning={tapped === s.id && !s.active}
          touch
          onSelect={() =>
            void tap(s.id, async () => wasDone(await saidPress(() => switchSource(s.id))))
          }
        />
      ))}
    </div>
  );
}

/** The presets' rows, or their cards (display/pageRows the tap and the row). */
function PresetRows({
  rows,
  cards,
  playingRow,
}: {
  rows: DisplayPresetRow[];
  cards: boolean;
  /** The playing one's element, the panel's, for its target button. */
  playingRow: React.RefObject<HTMLDivElement | null>;
}): React.JSX.Element {
  useLandOn(playingRow);
  const { tuning, play } = usePresetTap(rows);
  if (cards)
    return (
      <div className={cardsBody}>
        {rows.map((p) => (
          <div key={p.id} ref={p.lit ? playingRow : undefined} className="min-w-0">
            <MediaTile
              attrs={{ "data-page-preset-row": String(p.id) }}
              art={p.art}
              artKey={p.artKey}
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
      {rows.map((p) => (
        <div key={p.id} ref={p.lit ? playingRow : undefined}>
          <PresetLine row={p} tuning={tuning === p.id} onPlay={play} />
        </div>
      ))}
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
/** The kind chosen while there is any of it, else all of them. */
const kindShowing = (
  rows: readonly DisplayFavoriteRow[],
  kind: FavoriteKind | "all",
): FavoriteKind | "all" => (rows.some((r) => r.kind === kind) ? kind : "all");

function FavoriteRows({
  rows,
  showing,
  setKind,
  cards,
  playingRow,
}: {
  rows: DisplayFavoriteRow[];
  /** The kind shown, or all of them. */
  showing: FavoriteKind | "all";
  setKind(kind: FavoriteKind | "all"): void;
  cards: boolean;
  /** The playing one's element, the panel's, for its target button. */
  playingRow: React.RefObject<HTMLDivElement | null>;
}): React.JSX.Element {
  useLandOn(playingRow);
  const { tuning, play } = useFavoriteTap(rows);
  // ONE KIND OR ALL (the window's Favorites' own choice): chips for the kinds there are, where
  // there is more than one; All shows each kind under its heading, in the window's order
  const present = FAVORITE_KINDS.filter((k) => rows.some((r) => r.kind === k.kind));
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
          artKey={f.artKey}
          kind={f.kind}
          title={f.title}
          sub={f.detail}
          note={f.outside ? NOT_IN_LIBRARY : null}
          playing={f.playing}
          tuning={tuning === f.key && !f.playing}
          dimmed={f.rests}
          onPress={() => play(f.key)}
        />
      </div>
    ) : (
      <div key={f.key} ref={f.playing ? playingRow : undefined}>
        <FavoriteLine row={f} tuning={tuning === f.key} onPlay={play} />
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
