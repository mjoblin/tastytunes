import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { albumSecs } from "@/lib/mediaFacts";
import { AudioLines, Heart, ListEnd, ListPlus, ListStart, Play } from "lucide-react";
import {
  keptForCopy,
  albumTracksOf,
  albumVolume,
  type AppSettings,
  DEFAULT_SETTINGS,
  type MediaIndexPools,
  type MediaNode,
  nameSortKey,
  sharedYear,
} from "@shared/model";
import { useWindowedList } from "@/hooks/useWindowedList";
import { ListKeysContext, useListKeys } from "@/hooks/useListKeys";
import { keyedEvent } from "@/lib/menuAt";
import { cx, fmtAdded, matchesFilter, fmtCount } from "@/lib/format";
import { compareRecentlyAdded } from "@shared/recentlyAdded";
import { usePlayStats } from "@/lib/playStats";
import { playedBucket, playedOptionsOf } from "@/lib/playStatsView";
import { useStore } from "@/store";
import { useAlbumDr, USB_ANALYSIS_HINT } from "@/lib/audioAnalysis";
import { FilterInput } from "@/components/controls/FilterInput";
import { GAP_BETWEEN, GAP_WITHIN } from "@/components/chrome/Chrome";
import { SortChip } from "@/components/controls/SortChip";
import { PickerPill } from "@/components/controls/PickerPill";
import { Segmented } from "@/components/controls/Segmented";
import { ContainerCard, ContainerRow } from "@/components/library/LibraryCards";
import { SelectionBar, SelectionVerb } from "@/components/controls/SelectionBar";
import {
  COPY_BADGE_TIP,
  type LensActions,
  nodeKey,
  drOptionsOf,
  formatOptionsOf,
  RECORD_SORTS,
  PLAY_THESE_MAX,
} from "./lensShared";
import { useRowSelection } from "@/components/library/useRowSelection";
import { useCardDetails } from "@/components/library/useCardDetails";
import { useLensIndex } from "./useLensIndex";
import { ViewOptions } from "./ViewOptions";
import { CARD_GRID_SCROLLER, useCardGrid, WINDOW_CARDS_ABOVE } from "./useCardGrid";
import { useAlbumAnalyzing } from "@/lib/albumOnPlay";
import { menuAt } from "@/lib/menuAt";
import { nameKey } from "@shared/keys";

// The Albums lens, split out of LibraryLenses.tsx (2026-09-13, the lenses round: three lenses of
// 600 to 800 lines shared one file); what the lenses share lives in ./lensShared.

const ALBUM_SORTS: Array<{
  value: AppSettings["lensAlbumsSort"];
  label: string;
}> = [
  { value: "title", label: "Title" },
  { value: "artist", label: "Artist" },
  // the dated newest first, then a server's own list, then the rest (shared/recentlyAdded)
  { value: "added", label: "Recently added" },
  { value: "year", label: "Year (newest first)" },
  { value: "dr", label: "Dynamic range" },
  { value: "loudness", label: "Loudness" },
  { value: "lastPlayed", label: "Last played" },
  { value: "plays", label: "Most played" },
  { value: "wholeListens", label: "Whole listens" },
];

// Sort + direction live in settings (view defaults persist, 2026-08-06);
// what stays here is session workspace — filters, and the browse spot come
// back as they were left, and die with the app.
let albumsMem: {
  genre: string | null;
  decade: string | null;
  dr: string | null;
  format: string | null;
  /** The Played facet (0.8.0): a playedBucket, or null for any. */
  played: string | null;
  filter: string;
  /** The grid's own scroller's spot, recorded as it scrolls (a trip away comes back to it). */
  scroll: number;
  /** An album to bring into sight on the next opening (set by focusAlbumsLens; consumed once):
   *  its key, the server and the id. */
  reveal: string | null;
} = {
  genre: null,
  decade: null,
  dr: null,
  format: null,
  played: null,
  filter: "",
  scroll: 0,
  reveal: null,
};

/**
 * Point the Albums view at an album before it opens (0.17.0), as focusArtistsLens does the
 * Artists view: an album that landed with the Albums trail from elsewhere (its name, Open in
 * Library) is in sight when that crumb opens the view, REVEAL_PAD below the top, rows or cards.
 * The view's filters stay as the user left them: an album they hide, or one the view doesn't
 * hold, leaves the view as it was.
 */
export function focusAlbumsLens(album: { serverUdn: string; id: string }): void {
  albumsMem = { ...albumsMem, reveal: `${album.serverUdn}|${album.id}` };
}

/** How far below the grid's top a revealed album lands (the Artists view's REVEAL_PAD): a row's
 *  worth of context above it, so the eye reads where it is. */
const REVEAL_PAD = 84;

/** The queue write's cap, shared by Play these and the album selection bar: queue
 *  writes are one call per track with no progress affordance, so no gesture may
 *  hand the queue fifty albums. */

/** Past this many tiles the grid windows its rows, cards (useCardGrid's threshold) and lines. */
const WINDOW_TILES_ABOVE = WINDOW_CARDS_ABOVE;

export function AlbumsLens({
  pools,
  actions,
  cards,
  cardSize,
  cardGap,
  fillRows,
}: {
  pools: MediaIndexPools[];
  actions: LensActions;
  cards: boolean;
  cardSize: number;
  cardGap: number;
  fillRows: boolean;
}): React.JSX.Element {
  const [mem, setMemState] = useState(albumsMem);
  const setMem = (patch: Partial<typeof albumsMem>): void => {
    albumsMem = { ...albumsMem, ...patch };
    setMemState(albumsMem);
  };
  const sortSetting = useStore((s) => s.settings.lensAlbumsSort);
  const reversed = useStore((s) => s.settings.lensAlbumsSortReversed);
  // the listening record's reading surfaces (0.8.0): an album's plays are the
  // fold of its tracks' plays (so a compilation's land on the compilation)
  const play = usePlayStats();
  // the record's sorts exist only while stats do; a persisted one falls back
  // to title until they return (the setting itself is left alone)
  const albumSorts = play.ready
    ? ALBUM_SORTS
    : ALBUM_SORTS.filter((o) => !RECORD_SORTS.has(o.value));
  const sort = !play.ready && RECORD_SORTS.has(sortSetting) ? "title" : sortSetting;
  const saveSettings = useStore((s) => s.saveSettings);
  const albumDr = useAlbumDr();
  // an album's DR per copy: the index's albums carry theirs (shared/model/copies)
  const drOf = useCallback((n: MediaNode) => keptForCopy(albumDr, n, pools), [albumDr, pools]);
  // an album being analyzed holds its DR's place (a sweep, or the pass while it plays)
  const analyzingOf = useAlbumAnalyzing();

  // what the lenses derive from the pools, once per snapshot (useLensIndex)
  const index = useLensIndex(pools);
  // each card's format line, while View options shows it (useCardDetails)
  const detailsOf = useCardDetails(index);
  const all = index.albums;

  // Facets from the data itself — the builders are shared with the Tracks
  // lens (genreOptionsOf / decadeOptionsOf); pickers render only when they
  // would actually distinguish (>=2 options).
  const genreOptions = index.albumGenres;
  const decadeOptions = index.albumDecades;
  const drOptions = useMemo(() => drOptionsOf(all.map((a) => drOf(a)?.dr ?? null)), [all, drOf]);
  // an album's codecs = the union over its tracks in the pool (a mixed album
  // matches every codec it holds, the way Genre aggregates)
  const albumCodecs = index.albumCodecs;
  const formatOptions = useMemo(
    () =>
      formatOptionsOf(
        all.flatMap((a) => [...(albumCodecs.get(nodeKey(a)) ?? [])]),
        all.length,
      ),
    [all, albumCodecs],
  );
  const albumPlay = useMemo(() => {
    const m = new Map<string, { plays: number; lastAt: number | null; whole: number }>();
    if (!play.ready) return m;
    // an album's own tracks together (its copy's, 0.13.0): plays and last played fold per
    // track, and the WHOLE listens are the record's runs against this track set
    for (const alb of all) {
      const a = play.album(index.tracksOf(alb));
      if (a.plays > 0 || a.whole > 0)
        m.set(nodeKey(alb), { plays: a.plays, lastAt: a.lastAt, whole: a.whole });
    }
    return m;
  }, [all, index, play]);
  const playOf = useCallback(
    (a: MediaNode): { plays: number; lastAt: number | null; whole: number } =>
      albumPlay.get(nodeKey(a)) ?? { plays: 0, lastAt: null, whole: 0 },
    [albumPlay],
  );
  const playedOptions = useMemo(
    () => (play.ready ? playedOptionsOf(all.map((a) => playOf(a).lastAt)) : []),
    [all, playOf, play.ready],
  );

  // Compilation = named so by its album artist, or (tracks known) credited to
  // an album artist none of its performers is; "Daft Punk feat. …" is not.
  const kind = useStore((s) => s.settings.lensAlbumsKind);
  const compilationKeys = index.compilationKeys;

  const shown = useMemo(() => {
    let list = all;
    if (kind === "compilations") list = list.filter((a) => compilationKeys.has(nodeKey(a)));
    else if (kind === "albums") list = list.filter((a) => !compilationKeys.has(nodeKey(a)));
    if (mem.genre) list = list.filter((a) => (a.genre ?? []).some((g) => nameKey(g) === mem.genre));
    if (mem.decade)
      list = list.filter(
        (a) => a.year != null && `${Math.floor(Number(a.year) / 10) * 10}s` === mem.decade,
      );
    if (mem.dr) list = list.filter((a) => String(drOf(a)?.dr ?? "") === mem.dr);
    if (mem.played) list = list.filter((a) => playedBucket(playOf(a).lastAt) === mem.played);
    const fmt = mem.format;
    if (fmt) list = list.filter((a) => albumCodecs.get(nodeKey(a))?.has(fmt) ?? false);
    if (mem.filter)
      list = list.filter((a) => matchesFilter(mem.filter, [a.title, a.artist, a.year]));
    const sorted = [...list].sort((a, b) => {
      if (sort === "artist")
        return (
          nameSortKey(a.artist ?? "￿").localeCompare(nameSortKey(b.artist ?? "￿")) ||
          // within an artist, a shelf's order: earliest first, the undated after, then by title
          (a.year ?? "￿").localeCompare(b.year ?? "￿") ||
          a.title.localeCompare(b.title)
        );
      if (sort === "added") return compareRecentlyAdded(a, b);
      if (sort === "year")
        return (b.year ?? "").localeCompare(a.year ?? "") || a.title.localeCompare(b.title);
      if (sort === "dr") {
        // analyzed albums first, most dynamic leading; the rest alphabetical
        const d = (n: MediaNode): number => drOf(n)?.dr ?? -1;
        return d(b) - d(a) || a.title.localeCompare(b.title);
      }
      if (sort === "loudness") {
        // measured albums first, loudest leading; unmeasured alphabetical after
        const l = (n: MediaNode): number => drOf(n)?.lufs ?? -1000;
        return l(b) - l(a) || a.title.localeCompare(b.title);
      }
      // the record's sorts: most recent / most played first, unplayed last
      if (sort === "lastPlayed")
        return (playOf(b).lastAt ?? 0) - (playOf(a).lastAt ?? 0) || a.title.localeCompare(b.title);
      if (sort === "plays")
        return playOf(b).plays - playOf(a).plays || a.title.localeCompare(b.title);
      if (sort === "wholeListens")
        return (
          playOf(b).whole - playOf(a).whole ||
          playOf(b).plays - playOf(a).plays ||
          a.title.localeCompare(b.title)
        );
      return (
        a.title.localeCompare(b.title) || (a.serverName ?? "").localeCompare(b.serverName ?? "")
      );
    });
    return reversed ? sorted.reverse() : sorted;
  }, [all, mem, sort, reversed, kind, compilationKeys, drOf, albumCodecs, playOf]);

  /**
   * Box sets (2026-08-24): volume siblings — same parsed base + artist, ≥2
   * members with trailing Disc/Vol/Part markers — collapse to ONE tile at
   * the first member's position, ordered by volume. Two same-titled
   * EDITIONS never match (no marker). The tile opens volume 1; the album
   * header's set line walks the rest.
   */
  const tiles = useMemo(() => {
    const groups = new Map<string, MediaNode[]>();
    for (const n of shown) {
      const v = albumVolume(n.title);
      if (!v) continue;
      const k = `${nameKey(v.base)}|${nameKey(n.albumArtist ?? n.artist ?? "")}`;
      const list = groups.get(k);
      if (list) list.push(n);
      else groups.set(k, [n]);
    }
    const seen = new Set<string>();
    const out: Array<{ node: MediaNode; set?: { base: string; volumes: MediaNode[] } }> = [];
    for (const n of shown) {
      const v = albumVolume(n.title);
      const k = v ? `${nameKey(v.base)}|${nameKey(n.albumArtist ?? n.artist ?? "")}` : null;
      const g = k ? groups.get(k) : undefined;
      if (!v || !g || g.length < 2) {
        out.push({ node: n });
        continue;
      }
      if (seen.has(k as string)) continue;
      seen.add(k as string);
      const volumes = [...g].sort(
        (a, b) => (albumVolume(a.title)?.volume ?? 0) - (albumVolume(b.title)?.volume ?? 0),
      );
      out.push({ node: volumes[0], set: { base: v.base, volumes } });
    }
    return out;
  }, [shown]);

  // ALBUM MULTI-SELECT (0.8.0): the tracks' grammar on the album tiles. Keyed by
  // nodeKey over the TILES (a box set is one tile, one pick, every volume of it
  // in the batch); ⌘/ctrl-click toggles, shift-click ranges from the anchor,
  // a bare click in selection mode clears instead of opening, Esc clears, ⌘A
  // takes every tile shown, a click on the nav rail or the bar clears. The
  // selection prunes itself to the tiles still shown when the facets move.
  // the tiles' selection: the row grammar from useRowSelection (one home
  // since 2026-09-13) over the tiles shown, keyed by nodeKey
  const tileKeys = useMemo(() => tiles.map((t) => nodeKey(t.node)), [tiles]);

  // THE GRID SCROLLS ITS OWN COLUMN under a toolbar that stays put (the filters at the top
  // were not pinned as the Tracks lens's are), the Tracks lens's frame:
  // the toolbar on the bare ground, the scroller's top edge the cut, no band of its own (a
  // sticky bar needs a background, and a band over the ambient wash read as a seam, the
  // History screens' lesson). The scroller spans the page's padding, so the cards' hover glow
  // keeps the room it had when the page scrolled them.
  const gridRef = useRef<HTMLDivElement | null>(null);
  // an album asked for (focusAlbumsLens) that this view shows: its index, read as it mounts; a
  // pending reveal owns the first scroll, so the remembered spot isn't restored under it (the
  // Artists view's rule), and one the filters hide leaves the view as it was
  const revealIndex = (): number => {
    const key = albumsMem.reveal;
    return key == null
      ? -1
      : tiles.findIndex(
          (t) =>
            nodeKey(t.node) === key || (t.set?.volumes.some((v) => nodeKey(v) === key) ?? false),
        );
  };
  const revealing = useRef(revealIndex() >= 0);
  if (albumsMem.reveal != null && !revealing.current) albumsMem.reveal = null;
  // the cards' geometry, windowing and the spot a trip away left: useCardGrid (one home since
  // 0.13.0 round 12, the Artists lens's cards). Past WINDOW_TILES_ABOVE tiles it windows.
  const windowed = cards && tiles.length > WINDOW_TILES_ABOVE;
  const { bodyRef, width, cols, win, gridColumns } = useCardGrid({
    scrollRef: gridRef,
    count: tiles.length,
    cardSize,
    cardGap,
    fillRows,
    windowed,
    rowSelector: "[data-albums-row]",
    restoreTop: revealing.current ? 0 : albumsMem.scroll,
  });
  const linesWindowed = !cards && tiles.length > WINDOW_TILES_ABOVE;
  const lines = useWindowedList({
    scrollRef: gridRef,
    count: linesWindowed ? tiles.length : 0,
    itemSelector: "[data-albums-line]",
    estimate: 56,
    enabled: linesWindowed,
  });
  const {
    selected: selA,
    setSelected: setSelA,
    rowClick: tileClick,
  } = useRowSelection({ keys: tileKeys });
  // FROM THE KEYBOARD (0.14.0): one Tab stop, the arrows through the rows or the
  // cards, Enter opens the album, "." its More menu; a windowed list renders the current one
  const keys = useListKeys({
    count: tiles.length,
    columns: cards ? cols : undefined,
    onEnter: (i) => {
      const t = tiles[i];
      if (t) actions.openAlbum(t.node);
    },
    onMenu: (i, el) => {
      const t = tiles[i];
      if (t) actions.openMenu(t.node, keyedEvent(el));
    },
    reveal: (i) => {
      const sc = gridRef.current;
      if (!sc) return;
      if (windowed) sc.scrollTop = win.offsetOf(Math.floor(i / cols));
      else if (linesWindowed) sc.scrollTop = lines.offsetOf(i);
    },
  });
  // THE REVEAL: once the grid has its width, the album's row is scrolled REVEAL_PAD below the
  // top, then once more a frame later (the rows it lands among are measured by then, their
  // height an estimate before), and the ask is consumed. Container-scoped, never scrollIntoView.
  const revealAsked = useEffectEvent(() => {
    const key = albumsMem.reveal;
    const sc = gridRef.current;
    if (!key || !sc || (cards && width === 0)) return;
    const at = revealIndex();
    if (at < 0) {
      albumsMem.reveal = null;
      return;
    }
    const topOf = (): number | null => {
      if (cards && windowed) return win.offsetOf(Math.floor(at / cols));
      if (!cards && linesWindowed) return lines.offsetOf(at);
      const el = sc.querySelector<HTMLElement>(`[data-list-item="${at}"]`);
      return el
        ? el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop
        : null;
    };
    const land = (): void => {
      const top = topOf();
      if (top == null) return;
      sc.scrollTop = Math.max(0, top - REVEAL_PAD);
      albumsMem.scroll = sc.scrollTop;
    };
    requestAnimationFrame(() => {
      // consumed when applied: a repeated effect run (StrictMode) asks the same landing again
      if (albumsMem.reveal !== key) return;
      land();
      requestAnimationFrame(() => {
        land();
        albumsMem.reveal = null;
      });
    });
  });
  useEffect(() => revealAsked(), [tiles, cols, width, cards]);
  /** True = the click was a selection chord; the caller must not open. */
  const albumClick = (raw: MediaNode, e: React.MouseEvent): boolean => tileClick(nodeKey(raw), e);
  /** The picked albums as containers, a set's volumes in order. */
  const chosenA = useCallback(
    (): MediaNode[] =>
      tiles
        .filter((t) => selA.has(nodeKey(t.node)))
        .flatMap((t) => (t.set ? t.set.volumes : [t.node])),
    [tiles, selA],
  );
  /** The same, expanded to tracks from the index (the queue and playlist verbs
   *  want tracks, and the cap counts them). */
  const chosenATracks = useCallback(
    (): MediaNode[] =>
      chosenA().flatMap((alb) => {
        const pool = pools.find((g) => g.udn === alb.serverUdn);
        return pool ? albumTracksOf(alb, pool) : [];
      }),
    [chosenA, pools],
  );
  const selATrackCount = useMemo(
    () => (selA.size === 0 ? 0 : chosenATracks().length),
    [selA, chosenATracks],
  );
  const selAOverCap = selATrackCount > PLAY_THESE_MAX;
  const capTip = `Choose albums that come to ${fmtCount(PLAY_THESE_MAX)} tracks or fewer`;
  /** A drag from a picked tile carries the whole selection (under the cap; over
   *  it, the pressed album alone, so the queue is never handed too much). */
  const startAlbumTileDrag = (
    raw: MediaNode,
    set: { volumes: MediaNode[] } | null | undefined,
    title: string,
    e: React.PointerEvent,
  ): void => {
    if (selA.has(nodeKey(raw)) && selA.size > 1 && !selAOverCap) {
      actions.dragAlbum(chosenA(), e, `${fmtCount(selA.size)} albums`, "albums");
      return;
    }
    actions.dragAlbum(set ? set.volumes : [raw], e, title);
  };
  const renderTile = (
    { node: rawNode, set }: (typeof tiles)[number],
    ti: number,
  ): React.JSX.Element => {
    // a set tile is volume 1 wearing the base title and a count badge, and the year its volumes
    // share (none when they differ)
    const node = set ? { ...rawNode, title: set.base, year: sharedYear(set.volumes) } : rawNode;
    // a set's count, else which copy it is, only when there is another (useLensIndex.copyBadge),
    // the format left to a card's format line when it shows one
    const badge = set
      ? `${set.volumes.length} volumes`
      : index.copyBadge(rawNode, { formatShown: cards && detailsOf != null });
    return cards ? (
      <ContainerCard
        key={nodeKey(rawNode)}
        node={node}
        playing={
          set ? set.volumes.some((v) => actions.isPlayingAlbum(v)) : actions.isPlayingAlbum(node)
        }
        menuOpen={actions.menuNodeId === node.id}
        favorited={actions.nodeFavorited(rawNode)}
        badge={badge}
        badgeTip={set ? undefined : COPY_BADGE_TIP}
        item={keys.item(ti)}
        details={detailsOf?.(rawNode, set?.volumes)}
        analyzing={set ? null : analyzingOf(rawNode)}
        // in Recently added order a card says when its album arrived, where the app knows
        note={sort === "added" && rawNode.addedAt ? fmtAdded(rawNode.addedAt) : undefined}
        selected={selA.has(nodeKey(rawNode))}
        onHeart={() => actions.heartNode(rawNode)}
        onEnter={(e) => {
          if (albumClick(rawNode, e)) return;
          actions.openAlbum(rawNode);
        }}
        onPlay={(el) => void actions.playContainer(rawNode, el)}
        onMenu={(e) => actions.openMenu(rawNode, e)}
        onNavDrag={(e) => startAlbumTileDrag(rawNode, set, node.title, e)}
      />
    ) : (
      <ContainerRow
        key={nodeKey(rawNode)}
        node={node}
        selected={selA.has(nodeKey(rawNode))}
        item={keys.item(ti)}
        selStart={!(ti > 0 && selA.has(tileKeys[ti - 1]))}
        selEnd={!(ti < tileKeys.length - 1 && selA.has(tileKeys[ti + 1]))}
        playing={
          set ? set.volumes.some((v) => actions.isPlayingAlbum(v)) : actions.isPlayingAlbum(node)
        }
        menuOpen={actions.menuNodeId === node.id}
        favorited={actions.nodeFavorited(rawNode)}
        badge={badge}
        badgeTip={set ? undefined : COPY_BADGE_TIP}
        dr={drOf(node)?.dr ?? null}
        length={albumSecs(
          set ? set.volumes.flatMap((v) => index.tracksOf(v)) : index.tracksOf(rawNode),
        )}
        analyzing={set ? null : analyzingOf(rawNode)}
        onArtistLink={
          actions.goToArtist && node.artist ? () => actions.goToArtist?.(node) : undefined
        }
        onHeart={() => actions.heartNode(rawNode)}
        onEnter={(e) => {
          if (albumClick(rawNode, e)) return;
          actions.openAlbum(rawNode);
        }}
        onMenu={(e) => actions.openMenu(rawNode, e)}
        onNavDrag={(e) => startAlbumTileDrag(rawNode, set, node.title, e)}
      />
    );
  };
  return (
    <div data-lens-albums className="h-full min-h-0 flex flex-col">
      <div className="flex items-start gap-3 pb-3 shrink-0">
        <div className="flex-1 min-w-0">
          {/* one row: filter, partition, then the two facet PICKERS.
              Genre joined Decade as a PickerPill: real
              tag data made the chip rail read as overwhelm — dozens of
              genres spending rows — and the bounded picker already owned
              the same job for decades. The rail pattern retired with it. */}
          <div className={`flex flex-wrap items-center ${GAP_BETWEEN}`}>
            {/* FILTER FIRST, on the LEFT — the lens sub-row rule
                (matching the Artists lens): text filter,
                then the partition, then the facets; the sort chip sits
                alone on the right. This filter used to sit right, beside
                the sort chip — the one text filter in the app next to a
                sort control, and its sibling lens did the opposite. */}
            <FilterInput
              value={mem.filter}
              onChange={(filter) => setMem({ filter })}
              shown={shown.length}
              total={all.length}
            />
            {/* the PARTITION follows: everything · artist albums ·
                compilations. A view default — it persists (S12). */}
            <Segmented<"all" | "albums" | "compilations">
              value={kind}
              onChange={(v) => void saveSettings({ lensAlbumsKind: v })}
              options={[
                { value: "all", label: "All" },
                { value: "albums", label: "Albums" },
                { value: "compilations", label: "Compilations", tip: "Various-artists albums" },
              ]}
            />
            <div className={`flex flex-wrap items-center ${GAP_WITHIN} empty:hidden`}>
              <PickerPill
                id="decade"
                neutral="Decade"
                clearLabel="All decades"
                options={decadeOptions}
                value={mem.decade}
                onChange={(decade) => setMem({ decade })}
              />
              <PickerPill
                id="genre"
                neutral="Genre"
                clearLabel="All genres"
                options={genreOptions}
                value={mem.genre}
                onChange={(genre) => setMem({ genre })}
              />
              {/* the DR facet appears with the first analyzed album, so
                every album at one DR is a click away */}
              <PickerPill
                id="format"
                neutral="Format"
                clearLabel="All formats"
                options={formatOptions}
                value={mem.format}
                onChange={(format) => setMem({ format })}
              />
              <PickerPill
                id="dr"
                neutral="DR"
                clearLabel="Any DR"
                options={drOptions}
                value={mem.dr}
                onChange={(dr) => setMem({ dr })}
                min={1}
              />
              <PickerPill
                id="played"
                neutral="Played"
                clearLabel="Any time"
                options={playedOptions}
                value={mem.played}
                onChange={(played) => setMem({ played })}
                min={1}
              />
            </div>
          </div>
        </div>
        <div className={`flex items-center ${GAP_WITHIN} shrink-0`}>
          {/* View options beside sort — the browse header's presentation pairing
              ("alone on the right" bars filters and facets, not sort's own
              established partner); Rows or Cards is inside it since 0.13.0-rc.4 */}
          <ViewOptions kind="albums" />
          {/* unlit at the default sort, read from the defaults, not kept here a second time */}
          <SortChip
            sorts={albumSorts}
            neutral={DEFAULT_SETTINGS.lensAlbumsSort}
            value={sort}
            reversed={reversed}
            onChange={(v) =>
              void saveSettings({ lensAlbumsSort: v, lensAlbumsSortReversed: false })
            }
            onToggleReverse={() => void saveSettings({ lensAlbumsSortReversed: !reversed })}
          />
        </div>
      </div>
      <div className="relative flex-1 min-w-0 min-h-0 flex flex-col">
        <div
          {...keys.container}
          ref={(el) => {
            gridRef.current = el;
            keys.container.ref(el);
          }}
          aria-label="Albums"
          data-lens-albums-scroll
          onScroll={(e) => {
            albumsMem.scroll = e.currentTarget.scrollTop;
          }}
          // pt-1 with its matching negative margin: room inside the scrollport for the playing
          // row's 2px ring above the first row (box-shadows clip at the padding box)
          className="min-h-0 flex-1 overflow-y-auto px-8 -mx-8 pt-1 -mt-1 pb-2"
          style={CARD_GRID_SCROLLER}
        >
          <ListKeysContext.Provider value={true}>
            <div ref={bodyRef}>
              {shown.length === 0 ? (
                <div className="text-[15px] text-faint pt-4 px-1">
                  Nothing matches those filters.
                </div>
              ) : windowed && width === 0 ? null : windowed ? (
                <div
                  data-albums-windowed
                  className={cx(selA.size > 0 && "pb-24")}
                  // overflow-anchor off (the Queue's rule): Chromium's scroll anchoring moved the
                  // restored spot as the spacers' estimated heights became measured ones
                  style={{ paddingTop: 8, overflowAnchor: "none" }}
                >
                  {win.padTop > 0 && <div style={{ height: win.padTop }} />}
                  {Array.from({ length: win.last - win.first + 1 }, (_, i) => win.first + i).map(
                    (r) => (
                      <div
                        key={r}
                        data-albums-row
                        style={{
                          display: "grid",
                          gridTemplateColumns: gridColumns(cols),
                          gap: cardGap,
                          marginBottom: cardGap,
                        }}
                      >
                        {tiles
                          .slice(r * cols, (r + 1) * cols)
                          .map((t, j) => renderTile(t, r * cols + j))}
                      </div>
                    ),
                  )}
                  {win.padBottom > 0 && <div style={{ height: win.padBottom }} />}
                </div>
              ) : (
                <div
                  className={cx(
                    !cards && "divide-y divide-edge/50 -mx-3",
                    // selection mode adds scroll-room under the floating bar (the S45 rule)
                    selA.size > 0 && "pb-24",
                  )}
                  style={
                    cards
                      ? {
                          display: "grid",
                          gridTemplateColumns: gridColumns("auto-fill"),
                          gap: cardGap,
                          paddingTop: 8,
                        }
                      : undefined
                  }
                >
                  {linesWindowed ? (
                    <>
                      {lines.padTop > 0 && <div style={{ height: lines.padTop }} />}
                      {tiles.slice(lines.first, lines.last + 1).map((t, i) => (
                        <div key={nodeKey(t.node)} data-albums-line>
                          {renderTile(t, lines.first + i)}
                        </div>
                      ))}
                      {lines.padBottom > 0 && <div style={{ height: lines.padBottom }} />}
                    </>
                  ) : (
                    tiles.map((t, ti) => renderTile(t, ti))
                  )}
                </div>
              )}
            </div>
          </ListKeysContext.Provider>
        </div>
        {selA.size > 0 && (
          <SelectionBar
            count={selA.size}
            onClear={() => setSelA(new Set())}
            className="bottom-2 inset-x-0 z-20"
            data-albums-selection-bar
          >
            <SelectionVerb
              icon={<Play size={13} />}
              disabled={selAOverCap}
              data-tip={selAOverCap ? capTip : undefined}
              className={cx(selAOverCap && "tip-top opacity-50")}
              onClick={() =>
                actions.queueTracks(chosenATracks(), "replace", () => setSelA(new Set()))
              }
            >
              Play
            </SelectionVerb>
            <SelectionVerb
              icon={<ListStart size={13} />}
              disabled={selAOverCap}
              data-tip={selAOverCap ? capTip : undefined}
              className={cx(selAOverCap && "tip-top opacity-50")}
              onClick={() => actions.queueTracks(chosenATracks(), "next", () => setSelA(new Set()))}
            >
              Play next
            </SelectionVerb>
            <SelectionVerb
              icon={<ListEnd size={13} />}
              disabled={selAOverCap}
              data-tip={selAOverCap ? capTip : undefined}
              className={cx(selAOverCap && "tip-top opacity-50")}
              onClick={() =>
                actions.queueTracks(chosenATracks(), "append", () => setSelA(new Set()))
              }
            >
              Add to end of queue
            </SelectionVerb>
            <SelectionVerb
              icon={<ListPlus size={13} />}
              onClick={(e) =>
                actions.addTracksToPlaylist(chosenATracks(), menuAt(e), () => setSelA(new Set()))
              }
            >
              Add to playlist…
            </SelectionVerb>
            {(() => {
              const nodes = chosenA();
              const allIn = nodes.length > 0 && nodes.every(actions.nodeFavorited);
              return (
                <SelectionVerb
                  icon={<Heart size={13} fill={allIn ? "currentColor" : "none"} />}
                  onClick={() => actions.heartNodes(nodes, allIn)}
                >
                  {allIn ? "Remove from favorites" : "Add to favorites"}
                </SelectionVerb>
              );
            })()}
            <SelectionVerb
              icon={<AudioLines size={13} />}
              disabled={chosenA().every((n) => actions.unreadable(n))}
              title={chosenA().every((n) => actions.unreadable(n)) ? USB_ANALYSIS_HINT : undefined}
              data-analyze-albums
              onClick={() => {
                actions.analyzeAlbums(chosenA());
                setSelA(new Set());
              }}
            >
              Analyze audio
            </SelectionVerb>
            <span className="shrink-0 py-px text-faint tabular-nums mt-[3px] text-[11.5px]">
              {fmtCount(selATrackCount)} {selATrackCount === 1 ? "track" : "tracks"}
            </span>
          </SelectionBar>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ artists
