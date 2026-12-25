import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpDown, Disc3, LayoutGrid, List, UserRound } from "lucide-react";
import type { MediaIndexPools, MediaNode } from "@shared/model";
import { useStore } from "@/store";
import { cx, fmtAdded, fmtDayBucket, fmtTime, matchesFilter } from "@/lib/format";
import { albumSecs, FACT_SEP } from "@/lib/mediaFacts";
import { useAlbumDrOf } from "@/lib/audioAnalysis";
import { SHEET_HEAD_GAP, SHEET_HEAD_TOP } from "@/lib/pageSheet";
import { artKeyOf, artSrc } from "@/lib/artSrc";
import { useArtistPicture } from "@/lib/artistPictures";
import { useIndexPools } from "@/hooks/useIndexPools";
import { ScreenTitle } from "@/components/chrome/Chrome";
import { Segmented } from "@/components/controls/Segmented";
import { FilterInput } from "@/components/controls/FilterInput";
import { ArtImage } from "@/components/media/ArtImage";
import { MediaRow } from "@/components/media/MediaRow";
import { DurationCell } from "@/components/media/DurationCell";
import { DrBadge } from "@/components/media/Waveform";
import { usePlayingMatch } from "@/components/library/usePlayingMatch";
import { useLinerSubject } from "@/components/liner/useLinerSubject";
import { useLensIndex, type LensArtist } from "@/components/library/lenses/useLensIndex";
import { orderArtists } from "@/components/library/lenses/lensShared";
import { artistLine, AzRail } from "@/components/library/lenses/ArtistCards";
import {
  letterOf,
  sortAlbums,
  tilesBreak,
  type AlbumTile,
} from "@/components/library/lenses/albumOrder";
import { useCardGrid, WINDOW_CARDS_ABOVE } from "@/components/library/lenses/useCardGrid";
import { SortBreak } from "@/components/library/lenses/SortBreak";
import {
  choiceIn,
  openOnOutNow,
  RELEASES_LABEL,
  useNewReleases,
  useReleaseChoices,
} from "@/lib/newReleases";
import { PagePicker } from "./PagePicker";
import { CARD_BUTTON, CARD_GAP, CARD_PX, CARD_SHADOW } from "./pageCards";
import { PageQuiet } from "./PageQuiet";
import { PageReleases } from "./PageReleases";
import { knownEnd, knownRecent } from "@shared/recentlyAdded";
import {
  keepLibraryView,
  libraryView,
  type LibraryAlbumSort,
  type LibraryArtistSort,
  type LibraryTab,
  type ListView,
} from "./pageSettings";

/**
 * THE LIBRARY ON A SECOND SCREEN (0.18.0):
 * the window's Albums and Artists views for a finger, opened from its own round button beside
 * Liner Notes and drawn over the page as Liner Notes is (display/PageLiner, one history between
 * them). A tap opens the album or the artist in Liner Notes, where an allowed screen has Play, so
 * the Library itself starts nothing and edits nothing (decisions/0018: view and select). A search
 * field narrows it as you type, an order is chosen from the window's own (those a screen has the
 * facts for), and the letters down the side jump in a name's order. What it shows comes from the
 * index the page already reads (mediaIndexPools, its covers noted for /api/picture), sorted and
 * folded by the window's own rules (lenses/albumOrder, useLensIndex). Each view keeps its spot,
 * so a swipe back from an album returns to the grid where it was left, and shows as cards or as
 * rows, the page's own row with what the window's rows say of an album (its year and length, and
 * its DR where the row has room), each view's choice kept by the screen. Its third view, New
 * releases (0.19.0, display/PageReleases), reads no index: what is out and coming, whose chosen in
 * place of an order.
 */

const NO_POOLS: MediaIndexPools[] = [];

const ALBUM_SORT_LABEL: Record<LibraryAlbumSort, string> = {
  artist: "By artist",
  title: "By title",
  added: "Recently added",
  year: "By year",
};
const ARTIST_SORT_LABEL: Record<LibraryArtistSort, string> = {
  name: "By name",
  added: "Recently added",
};

/** A row's height (MediaRow's touch size: its 52px picture and the padding round it) and the gap
 *  between rows, as the page's list has them. */
const LINE_PX = 64;
const LINE_GAP = 6;
/** Rows at least this wide show the window's cells (the year, the DR, the length, in a line); a
 *  narrower one stacks the year over the length. */
const WIDE_LINE_PX = 520;
/** The longest a returning grid waits out of sight for its spot. */
const RESTORE_WAIT_MS = 600;

/** What the panel keeps while the page lives: the words typed, and where each view was. */
const mem: { filter: string; scroll: Record<LibraryTab, number> } = {
  filter: "",
  scroll: { artists: 0, albums: 0, releases: 0 },
};

export function PageLibrary(): React.JSX.Element {
  const pools = useIndexPools(true);
  // a library rebuilding: the grid keeps the build it had (hooks/useIndexPools) and says so
  const updating = useStore((s) => s.mediaIndex.some((x) => x.state === "building"));
  const index = useLensIndex(pools ?? NO_POOLS);
  const [view, setView] = useState(libraryView);
  const [filter, setFilterState] = useState(mem.filter);
  const setFilter = (v: string): void => {
    mem.filter = v;
    // a new search starts at the top of what it finds
    mem.scroll = { artists: 0, albums: 0, releases: 0 };
    setFilterState(v);
  };
  const choose = (patch: Partial<typeof view>): void => {
    const next = { ...view, ...patch };
    // A NEW ORDER STARTS AT THE TOP: kept, an order's offset landed mid-list in the next one (by
    // artist, scrolled to M, then by year: the middle of the years)
    // and so do rows from cards, or cards from rows (one's offset is another place in the other)
    if (next.albums !== view.albums || next.albumsView !== view.albumsView) mem.scroll.albums = 0;
    if (next.artists !== view.artists || next.artistsView !== view.artistsView)
      mem.scroll.artists = 0;
    keepLibraryView({
      libraryTab: next.tab,
      libraryReleasesBy: next.releasesBy ?? undefined,
      libraryReleasesSpan: next.releasesSpan,
      libraryAlbumsSort: next.albums,
      libraryArtistsSort: next.artists,
      libraryAlbumsView: next.albumsView,
      libraryArtistsView: next.artistsView,
    });
    setView(next);
  };
  // New releases only while its switch is on (Settings › Connections): kept chosen, for when it is
  const releasesOn = useStore((s) => s.settings.newReleases);
  const tab = view.tab === "releases" && !releasesOn ? "albums" : view.tab;
  const offered = useReleaseChoices();
  const chosen = choiceIn(view.releasesBy, offered);
  const releases = useNewReleases(chosen, view.releasesSpan, tab === "releases");
  const releasesBy = chosen ?? (releases.value ?? releases.near)?.by ?? offered[0];
  const layout: ListView = tab === "albums" ? view.albumsView : view.artistsView;
  const flip = (): void => {
    const next: ListView = layout === "cards" ? "rows" : "cards";
    choose(tab === "albums" ? { albumsView: next } : { artistsView: next });
  };
  // an album row's DR, as Liner Notes reads it here (lib/audioAnalysis)
  const drOf = useAlbumDrOf();
  const openLinerNotes = useStore((s) => s.openLinerNotes);
  // the playing album's card in gold, matched once for the grid (not per card): by the copy that
  // plays, as Liner Notes decides it (useLinerSubject), since a page is never sent the queue and
  // the queue's entry is how the window tells two copies apart (by title alone both lit); by the
  // title where no copy is known
  const { isPlayingAlbum: byTitle } = usePlayingMatch();
  const { subject, copy } = useLinerSubject();
  const playingCopy = subject?.playing ? (copy?.album ?? null) : null;
  const isPlayingAlbum = (node: MediaNode): boolean =>
    playingCopy
      ? node.id === playingCopy.id && (node.serverUdn ?? null) === (playingCopy.serverUdn ?? null)
      : byTitle(node);

  // ONLY THE SHOWN TAB IS WORKED OUT, and EVERY ALBUM ITS OWN CARD: a box set's volumes folded
  // into one card opened the first, and a page has no set line to reach the rest
  const tiles = useMemo<AlbumTile[]>(
    () =>
      tab !== "albums"
        ? []
        : sortAlbums(
            filter
              ? index.albums.filter((a) => matchesFilter(filter, [a.title, a.artist, a.year]))
              : index.albums,
            view.albums,
          ).map((node) => ({ node })),
    [tab, index, filter, view.albums],
  );
  const artists = useMemo(
    () =>
      tab !== "artists"
        ? []
        : orderArtists(
            index.artists.filter(
              // the window's Albums only: an artist credited on a track alone waits for Tracks
              (a) => a.albums.length > 0 && (!filter || matchesFilter(filter, [a.name])),
            ),
            view.artists,
            false,
            () => 0,
          ),
    [tab, index, filter, view.artists],
  );

  // each letter's first card, in a name's order only (another order's letters mean nothing)
  const letterStarts = useMemo(() => {
    const byName =
      tab === "albums"
        ? view.albums === "artist" || view.albums === "title"
          ? tiles.map((t) => (view.albums === "artist" ? (t.node.artist ?? "") : t.node.title))
          : null
        : view.artists === "name"
          ? artists.map((a) => a.name)
          : null;
    if (!byName) return null;
    const m = new Map<string, number>();
    byName.forEach((n, i) => {
      const l = letterOf(n);
      if (!m.has(l)) m.set(l, i);
    });
    return m;
  }, [tab, tiles, artists, view.albums, view.artists]);

  const count = tab === "albums" ? tiles.length : artists.length;
  // RECENTLY ADDED'S KNOWN PART ENDS HERE (lenses/SortBreak, the window's own): a heading before
  // the rest, by title or by name
  const breakAt = useMemo(
    () =>
      tab === "albums"
        ? view.albums === "added"
          ? (tilesBreak(tiles, "added", false)?.at ?? null)
          : null
        : view.artists === "added"
          ? knownEnd(artists, (a) => a.albums.some(knownRecent))
          : null,
    [tab, tiles, artists, view.albums, view.artists],
  );
  const sorts =
    tab === "albums"
      ? (Object.keys(ALBUM_SORT_LABEL) as LibraryAlbumSort[]).map((v) => ({
          value: v,
          label: ALBUM_SORT_LABEL[v],
        }))
      : (Object.keys(ARTIST_SORT_LABEL) as LibraryArtistSort[]).map((v) => ({
          value: v,
          label: ARTIST_SORT_LABEL[v],
        }));
  const sortValue = tab === "albums" ? view.albums : view.artists;

  return (
    <div data-page-library className="relative flex h-full min-h-0 flex-col">
      {/* level with the close at the top right, spaced as every head on the page (lib/pageSheet) */}
      <header
        className={cx(
          "flex flex-wrap items-center pb-4 pl-[var(--sheet-side)] pr-[4.5rem]",
          SHEET_HEAD_GAP,
          SHEET_HEAD_TOP,
        )}
      >
        <ScreenTitle>Library</ScreenTitle>
        <Segmented<LibraryTab>
          // on the smallest iPad upright, as wide as their words: three tabs of the widest one's
          // width left the longest choice beside them no room, and picking it moved the page down
          className="w-fit min-[600px]:max-[800px]:flex"
          even
          size="touch"
          value={tab}
          onChange={(t) => {
            // New releases opens on what is out, as the window's does
            if (t !== tab) openOnOutNow();
            choose({ tab: t });
          }}
          options={[
            { value: "artists", label: "Artists" },
            { value: "albums", label: "Albums" },
            ...(releasesOn ? [{ value: "releases" as const, label: "New releases" }] : []),
          ]}
        />
        {tab === "releases" ? (
          // whose they are, where a search and an order would be; a screen shown the popular ones
          // alone has no choice to make
          offered.length > 1 && (
            <div className="ml-auto">
              <PagePicker
                options={offered.map((b) => ({ value: b, label: RELEASES_LABEL[b] }))}
                value={releasesBy}
                label={RELEASES_LABEL[releasesBy]}
                listLabel="Whose new releases"
                align="right"
                chevron
                attrs={{ "data-page-releases-by": releasesBy }}
                listAttrs={{ "data-page-releases-choices": "" }}
                onChange={(by) => choose({ releasesBy: by })}
              />
            </div>
          )
        ) : (
          <div className="flex min-w-0 flex-1 basis-72 items-center justify-end gap-2">
            <div className="min-w-0 flex-1 max-w-80" data-page-library-search>
              <FilterInput
                size="touch"
                fill
                placeholder="Search the library"
                value={filter}
                onChange={setFilter}
                shown={count}
                total={tab === "albums" ? index.albums.length : index.artists.length}
              />
            </div>
            {/* rows or cards, the button showing the other (the list's own, display/PageList) */}
            <button
              type="button"
              data-page-library-view={layout}
              aria-label={layout === "cards" ? "View as rows" : "View as cards"}
              onClick={flip}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-panel/70 text-dim ring-1 ring-edge [-webkit-tap-highlight-color:transparent] motion-safe:active:scale-[0.97]"
            >
              {layout === "cards" ? <List size={18} /> : <LayoutGrid size={18} />}
            </button>
            {/* the order, a pill that opens the window's orders (display/PagePicker) */}
            <PagePicker
              options={sorts}
              value={sortValue}
              label={sorts.find((s) => s.value === sortValue)?.label ?? ""}
              listLabel="Order"
              icon={<ArrowUpDown size={16} />}
              align="right"
              labelOnPhone={false}
              attrs={{ "data-page-library-sort": "" }}
              listAttrs={{ "data-page-library-sorts": "" }}
              onChange={(v) =>
                tab === "albums"
                  ? choose({ albums: v as LibraryAlbumSort })
                  : choose({ artists: v as LibraryArtistSort })
              }
            />
          </div>
        )}
      </header>
      {/* over the albums it has; a first build, with none yet, is the reading line below, never
          "updating" over the line for no library */}
      {updating && tab !== "releases" && pools != null && index.albums.length > 0 && (
        <div
          data-page-library-updating
          className="microlabel pl-[var(--sheet-side)] pr-8 pb-2 text-dim max-sm:pr-4"
        >
          Updating your library
        </div>
      )}
      {tab === "releases" ? (
        <PageReleases
          {...releases}
          span={view.releasesSpan}
          onSpan={(releasesSpan) => choose({ releasesSpan })}
        />
      ) : pools == null || (updating && index.albums.length === 0) ? (
        <PageQuiet>Reading your library</PageQuiet>
      ) : index.albums.length === 0 ? (
        <PageQuiet>Your albums show here once TastyTunes has read a library.</PageQuiet>
      ) : count === 0 ? (
        <PageQuiet>Nothing matches “{filter}”.</PageQuiet>
      ) : (
        <Grid
          // a new view or order starts at its own spot, measured afresh; a letter typed keeps the
          // grid and its cards' pictures, the scroller back at the top
          key={`${tab}|${sortValue}|${layout}`}
          top={filter}
          tab={tab}
          lines={layout === "rows"}
          count={count}
          letterStarts={letterStarts}
          breakAt={breakAt}
          render={(i, wide) =>
            tab === "albums" ? (
              layout === "rows" ? (
                <AlbumLine
                  key={tiles[i].node.id + (tiles[i].node.serverUdn ?? "")}
                  tile={tiles[i]}
                  badge={index.copyBadge(tiles[i].node)}
                  playing={isPlayingAlbum(tiles[i].node)}
                  added={view.albums === "added"}
                  length={albumSecs(index.tracksOf(tiles[i].node))}
                  dr={wide ? (drOf(tiles[i].node)?.dr ?? null) : null}
                  wide={wide}
                  onOpen={() => openLinerNotes({ album: tiles[i].node })}
                />
              ) : (
                <AlbumCard
                  key={tiles[i].node.id + (tiles[i].node.serverUdn ?? "")}
                  tile={tiles[i]}
                  // which copy it is, only where there is another (the window's badge, useLensIndex)
                  badge={index.copyBadge(tiles[i].node)}
                  playing={isPlayingAlbum(tiles[i].node)}
                  added={view.albums === "added"}
                  onOpen={() => openLinerNotes({ album: tiles[i].node })}
                />
              )
            ) : layout === "rows" ? (
              <ArtistLine
                key={artists[i].key}
                artist={artists[i]}
                onOpen={() => openLinerNotes({ artist: artists[i].name })}
              />
            ) : (
              <ArtistCard
                key={artists[i].key}
                artist={artists[i]}
                onOpen={() => openLinerNotes({ artist: artists[i].name })}
              />
            )
          }
        />
      )}
    </div>
  );
}

/** A card or a row, for the grid's measures of where the top is. */
const ITEM = "[data-page-library-card], [data-page-library-line]";

/** The cards (or the rows) in their scroller, windowed past the lenses' threshold (useCardGrid,
 *  the window's own), the spot kept as it scrolls, and the letters at its right edge. */
function Grid({
  tab,
  top,
  lines,
  count,
  letterStarts,
  breakAt,
  render,
}: {
  tab: Exclude<LibraryTab, "releases">;
  /** Rows, one to a line, rather than cards. */
  lines: boolean;
  /** Where Recently added's known part ends: a heading before the rest (lenses/SortBreak). */
  breakAt: number | null;
  /** What the grid shows changed under it (a letter typed): back to the top. */
  top: string;
  count: number;
  letterStarts: ReadonlyMap<string, number> | null;
  /** Item `i`; `wide`, a row with room for the window's cells. */
  render(i: number, wide: boolean): React.JSX.Element;
}): React.JSX.Element {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const windowed = count > WINDOW_CARDS_ABOVE;
  const shownTop = useRef(top);
  useEffect(() => {
    if (shownTop.current === top) return;
    shownTop.current = top;
    scrollRef.current?.scrollTo({ top: 0 });
  }, [top]);
  // BACK AT ITS SPOT, NOT THE TOP FIRST: a grid returned to holds its cards out of sight until the
  // scroller reaches where it was left (useCardGrid lands it a few frames in), or a moment passes
  const [target] = useState(() => mem.scroll[tab]);
  const [landed, setLanded] = useState(target <= 0);
  useEffect(() => {
    if (landed) return;
    const t = setTimeout(() => setLanded(true), RESTORE_WAIT_MS);
    return () => clearTimeout(t);
  }, [landed]);
  const { bodyRef, width, cols, win, gridColumns, rowStart, rowEnd, rowOf, headedRow } =
    useCardGrid({
      scrollRef,
      count,
      breakAt,
      cardSize: CARD_PX,
      cardGap: lines ? LINE_GAP : CARD_GAP,
      fillRows: true,
      windowed,
      rowSelector: "[data-page-library-row]",
      restoreTop: mem.scroll[tab],
      lineHeight: lines ? LINE_PX : undefined,
    });
  const gap = lines ? LINE_GAP : CARD_GAP;
  const wide = lines && width >= WIDE_LINE_PX;
  const item = (i: number): React.JSX.Element => render(i, wide);
  // THE LETTER THE TOP IS AT, lit on the rail as the grid scrolls: the first card still in view
  // at the scroller's top, by the windowed rows' measured places, else by the cards' own
  const [current, setCurrent] = useState<string | null>(null);
  const placeLetter = (): void => {
    const sc = scrollRef.current;
    if (!sc || !letterStarts) return;
    let top = 0;
    if (windowed) {
      const rows = rowOf(count - 1) + 1;
      let lo = 0;
      let hi = rows - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (win.offsetOf(mid) <= sc.scrollTop + 4) lo = mid;
        else hi = mid - 1;
      }
      top = rowStart(lo);
    } else {
      const cards = sc.querySelectorAll<HTMLElement>(ITEM);
      while (
        top < cards.length - 1 &&
        cards[top].offsetTop + cards[top].offsetHeight <= sc.scrollTop + 4
      )
        top++;
    }
    let letter: string | null = null;
    for (const [l, at] of letterStarts) if (at <= top) letter = l;
    setCurrent(letter);
  };
  // and where it lands as it opens (its spot restored, its width measured)
  useEffect(() => {
    placeLetter();
  });
  const jump = (letter: string): void => {
    const at = letterStarts?.get(letter);
    const sc = scrollRef.current;
    if (at == null || !sc) return;
    if (windowed) sc.scrollTo({ top: win.offsetOf(rowOf(at)) });
    else {
      const el = sc.querySelectorAll<HTMLElement>(ITEM)[at];
      if (el) sc.scrollTo({ top: Math.max(0, el.offsetTop - 8) });
    }
  };
  const indexes = (from: number, to: number): number[] =>
    Array.from({ length: Math.max(0, Math.min(to, count) - from) }, (_, i) => from + i);
  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={scrollRef}
        data-page-library-grid={tab}
        onScroll={(e) => {
          mem.scroll[tab] = e.currentTarget.scrollTop;
          if (!landed && Math.abs(e.currentTarget.scrollTop - target) < 2) setLanded(true);
          placeLetter();
        }}
        style={{ opacity: landed ? 1 : 0 }}
        className={cx(
          "fade-edges h-full overflow-y-auto overscroll-contain pt-2 pb-[calc(env(safe-area-inset-bottom,0px)+2rem)] pl-[var(--sheet-side)] [--fade-top-solid:8px] [--fade-bottom:16px]",
          letterStarts ? "pr-12 max-sm:pr-9" : "pr-8 max-sm:pr-4",
        )}
      >
        <div ref={bodyRef}>
          {windowed && width === 0 ? null : windowed ? (
            <div style={{ overflowAnchor: "none" }}>
              {win.padTop > 0 && <div style={{ height: win.padTop }} />}
              {indexes(win.first, win.last + 1).map((r) => {
                const grid: React.CSSProperties = {
                  display: "grid",
                  gridTemplateColumns: gridColumns(cols),
                  gap,
                };
                const cells = indexes(rowStart(r), rowEnd(r)).map(item);
                // the row a break heads: its heading above its cards, one taller kind
                return r === headedRow ? (
                  <div
                    key={r}
                    data-page-library-row
                    data-win-kind="headed"
                    style={{ marginBottom: gap }}
                  >
                    <SortBreak of={tab} />
                    <div style={grid}>{cells}</div>
                  </div>
                ) : (
                  <div key={r} data-page-library-row style={{ ...grid, marginBottom: gap }}>
                    {cells}
                  </div>
                );
              })}
              {win.padBottom > 0 && <div style={{ height: win.padBottom }} />}
            </div>
          ) : (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: gridColumns("auto-fill"),
                gap,
              }}
            >
              {indexes(0, count).map((i) =>
                i === breakAt ? (
                  <Fragment key={`break|${i}`}>
                    <SortBreak of={tab} style={{ gridColumn: "1 / -1" }} />
                    {item(i)}
                  </Fragment>
                ) : (
                  item(i)
                ),
              )}
            </div>
          )}
        </div>
      </div>
      {letterStarts && (
        <AzRail
          touch
          current={current}
          letters={[...letterStarts.keys()]}
          onJump={jump}
          className="absolute top-2 bottom-[calc(env(safe-area-inset-bottom,0px)+1rem)] right-2 flex flex-col items-center justify-center select-none max-sm:right-1.5"
        />
      )}
    </div>
  );
}

/** An album's card: its cover, its title, and its artist and year (when it arrived, in Recently
 *  added's order), the title in gold while it plays. */
function AlbumCard({
  tile,
  badge,
  playing,
  added,
  onOpen,
}: {
  tile: AlbumTile;
  /** Which copy it is, where the library holds another. */
  badge?: string;
  playing: boolean;
  added: boolean;
  onOpen(): void;
}): React.JSX.Element {
  const { node, set } = tile;
  const line =
    added && node.addedAt
      ? fmtAdded(node.addedAt)
      : [node.artist, node.year].filter(Boolean).join(FACT_SEP);
  return (
    <button
      type="button"
      data-page-library-card
      onClick={onOpen}
      className={cx(CARD_BUTTON, "text-left")}
    >
      <div
        className={cx(
          "relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl bg-veil",
          CARD_SHADOW,
          // the playing album's ring the window's playing card and row wear (styles.css
          // .tile-playing): 1.5px at 0.55
          playing ? "ring-[1.5px] ring-gold/55" : "ring-1 ring-edge2",
        )}
      >
        <ArtImage
          src={artSrc(node.artUrl, 240, artKeyOf(node))}
          // a copy's cover gone (the streamer's drive renumbers its pictures across a standby): the
          // same album's from another library, else the archive's, as the window's cards
          fallbackArt={{ artist: node.albumArtist ?? node.artist, album: node.title }}
          lazy
          shimmer
          fallback={<Disc3 size={34} strokeWidth={1.2} className="text-dim" />}
        />
      </div>
      <div className="min-w-0 px-0.5">
        <div
          className={cx("truncate text-[14px] leading-snug", playing ? "text-gold" : "text-ink")}
        >
          {set ? set.base : node.title}
        </div>
        {line && <div className="truncate text-[12.5px] leading-snug text-dim">{line}</div>}
        {badge && (
          <div data-page-library-copy className="truncate text-[11.5px] leading-snug text-faint">
            {badge}
          </div>
        )}
      </div>
    </button>
  );
}

/** An artist's card: their picture as the window picks it (lib/artistPictures), round, their
 *  name and how many albums centered under it (a cover's words sit at its left edge; a circle has
 *  none). */
function ArtistCard({ artist, onOpen }: { artist: LensArtist; onOpen(): void }): React.JSX.Element {
  const picture = useArtistPicture(artist.name) ?? artist.artUrl;
  return (
    <button
      type="button"
      data-page-library-card
      onClick={onOpen}
      className={cx(CARD_BUTTON, "items-center text-center")}
    >
      <div
        className={cx(
          "relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-full bg-veil ring-1 ring-edge2",
          CARD_SHADOW,
        )}
      >
        <ArtImage
          src={artSrc(picture, 240)}
          lazy
          shimmer
          portraitTop
          fallback={<UserRound size={34} strokeWidth={1.2} className="text-dim" />}
        />
      </div>
      <div className="w-full min-w-0">
        <div className="truncate text-[14px] leading-snug text-ink">{artist.name}</div>
        <div className="truncate font-mono text-[11.5px] leading-snug text-faint">
          {artistLine(artist)}
        </div>
      </div>
    </button>
  );
}

/** An album as a row (this screen's Rows): the page's row, as the list's are (MediaRow at the
 *  touch size), with its cover, its title in gold while it plays, its artist and which copy it is
 *  where there is another; at its right the year (the day it arrived, in Recently added's order)
 *  over its length, or where the row has room the window's cells in a line: the year, the DR, the
 *  length. */
function AlbumLine({
  tile,
  badge,
  playing,
  added,
  length,
  dr,
  wide,
  onOpen,
}: {
  tile: AlbumTile;
  badge?: string;
  playing: boolean;
  added: boolean;
  /** Its running time (albumSecs over its tracks), null where they aren't known. */
  length: number | null;
  /** Its DR, shown on a wide row. */
  dr: number | null;
  wide: boolean;
  onOpen(): void;
}): React.JSX.Element {
  const { node, set } = tile;
  const when =
    added && node.addedAt ? (
      <span className="font-sans">{fmtDayBucket(node.addedAt)}</span>
    ) : (
      (node.year ?? "")
    );
  return (
    <MediaRow
      touch
      attrs={{ "data-page-library-line": "" }}
      title={set ? set.base : node.title}
      subtitle={[node.artist, badge].filter(Boolean).join(FACT_SEP) || undefined}
      kind="album"
      artUrl={node.artUrl}
      fallbackArt={{ artist: node.albumArtist ?? node.artist, album: node.title }}
      playing={playing}
      meta={
        wide ? (
          <span className="flex items-center gap-3 font-mono">
            <span className="min-w-9 text-right">{when}</span>
            <span className="flex w-12 justify-end text-[10.5px]">
              {dr != null && <DrBadge dr={dr} of="album" titled={false} className="" />}
            </span>
            <DurationCell secs={length} wide />
          </span>
        ) : (
          <span className="flex flex-col items-end gap-0.5 font-mono leading-tight">
            <span>{when}</span>
            <span>{fmtTime(length)}</span>
          </span>
        )
      }
      onClick={onOpen}
    />
  );
}

/** An artist as a row: their picture as the window picks it (MediaRow's artistName, through
 *  lib/artistPictures), their name and how many albums. */
function ArtistLine({ artist, onOpen }: { artist: LensArtist; onOpen(): void }): React.JSX.Element {
  return (
    <MediaRow
      touch
      attrs={{ "data-page-library-line": "" }}
      title={artist.name}
      subtitle={artistLine(artist)}
      kind="artist"
      artistName={artist.name}
      artUrl={artist.artUrl}
      onClick={onOpen}
    />
  );
}
