import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUpDown, Crosshair, LayoutGrid, List } from "lucide-react";
import type { MediaNode } from "@shared/model";
import type { LibraryShelf } from "@shared/pageLibrary";
import { genresOfAlbum, hasGenre } from "@shared/genres";
import { letterStartsOf } from "@shared/letters";
import { useStore } from "@/store";
import { cx, fmtAdded, fmtDayBucket, fmtTime, matchesFilter } from "@/lib/format";
import { FACT_SEP } from "@/lib/mediaFacts";
import { useAlbumDrOf } from "@/lib/audioAnalysis";
import {
  SHEET_HEAD_DISC,
  SHEET_HEAD_GAP,
  SHEET_HEAD_TOP,
  SHEET_WIDE_COLUMN,
} from "@/lib/pageSheet";
import { artKeyOf, artSrc } from "@/lib/artSrc";
import { useArtistPicture } from "@/lib/artistPictures";
import { fromNode } from "@/lib/mediaRef";
import { useAlbumPools } from "@/hooks/useIndexPools";
import { useLibraryGenres } from "@/lib/libraryGenres";
import { PageAwayLine } from "@/components/library/LibraryAway";
import { ScreenTitle } from "@/components/chrome/Chrome";
import { Segmented } from "@/components/controls/Segmented";
import { FilterInput } from "@/components/controls/FilterInput";
import { MediaRow } from "@/components/media/MediaRow";
import { DurationCell } from "@/components/media/DurationCell";
import { DrBadge } from "@/components/media/Waveform";
import { usePlayingMatch } from "@/components/library/usePlayingMatch";
import { useLinerSubject } from "@/components/liner/useLinerSubject";
import { useLensIndex, type LensArtist } from "@/components/library/lenses/useLensIndex";
import { genreOptionsOf, orderArtists } from "@/components/library/lenses/lensShared";
import { artistLine, AzRail } from "@/components/library/lenses/ArtistCards";
import { sortAlbums, tilesBreak, type AlbumTile } from "@/components/library/lenses/albumOrder";
import { useCardGrid, WINDOW_CARDS_ABOVE } from "@/components/library/lenses/useCardGrid";
import { CardGrid } from "@/components/library/lenses/CardGrid";
import { letterAtTop, type PressedLetter } from "@/components/library/lenses/railMarks";
import {
  choiceIn,
  openOnOutNow,
  RELEASES_LABEL,
  useNewReleases,
  useReleaseChoices,
} from "@/lib/newReleases";
import { PagePicker } from "./PagePicker";
import { CARD_GAP, CARD_PX, PageCard, PageCardWaiting } from "./PageCard";
import { PageQuiet } from "./PageQuiet";
import { PageReleases } from "./PageReleases";
import { SheetPanel } from "./SheetPanel";
import { usePhone, useUpright } from "./upright";
import { knownEnd, knownRecent } from "@shared/recentlyAdded";
import {
  keepLibraryView,
  libraryView,
  type LibraryAlbumSort,
  type LibraryArtistSort,
  type LibraryTab,
  type LibraryTrackSort,
  type ListView,
} from "./pageSettings";
import { usePageTracks, useTrackPlace } from "./usePageTracks";
import {
  artistAt,
  type LibraryPlace,
  placeOf,
  sameNode,
  takeAskedPlace,
  useAskedPlace,
} from "./libraryPlace";

/**
 * THE LIBRARY ON A SECOND SCREEN (0.18.0):
 * the window's Artists, Albums and Tracks views for a finger, opened from its own round button beside
 * Liner Notes and drawn over the page as Liner Notes is (display/PageLiner, one history between
 * them). A tap opens the album, the artist or the track in Liner Notes, where an allowed screen has Play, so
 * the Library itself starts nothing and has no hearts (decisions/0018: a tap that missed would lose one). A search
 * field narrows it as you type, an order is chosen from the window's own (those a screen has the
 * facts for), and the letters down the side jump in a name's order. What it shows comes from the
 * albums and artists the page holds (useAlbumPools, their covers noted for /api/picture), sorted and
 * folded by the window's own rules (lenses/albumOrder, useLensIndex), and the tracks from the app a
 * stretch at a time (0.20.0, display/pageTracks). Each view keeps its spot,
 * so a swipe back from an album returns to the grid where it was left, and shows as cards or as
 * rows, the page's own row with what the window's rows say of an album (its year and length, and
 * its DR where the row has room), each view's choice kept by the screen. Its last view, New
 * releases (0.19.0, display/PageReleases), reads no index: what is out and coming, whose chosen in
 * place of an order. The target beside the search scrolls to the artist, the album or the track
 * playing (0.20.0, display/libraryPlace), and Liner Notes opens it at what it shows. On a tablet its
 * covers sit in a panel as the other screens' lists do, wider than theirs (0.20.0, SheetPanel): it
 * had taken the whole width, the one screen a tap on the wash beside it didn't close.
 */

const NO_POOLS: LibraryShelf[] = [];

const ALBUM_SORT_LABEL: Record<LibraryAlbumSort, string> = {
  artist: "By artist",
  title: "By title",
  added: "Recently added",
  year: "By year",
};
const TRACK_SORT_LABEL: Record<LibraryTrackSort, string> = {
  title: "By title",
  artist: "By artist",
  album: "By album",
  year: "By year",
};
const ARTIST_SORT_LABEL: Record<LibraryArtistSort, string> = {
  name: "By name",
  added: "Recently added",
};

/** What the target says in each view, the list's words (PageList's LOCATE). */
const LOCATE: Record<Exclude<LibraryTab, "releases">, string> = {
  artists: "Scroll to the playing artist",
  albums: "Scroll to the playing album",
  tracks: "Scroll to the playing track",
};
/** A row's height (MediaRow's touch size: its 52px picture and the padding round it) and the gap
 *  between rows, as the page's list has them. */
const LINE_PX = 64;
const LINE_GAP = 6;
/** Rows at least this wide show the window's cells (the year, the DR, the length, in a line); a
 *  narrower one stacks the year over the length. */
const WIDE_LINE_PX = 520;
/** What follows the tabs in the head (the search and the order, or whose releases): beside them where
 *  there is room for all of it, the albums' genre too, else a row of its own, whichever tab and
 *  choice is showing. */
const HEAD_REST = "flex min-w-0 flex-1 basis-120 items-center justify-end gap-2";
/** The frames a landing is placed in: the rows it lands on are measured in the first. */
const LAND_FRAMES = 3;
/** What a landing leaves over the card: clear of the scroller's fade at its top. */
const LAND_ROOM = 16;
/** The longest a returning grid waits out of sight for its spot. */
const RESTORE_WAIT_MS = 600;

/** What the panel keeps while the page lives: the words typed, the albums' genre, and where each view
 *  was. */
const mem: { filter: string; genre: string | null; scroll: Record<LibraryTab, number> } = {
  filter: "",
  genre: null,
  scroll: { artists: 0, albums: 0, tracks: 0, releases: 0 },
};

export function PageLibrary(): React.JSX.Element {
  const pools = useAlbumPools();
  // a library rebuilding: the grid keeps the build it had (hooks/useIndexPools) and says so
  const updating = useStore((s) => s.mediaIndex.some((x) => x.state === "building"));
  const index = useLensIndex(pools ?? NO_POOLS);
  const [view, setView] = useState(libraryView);
  const [filter, setFilterState] = useState(mem.filter);
  const setFilter = (v: string): void => {
    mem.filter = v;
    // a new search starts at the top of what it finds
    mem.scroll = { artists: 0, albums: 0, tracks: 0, releases: 0 };
    setFilterState(v);
  };
  // THE ALBUMS OF ONE GENRE (0.20.0), the window's Genre picker: a genre in Liner Notes opens it here
  const [picked, setPicked] = useState(mem.genre);
  const pickGenre = (key: string | null): void => {
    mem.genre = key;
    mem.scroll.albums = 0;
    setPicked(key);
  };
  const known = useLibraryGenres();
  const genres = useMemo(
    () => genreOptionsOf(index.albums.map((a) => genresOfAlbum(a, known))),
    [index, known],
  );
  // (one no album is of any more, its genres read again since, narrows nothing)
  const genre = genres.find((g) => g.value === picked) ?? null;
  const genreKept = genre?.value ?? null;
  const choose = (patch: Partial<typeof view>): void => {
    const next = { ...view, ...patch };
    // A NEW ORDER STARTS AT THE TOP: kept, an order's offset landed mid-list in the next one (by
    // artist, scrolled to M, then by year: the middle of the years)
    // and so do rows from cards, or cards from rows (one's offset is another place in the other)
    if (next.albums !== view.albums || next.albumsView !== view.albumsView) mem.scroll.albums = 0;
    if (next.artists !== view.artists || next.artistsView !== view.artistsView)
      mem.scroll.artists = 0;
    if (next.tracks !== view.tracks || next.tracksView !== view.tracksView) mem.scroll.tracks = 0;
    keepLibraryView({
      libraryTab: next.tab,
      libraryReleasesBy: next.releasesBy ?? undefined,
      libraryReleasesSpan: next.releasesSpan,
      libraryAlbumsSort: next.albums,
      libraryArtistsSort: next.artists,
      libraryTracksSort: next.tracks,
      libraryAlbumsView: next.albumsView,
      libraryArtistsView: next.artistsView,
      libraryTracksView: next.tracksView,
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
  const layout: ListView =
    tab === "albums" ? view.albumsView : tab === "tracks" ? view.tracksView : view.artistsView;
  const flip = (): void => {
    const next: ListView = layout === "cards" ? "rows" : "cards";
    choose(
      tab === "albums"
        ? { albumsView: next }
        : tab === "tracks"
          ? { tracksView: next }
          : { artistsView: next },
    );
  };
  // an album row's DR, as Liner Notes reads it here (lib/audioAnalysis)
  const drOf = useAlbumDrOf();
  const openLinerNotes = useStore((s) => s.openLinerNotes);
  // the playing album's card in gold, matched once for the grid (not per card): by the copy that
  // plays, as Liner Notes decides it (useLinerSubject), since a page is never sent the queue and
  // the queue's entry is how the window tells two copies apart (by title alone both lit); by the
  // title where no copy is known
  const { isPlayingAlbum: byTitle, isCurrentTrack } = usePlayingMatch();
  const { subject, copy } = useLinerSubject();
  const playingCopy = subject?.playing ? (copy?.album ?? null) : null;
  const isPlayingAlbum = (node: MediaNode): boolean =>
    playingCopy ? sameNode(node, playingCopy) : byTitle(node);

  const playingTrack = subject?.playing ? (copy?.tracks[copy.at] ?? null) : null;
  const isPlayingTrack = (node: MediaNode): boolean =>
    playingTrack ? sameNode(node, playingTrack) : isCurrentTrack(node);
  const tracks = usePageTracks(filter, view.tracks, tab === "tracks");

  // ONLY THE SHOWN TAB IS WORKED OUT, and EVERY ALBUM ITS OWN CARD: a box set's volumes folded
  // into one card opened the first, and a page has no set line to reach the rest
  const tiles = useMemo<AlbumTile[]>(
    () =>
      tab !== "albums"
        ? []
        : sortAlbums(
            index.albums.filter(
              (a) =>
                (!genreKept || hasGenre(genresOfAlbum(a, known), genreKept)) &&
                (!filter || matchesFilter(filter, [a.title, a.artist, a.year])),
            ),
            view.albums,
          ).map((node) => ({ node })),
    [tab, index, filter, genreKept, known, view.albums],
  );
  const badged = useMemo(() => tiles.some((t) => index.copyBadge(t.node) != null), [tiles, index]);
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

  // WHAT PLAYS, IN THIS VIEW: the artist's card in gold as the album's and the track's are, and what
  // the target scrolls to; none where the library hasn't got it
  const playingArtist = useMemo(() => {
    const place = subject?.playing ? placeOf("artist", subject, copy) : null;
    if (place?.tab !== "artists") return null;
    const listed = index.artists.filter((a) => a.albums.length > 0);
    return listed[artistAt(listed, place.keys)]?.key ?? null;
  }, [subject, copy, index]);
  const playingPlace: LibraryPlace | null =
    tab === "artists"
      ? playingArtist
        ? { tab: "artists", keys: [playingArtist] }
        : null
      : tab === "albums"
        ? playingCopy && { tab: "albums", node: playingCopy }
        : tab === "tracks"
          ? playingTrack && { tab: "tracks", node: playingTrack }
          : null;
  // WHERE IT HAS BEEN ASKED TO SCROLL (the target; Liner Notes, which opens it at what it shows): in
  // that place's view, among everything (words typed and a genre are cleared), once the list is in
  const [landing, setLanding] = useState<LibraryPlace | null>(null);
  const landed = useCallback(() => setLanding(null), []);
  const goTo = (place: LibraryPlace): void => {
    if (filter) setFilter("");
    if (place.tab === "albums" && picked) pickGenre(null);
    if (tab !== place.tab) {
      // the view opens at the place, not at its own old spot first
      mem.scroll[place.tab] = 0;
      choose({ tab: place.tab });
    }
    setLanding(place);
  };
  const goToGenre = (key: string): void => {
    if (filter) setFilter("");
    landed();
    pickGenre(key);
    if (tab !== "albums") choose({ tab: "albums" });
  };
  const go = useRef({ goTo, goToGenre });
  useLayoutEffect(() => {
    go.current = { goTo, goToGenre };
  });
  const askedPlace = useAskedPlace();
  useLayoutEffect(() => {
    if (!askedPlace) return;
    takeAskedPlace();
    if ("genre" in askedPlace) go.current.goToGenre(askedPlace.genre);
    else go.current.goTo(askedPlace);
  }, [askedPlace]);
  const trackPlace = useTrackPlace(landing?.tab === "tracks" ? landing.node : null, view.tracks);

  // each letter's first card, in a name's order only (another order's letters mean nothing)
  const letterStarts = useMemo(() => {
    if (tab === "tracks") return tracks.held?.letters ?? null;
    const byName =
      tab === "albums"
        ? view.albums === "artist" || view.albums === "title"
          ? tiles.map((t) => (view.albums === "artist" ? (t.node.artist ?? "") : t.node.title))
          : null
        : view.artists === "name"
          ? artists.map((a) => a.name)
          : null;
    return byName && letterStartsOf(byName);
  }, [tab, tiles, artists, view.albums, view.artists, tracks.held]);

  const count =
    tab === "albums" ? tiles.length : tab === "tracks" ? (tracks.held?.total ?? 0) : artists.length;
  const total =
    tab === "albums"
      ? index.albums.length
      : tab === "tracks"
        ? (tracks.held?.all ?? 0)
        : index.artists.length;
  // RECENTLY ADDED'S KNOWN PART ENDS HERE (lenses/SortBreak, the window's own): a heading before
  // the rest, by title or by name
  const breakAt = useMemo(
    () =>
      tab === "albums"
        ? view.albums === "added"
          ? (tilesBreak(tiles, "added", false)?.at ?? null)
          : null
        : tab === "artists" && view.artists === "added"
          ? knownEnd(artists, (a) => a.albums.some(knownRecent))
          : null,
    [tab, tiles, artists, view.albums, view.artists],
  );
  const labels: Record<string, string> =
    tab === "albums" ? ALBUM_SORT_LABEL : tab === "tracks" ? TRACK_SORT_LABEL : ARTIST_SORT_LABEL;
  const sorts = Object.entries(labels).map(([value, label]) => ({ value, label }));
  const sortValue = tab === "albums" ? view.albums : tab === "tracks" ? view.tracks : view.artists;
  // the list its order and its words are of: a new order's stands under its own key once it is in
  const shownSort = tab === "tracks" ? (tracks.held?.order ?? sortValue) : sortValue;
  const shownWords = tab === "tracks" ? (tracks.held?.find ?? filter) : filter;
  const reading =
    pools == null ||
    (updating && index.albums.length === 0) ||
    (tab === "tracks" && tracks.held == null);
  /** The asked place in the list as it stands: null while there is none or it isn't known yet. */
  const landAt =
    landing?.tab !== tab || reading || shownWords !== "" || shownSort !== sortValue
      ? null
      : landing.tab === "artists"
        ? artistAt(artists, landing.keys)
        : landing.tab === "albums"
          ? tiles.findIndex((t) => sameNode(t.node, landing.node))
          : trackPlace;
  // not in the library after all: nowhere to go
  useEffect(() => {
    if (landAt != null && landAt < 0) landed();
  }, [landAt, landed]);

  // the genre, a filter's pill as Radio's are, beside the search. An upright phone, whose rows are
  // full, has it only while one is chosen (from Liner Notes), in a row of its own under them
  const upright = useUpright();
  const genrePill = tab === "albums" && genres.length > 1 && (
    <div className="min-w-0 max-w-44">
      <PagePicker
        options={genres}
        value={genreKept}
        label={genre?.label ?? "Genre"}
        listLabel="Genre"
        chevron
        lit={genre != null}
        clearLabel="All genres"
        onClear={() => pickGenre(null)}
        attrs={{ "data-page-library-genre": genreKept ?? "" }}
        listAttrs={{ "data-page-library-genres": "" }}
        onChange={pickGenre}
      />
    </div>
  );

  return (
    <div data-page-library className="relative flex h-full min-h-0 flex-col">
      {/* level with the close at the top right, spaced as every head on the page (lib/pageSheet) */}
      <header
        className={cx(
          "flex flex-wrap items-center pb-4",
          SHEET_WIDE_COLUMN,
          SHEET_HEAD_GAP,
          SHEET_HEAD_TOP,
        )}
      >
        <ScreenTitle>Library</ScreenTitle>
        <Segmented<LibraryTab>
          // as wide as their words with New releases among them: four of its width are wider than a
          // phone. There they share the head's width, close enough to fit the narrowest
          className="w-fit max-[600px]:w-full max-[600px]:[&>button]:flex-auto max-[600px]:[&>button]:px-2"
          even={!releasesOn}
          size="touch"
          value={tab}
          onChange={(t) => {
            // New releases opens on what is out, as the window's does
            if (t !== tab) openOnOutNow();
            landed();
            choose({ tab: t });
          }}
          options={[
            { value: "artists", label: "Artists" },
            { value: "albums", label: "Albums" },
            { value: "tracks", label: "Tracks" },
            ...(releasesOn ? [{ value: "releases" as const, label: "New releases" }] : []),
          ]}
        />
        {tab === "releases" ? (
          // whose they are, where a search and an order would be; a screen shown the popular ones
          // alone has no choice to make
          offered.length > 1 && (
            <div className={HEAD_REST}>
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
          <div className={HEAD_REST}>
            <div className="min-w-0 flex-1 max-w-80" data-page-library-search>
              <FilterInput
                size="touch"
                fill
                placeholder="Search the library"
                value={filter}
                onChange={setFilter}
                shown={count}
                total={total}
              />
            </div>
            {!upright && genrePill}
            {/* the target, the list's own (display/PageList): dimmed, keeping its place, while
                nothing of the library's plays */}
            <button
              type="button"
              data-page-library-locate={tab}
              aria-label={LOCATE[tab]}
              disabled={!playingPlace}
              onClick={() => playingPlace && goTo(playingPlace)}
              className={SHEET_HEAD_DISC}
            >
              <Crosshair size={18} />
            </button>
            {/* rows or cards, the button showing the other (the list's own, display/PageList) */}
            <button
              type="button"
              data-page-library-view={layout}
              aria-label={layout === "cards" ? "View as rows" : "View as cards"}
              onClick={flip}
              className={SHEET_HEAD_DISC}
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
                  : tab === "tracks"
                    ? choose({ tracks: v as LibraryTrackSort })
                    : choose({ artists: v as LibraryArtistSort })
              }
            />
          </div>
        )}
        {upright && genre && genrePill}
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
      {tab !== "releases" && pools != null && (
        <PageAwayLine shelves={pools} className="pl-[var(--sheet-side)] pr-8 max-sm:pr-4" />
      )}
      {/* what the view holds, in the wide panel (a phone's whole screen) */}
      <SheetPanel wide attrs={{ "data-page-library-panel": "" }}>
        {tab === "releases" ? (
          <PageReleases
            {...releases}
            span={view.releasesSpan}
            onSpan={(releasesSpan) => choose({ releasesSpan })}
          />
        ) : reading ? (
          <PageQuiet>Reading your library</PageQuiet>
        ) : index.albums.length === 0 ? (
          <PageQuiet>Your albums show here once TastyTunes has read a library.</PageQuiet>
        ) : count === 0 ? (
          <PageQuiet>Nothing matches “{shownWords}”.</PageQuiet>
        ) : (
          <Grid
            // a new view or order starts at its own spot, measured afresh; a letter typed keeps the
            // grid and its cards' pictures, the scroller back at the top
            key={`${tab}|${shownSort}|${layout}`}
            top={`${genreKept ?? ""}|${shownWords}`}
            tab={tab}
            lines={layout === "rows"}
            count={count}
            letterStarts={letterStarts}
            breakAt={breakAt}
            landing={landing?.tab === tab}
            landAt={landAt}
            onLanded={landed}
            render={(i, wide) =>
              tab === "albums" ? (
                layout === "rows" ? (
                  <AlbumLine
                    key={tiles[i].node.id + (tiles[i].node.serverUdn ?? "")}
                    tile={tiles[i]}
                    badge={index.copyBadge(tiles[i].node)}
                    playing={isPlayingAlbum(tiles[i].node)}
                    added={view.albums === "added"}
                    length={tiles[i].node.copy?.secs ?? null}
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
                    badged={badged}
                    playing={isPlayingAlbum(tiles[i].node)}
                    added={view.albums === "added"}
                    onOpen={() => openLinerNotes({ album: tiles[i].node })}
                  />
                )
              ) : tab === "tracks" ? (
                <TrackAt
                  key={i}
                  place={i}
                  node={tracks.at(i)}
                  need={tracks.need}
                  rows={layout === "rows"}
                  wide={wide}
                  isPlaying={isPlayingTrack}
                  onOpen={(node) => openLinerNotes({ track: fromNode(node) })}
                />
              ) : layout === "rows" ? (
                <ArtistLine
                  key={artists[i].key}
                  artist={artists[i]}
                  playing={artists[i].key === playingArtist}
                  onOpen={() => openLinerNotes({ artist: artists[i].name })}
                />
              ) : (
                <ArtistCard
                  key={artists[i].key}
                  artist={artists[i]}
                  playing={artists[i].key === playingArtist}
                  onOpen={() => openLinerNotes({ artist: artists[i].name })}
                />
              )
            }
          />
        )}
      </SheetPanel>
    </div>
  );
}

/** The cards (or the rows) in their scroller, windowed past the lenses' threshold and drawn as
 *  the window's are (useCardGrid, CardGrid), the spot kept as it scrolls, and the letters at its
 *  right edge. */
function Grid({
  tab,
  top,
  lines,
  count,
  letterStarts,
  breakAt,
  landing,
  landAt,
  onLanded,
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
  /** The grid has been asked to scroll to a card (libraryPlace): which, once it is known, and what
   *  to call when it is there. */
  landing: boolean;
  landAt: number | null;
  onLanded(): void;
  /** Item `i`; `wide`, a row with room for the window's cells. */
  render(i: number, wide: boolean): React.JSX.Element;
}): React.JSX.Element {
  const phone = usePhone();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  // the letter last pressed on the rail, lit while the grid stands where it landed (letterAtTop)
  const pressed = useRef<PressedLetter | null>(null);
  const shownTop = useRef(top);
  useEffect(() => {
    if (shownTop.current === top) return;
    shownTop.current = top;
    pressed.current = null;
    scrollRef.current?.scrollTo({ top: 0 });
  }, [top]);
  // BACK AT ITS SPOT, NOT THE TOP FIRST: a grid returned to holds its cards out of sight until the
  // scroller reaches where it was left (useCardGrid lands it a few frames in), or a moment passes
  const [target] = useState(() => mem.scroll[tab]);
  const [landed, setLanded] = useState(target <= 0 && !landing);
  useEffect(() => {
    if (landed) return;
    const t = setTimeout(() => setLanded(true), RESTORE_WAIT_MS);
    return () => clearTimeout(t);
  }, [landed]);
  const grid = useCardGrid({
    scrollRef,
    count,
    breakAt,
    cardSize: CARD_PX,
    cardGap: lines ? LINE_GAP : CARD_GAP,
    fillRows: true,
    windowed: count > WINDOW_CARDS_ABOVE,
    restoreTop: mem.scroll[tab],
    lineHeight: lines ? LINE_PX : undefined,
  });
  const { bodyRef, width } = grid;
  const wide = lines && width >= WIDE_LINE_PX;
  // SCROLLED TO THE CARD ASKED FOR, once its columns are measured, and again as the rows it lands on
  // are; the geometry read at that moment, never a reason to land again
  const topOf = useRef(grid.topOf);
  useLayoutEffect(() => {
    topOf.current = grid.topOf;
  });
  const placed = width > 0;
  useEffect(() => {
    if (landAt == null || landAt < 0 || !placed) return;
    let frames = 0;
    let raf = requestAnimationFrame(function land() {
      scrollRef.current?.scrollTo({ top: Math.max(0, (topOf.current(landAt) ?? 0) - LAND_ROOM) });
      if (++frames < LAND_FRAMES) {
        raf = requestAnimationFrame(land);
        return;
      }
      setLanded(true);
      onLanded();
    });
    return () => cancelAnimationFrame(raf);
  }, [landAt, placed, onLanded]);
  // THE LETTER THE TOP IS AT, lit on the rail as the grid scrolls
  const [current, setCurrent] = useState<string | null>(null);
  const placeLetter = (): void => {
    if (letterStarts) setCurrent(letterAtTop(letterStarts, grid.cardAtTop(), pressed.current));
  };
  // and where it lands as it opens (its spot restored, its width measured)
  useEffect(() => {
    placeLetter();
  });
  const jump = (letter: string): void => {
    const at = letterStarts?.get(letter);
    if (at == null) return;
    grid.jumpTo(at);
    pressed.current = { letter, top: grid.cardAtTop() };
    placeLetter();
  };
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
          "fade-edges h-full overflow-y-auto overscroll-contain [--fade-bottom:16px]",
          // inside its panel, the letters' room at the right (28px, 4 from the edge, 8 clear of the covers); a phone's
          // grid, with no panel, from the screen's own margin
          phone
            ? "pt-2 pb-[calc(env(safe-area-inset-bottom,0px)+2rem)] pl-[var(--sheet-side)] [--fade-top-solid:8px]"
            : // the fade short, a letter's jump putting its row right at the top
              "py-5 pl-4 [--fade-top-solid:8px]",
          letterStarts
            ? phone
              ? "pr-12 max-sm:pr-9"
              : "pr-10"
            : phone
              ? "pr-8 max-sm:pr-4"
              : "pr-4",
        )}
      >
        <div ref={bodyRef}>
          <CardGrid
            layout={grid}
            // no order of the tracks has a known part to head (breakAt)
            heading={tab === "tracks" ? undefined : { of: tab }}
            item={(i) => render(i, wide)}
          />
        </div>
      </div>
      {letterStarts && (
        <AzRail
          touch
          current={current}
          letters={[...letterStarts.keys()]}
          onJump={jump}
          className={cx(
            "absolute flex flex-col items-center justify-center select-none max-sm:right-1.5",
            phone
              ? "top-2 bottom-[calc(env(safe-area-inset-bottom,0px)+1rem)] right-2"
              : "inset-y-3 right-1",
          )}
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
  badged,
  playing,
  added,
  onOpen,
}: {
  tile: AlbumTile;
  /** Which copy it is, where the library holds another. */
  badge?: string;
  /** Some card of the grid says which copy it is, so each keeps the line (PageCard). */
  badged: boolean;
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
    <PageCard
      attrs={{ "data-page-library-card": "" }}
      src={artSrc(node.artUrl, 240, artKeyOf(node))}
      // a copy's cover gone (the streamer's drive renumbers its pictures across a standby): the
      // same album's from another library, else the archive's, as the window's cards
      fallbackArt={{ artist: node.albumArtist ?? node.artist, album: node.title }}
      playing={playing}
      title={set ? set.base : node.title}
      line={line}
      foot={badge ?? (badged ? "" : undefined)}
      footAttrs={{ "data-page-library-copy": "" }}
      onOpen={onOpen}
    />
  );
}

/** An artist's card: their picture as the window picks it (lib/artistPictures), round, their
 *  name and how many albums under it, the name in gold while they play. */
function ArtistCard({
  artist,
  playing,
  onOpen,
}: {
  artist: LensArtist;
  playing: boolean;
  onOpen(): void;
}): React.JSX.Element {
  const picture = useArtistPicture(artist.name) ?? artist.artUrl;
  return (
    <PageCard
      attrs={{ "data-page-library-card": "" }}
      src={artSrc(picture, 240)}
      round
      playing={playing}
      title={artist.name}
      foot={artistLine(artist)}
      onOpen={onOpen}
    />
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

/** How long a place stands in view before its stretch is asked for: a flick through a long list
 *  passes hundreds. */
const NEED_MS = 90;

/** The track at a place in the list; until its stretch is in, the row or the card's own shape, which
 *  asks for it. */
function TrackAt({
  place,
  node,
  need,
  rows,
  wide,
  isPlaying,
  onOpen,
}: {
  place: number;
  node: MediaNode | null;
  need(place: number): Promise<void>;
  rows: boolean;
  wide: boolean;
  isPlaying(node: MediaNode): boolean;
  onOpen(node: MediaNode): void;
}): React.JSX.Element {
  const missing = node == null;
  useEffect(() => {
    if (!missing) return;
    let t: ReturnType<typeof setTimeout>;
    let gone = false;
    const ask = (): void => {
      need(place).catch(() => {
        if (!gone) t = setTimeout(ask, 3_000);
      });
    };
    t = setTimeout(ask, NEED_MS);
    return () => {
      gone = true;
      clearTimeout(t);
    };
  }, [missing, need, place]);
  if (!node)
    return rows ? (
      <div
        data-page-library-waiting
        style={{ height: LINE_PX }}
        className="rounded-xl bg-panel/40 ring-1 ring-edge"
      />
    ) : (
      <PageCardWaiting attrs={{ "data-page-library-waiting": "" }} />
    );
  const names = [node.artist, node.album].filter(Boolean).join(FACT_SEP);
  return rows ? (
    <MediaRow
      touch
      attrs={{ "data-page-library-line": "" }}
      title={node.title}
      subtitle={names || undefined}
      kind="track"
      artUrl={node.artUrl}
      fallbackArt={{ artist: node.albumArtist ?? node.artist, album: node.album }}
      playing={isPlaying(node)}
      meta={
        <span className="flex items-center gap-3 font-mono">
          {wide && <span className="min-w-9 text-right">{node.year ?? ""}</span>}
          <DurationCell secs={node.durationSecs} wide />
        </span>
      }
      onClick={() => onOpen(node)}
    />
  ) : (
    <PageCard
      attrs={{ "data-page-library-card": "" }}
      src={artSrc(node.artUrl, 240, artKeyOf(node))}
      fallbackArt={{ artist: node.albumArtist ?? node.artist, album: node.album }}
      playing={isPlaying(node)}
      title={node.title}
      // a track that names neither keeps the room, as tall as the rest (PageCard)
      line={node.artist ?? ""}
      foot={node.album ?? ""}
      onOpen={() => onOpen(node)}
    />
  );
}

/** An artist as a row: their picture as the window picks it (MediaRow's artistName, through
 *  lib/artistPictures), their name and how many albums. */
function ArtistLine({
  artist,
  playing,
  onOpen,
}: {
  artist: LensArtist;
  playing: boolean;
  onOpen(): void;
}): React.JSX.Element {
  return (
    <MediaRow
      touch
      attrs={{ "data-page-library-line": "" }}
      title={artist.name}
      subtitle={artistLine(artist)}
      kind="artist"
      artistName={artist.name}
      artUrl={artist.artUrl}
      playing={playing}
      onClick={onOpen}
    />
  );
}
