import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import {
  FACT_SEP,
  playKey,
  recentMatchesPlayState,
  type RadioStation,
  type RecentTrack,
} from "@shared/model";
import { tt } from "@/api";
import { type LinerHold, useStore } from "@/store";
import { useWhenBack } from "@/hooks/useWhenBack";
import { cx, fmtClock, fmtDayBucket, fmtRelative, matchesFilter } from "@/lib/format";
import { useLibraryFound } from "@/lib/libraryFound";
import { useArtistPicture } from "@/lib/artistPictures";
import { fromNode, fromRecent } from "@/lib/mediaRef";
import { SHEET_HEAD_COLUMN, SHEET_HEAD_GAP, SHEET_HEAD_TOP } from "@/lib/pageSheet";
import { RADIO_DEBOUNCE_MS } from "@/lib/radio";
import { buildBlocks, byDay, songText, type RecentBlock } from "@/lib/recentBlocks";
import { GROUP_CAP, SEARCH_CATEGORIES } from "@/lib/searchGroups";
import { ScreenTitle } from "@/components/chrome/Chrome";
import { FilterInput } from "@/components/controls/FilterInput";
import { heldLine } from "@/components/library/lenses/ArtistCards";
import { MoreLine } from "@/components/liner/MoreLine";
import { MediaRow } from "@/components/media/MediaRow";
import { useControl } from "./control";
import { useLocked } from "./controlSettings";
import { SheetPanel } from "./SheetPanel";
import {
  FavoriteLine,
  PlaylistLine,
  PresetLine,
  STATION_REFUSED,
  StationLine,
  useFavoriteTap,
  usePlaylistTap,
  usePresetTap,
  useStationTap,
} from "./pageRows";
import { PANEL_BODY } from "./PageTabs";
import { SearchPlace } from "./searchPlace";
import { usePageRecents } from "./usePageRecents";

/**
 * SEARCH ON A SECOND SCREEN (0.20.0): one field for everything this screen can open or play, over the
 * page as Radio is (display/PageLiner, one history) and in its column. The library's artists, albums
 * and tracks open in Liner Notes; the playlists, presets, favorites and stations play with a tap, as
 * in the list and Radio, each only where this screen has it (display/pageRows, one home for their
 * rows). With nothing typed it shows what was played lately, the window's Recent list, where the app
 * lets this screen have the plays. A view of the app, never a way to change it (decisions/0018).
 */

/** What the panel keeps while the page lives (display/searchPlace). */
const place = new SearchPlace();

/** Whether a part of the list stands open, kept with its place, for the words it was opened under:
 *  other words find it closed, their rows drawn over the last ones' (keyed by the words, every
 *  picture went black at each letter). */
function useKeptOpen(id: string, words = ""): [boolean, () => void] {
  const [kept, setKept] = useState(() => ({ words, open: place.isOpen(id) }));
  const open = kept.words === words && kept.open;
  const toggle = (): void => {
    place.setOpen(id, !open);
    setKept({ words, open: !open });
  };
  return [open, toggle];
}

/** How many of each of the library's kinds are asked for: past the first few, "Show more". */
const FOUND_MAX = 30;

export function PageSearch(): React.JSX.Element {
  const [query, setQueryState] = useState(place.query);
  const words = query.trim();
  const scroller = useRef<HTMLDivElement | null>(null);
  const setQuery = (q: string): void => {
    place.type(q);
    if (scroller.current) scroller.current.scrollTop = 0;
    setQueryState(q);
  };
  return (
    <div data-page-search className="relative flex h-full min-h-0 flex-col">
      <header
        className={cx(
          "flex flex-wrap items-center pb-3",
          SHEET_HEAD_GAP,
          SHEET_HEAD_COLUMN,
          SHEET_HEAD_TOP,
        )}
      >
        <ScreenTitle>Search</ScreenTitle>
        <div className="flex min-w-0 flex-1 basis-60">
          <div className="min-w-0 flex-1" data-page-search-field>
            <FilterInput
              size="touch"
              fill
              counted={false}
              placeholder="Search everything"
              value={query}
              onChange={setQuery}
              shown={0}
              total={0}
            />
          </div>
        </div>
      </header>
      <SheetPanel attrs={{ "data-page-search-panel": "" }}>
        <Body scroller={scroller}>{words ? <Found words={words} /> : <Recent />}</Body>
      </SheetPanel>
    </div>
  );
}

/** The panel's body, back where it was left once what it held is drawn again. */
function Body({
  scroller,
  children,
}: {
  scroller: React.RefObject<HTMLDivElement | null>;
  children: React.ReactNode;
}): React.JSX.Element {
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    place.comeBack();
    const put = (): void => place.put(el);
    const seen = new MutationObserver(put);
    seen.observe(el, { childList: true, subtree: true });
    const taken = (): void => place.take();
    el.addEventListener("pointerdown", taken);
    put();
    return () => {
      seen.disconnect();
      el.removeEventListener("pointerdown", taken);
    };
  }, [scroller]);
  return (
    <div
      ref={scroller}
      data-page-search-list
      onScroll={(e) => place.scrolled(e.currentTarget.scrollTop)}
      className={cx(PANEL_BODY, "flex-1")}
    >
      {children}
    </div>
  );
}

/** What the panel says in place of rows, centered in it. */
function Quiet({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div
      data-page-search-quiet
      className="grid h-full place-items-center px-6 text-center text-[15px] text-dim"
    >
      <span>{children}</span>
    </div>
  );
}

/** A group's name over its rows. */
function Heading({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <div className="microlabel px-1 pb-2 text-dim">{children}</div>;
}

/** One kind of what was found: its name, its first few rows, the rest at "Show more". */
function Group<T>({
  id,
  words,
  label,
  rows,
  draw,
  busy = false,
  note = null,
}: {
  id: string;
  /** The words it was found by. */
  words: string;
  label: string;
  rows: readonly T[];
  draw(row: T): React.ReactNode;
  /** Asked again for these words, the last ones' rows standing until the answer. */
  busy?: boolean;
  /** A line under the name: the stations on their way, or why there are none. */
  note?: string | null;
}): React.JSX.Element | null {
  const [all, toggle] = useKeptOpen(id, words);
  if (rows.length === 0 && !note) return null;
  const rest = rows.length - GROUP_CAP;
  return (
    <section data-page-search-group={id} className="pb-5 last:pb-0">
      <Heading>
        {label}
        {busy && <span className="ml-2 motion-safe:animate-pulse">searching…</span>}
      </Heading>
      {note && (
        <div role="status" className="px-1 pb-2 text-[14px] text-dim">
          {note}
        </div>
      )}
      <div className="space-y-1.5">{(all ? rows : rows.slice(0, GROUP_CAP)).map(draw)}</div>
      {rest > 0 && (
        <div className="px-1 pt-1">
          <MoreLine open={all} onToggle={toggle} more={`Show ${rest} more`} />
        </div>
      )}
    </section>
  );
}

const NO_ROWS: never[] = [];

/** The stations the directory has for `words`, asked once the typing pauses as Radio's search is.
 *  While they are on their way the last words' stand (null before any), as the window's do. */
function useStations(
  words: string,
  on: boolean,
): { stations: RadioStation[] | null; asking: boolean; unreached: boolean } {
  const [got, setGot] = useState<{ words: string; stations: RadioStation[] | null } | null>(null);
  useEffect(() => {
    if (!on) return;
    let stale = false;
    const t = setTimeout(() => {
      tt.radioSearch(words).then(
        (stations) => {
          if (!stale) setGot({ words, stations });
        },
        () => {
          if (!stale) setGot({ words, stations: null });
        },
      );
    }, RADIO_DEBOUNCE_MS);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [words, on]);
  const unreached = on && got?.words === words && got.stations == null;
  // while it says the directory couldn't be read it goes on asking (lib/backAgain)
  useWhenBack("stations", unreached, () => {
    tt.radioSearch(words).then(
      (stations) => setGot((g) => (g?.words === words ? { words, stations } : g)),
      () => {},
    );
  });
  if (!on) return { stations: NO_ROWS, asking: false, unreached: false };
  if (got?.words !== words)
    return { stations: got?.stations ?? null, asking: true, unreached: false };
  return { stations: got.stations ?? NO_ROWS, asking: false, unreached };
}

/** WHAT THE WORDS FIND, a kind at a time: the library's first, then what the app keeps, then the
 *  directory's stations, which come last as the only ones asked outside the app. */
function Found({ words }: { words: string }): React.JSX.Element {
  const openLinerNotes = useStore((s) => s.openLinerNotes);
  const control = useControl();
  const [locked] = useLocked();
  const { found: library, of } = useLibraryFound(words, FOUND_MAX);
  const presets = (!locked && control.presets) || NO_ROWS;
  const favorites = (!locked && control.favorites) || NO_ROWS;
  const playlists = (!locked && control.playlists) || NO_ROWS;
  const preset = usePresetTap(presets);
  const favorite = useFavoriteTap(favorites);
  const playlist = usePlaylistTap(playlists);
  const station = useStationTap();
  const { stations, asking, unreached } = useStations(words, control.radio === true && !locked);
  const foundPlaylists = playlists.filter((p) => matchesFilter(words, [p.name]));
  const foundPresets = presets.filter((p) => matchesFilter(words, [p.name]));
  const foundFavorites = favorites.filter((f) => matchesFilter(words, [f.title, f.detail]));
  const open = (hold: LinerHold): void => openLinerNotes(hold);
  const any =
    (library?.artists.length ?? 0) +
      (library?.albums.length ?? 0) +
      (library?.tracks.length ?? 0) +
      foundPlaylists.length +
      foundPresets.length +
      foundFavorites.length +
      (stations?.length ?? 0) >
    0;
  if (!any && library && of === words.trim() && !asking && !unreached)
    return <Quiet>Nothing found for “{words}”.</Quiet>;
  return (
    <div data-page-search-found>
      <Group
        words={words}
        id="artists"
        label="Artists"
        rows={library?.artists ?? NO_ROWS}
        draw={(a) => (
          <ArtistLine
            key={a.key}
            name={a.name}
            art={a.artUrl}
            line={heldLine(a.albums, a.tracks)}
            onOpen={() => open({ artist: a.name })}
          />
        )}
      />
      <Group
        words={words}
        id="albums"
        label="Albums"
        rows={library?.albums ?? NO_ROWS}
        draw={(a) => (
          <MediaRow
            key={`${a.serverUdn ?? ""}|${a.id}`}
            touch
            attrs={{ "data-page-search-row": "album" }}
            title={a.title}
            subtitle={[a.artist, a.year?.slice(0, 4)].filter(Boolean).join(FACT_SEP) || undefined}
            kind="album"
            artUrl={a.artUrl}
            fallbackArt={{ artist: a.artist, album: a.title }}
            onClick={() => open({ album: a })}
          />
        )}
      />
      <Group
        words={words}
        id="tracks"
        label="Tracks"
        rows={library?.tracks ?? NO_ROWS}
        draw={(t) => (
          <MediaRow
            key={`${t.serverUdn ?? ""}|${t.id}`}
            touch
            attrs={{ "data-page-search-row": "track" }}
            title={t.title}
            subtitle={[t.artist, t.album].filter(Boolean).join(FACT_SEP) || undefined}
            kind="track"
            artUrl={t.artUrl}
            fallbackArt={{ artist: t.albumArtist ?? t.artist, album: t.album }}
            duration={t.durationSecs ?? null}
            onClick={() => open({ track: fromNode(t) })}
          />
        )}
      />
      <Group
        words={words}
        id="playlists"
        label={SEARCH_CATEGORIES.playlists.label}
        rows={foundPlaylists}
        draw={(p) => (
          <PlaylistLine
            key={p.id}
            row={p}
            loadingId={playlist.loadingId}
            onPlay={playlist.play}
            onStop={playlist.stop}
          />
        )}
      />
      <Group
        words={words}
        id="presets"
        label={SEARCH_CATEGORIES.presets.label}
        rows={foundPresets}
        draw={(p) => (
          <PresetLine key={p.id} row={p} tuning={preset.tuning === p.id} onPlay={preset.play} />
        )}
      />
      <Group
        words={words}
        id="favorites"
        label={SEARCH_CATEGORIES.favorites.label}
        rows={foundFavorites}
        draw={(f) => (
          <FavoriteLine
            key={f.key}
            row={f}
            tuning={favorite.tuning === f.key}
            onPlay={favorite.play}
          />
        )}
      />
      <Group
        words={words}
        id="radio"
        label={SEARCH_CATEGORIES.radio.label}
        rows={stations ?? NO_ROWS}
        busy={asking && (stations?.length ?? 0) > 0}
        note={
          station.refused
            ? STATION_REFUSED
            : unreached
              ? "TastyTunes couldn't reach the station directory."
              : asking && !stations?.length
                ? "Finding stations"
                : null
        }
        draw={(st) => <StationLine key={st.uuid} station={st} tap={station} />}
      />
    </div>
  );
}

function ArtistLine({
  name,
  art,
  line,
  onOpen,
}: {
  name: string;
  art: string | null | undefined;
  line: string;
  onOpen(): void;
}): React.JSX.Element {
  const picture = useArtistPicture(name) ?? art;
  return (
    <MediaRow
      touch
      attrs={{ "data-page-search-row": "artist" }}
      title={name}
      subtitle={line}
      kind="artist"
      artUrl={picture}
      onClick={onOpen}
    />
  );
}

/** How often "5 min ago" is worked out again. */
const TICK_MS = 30_000;

/** WHAT WAS PLAYED LATELY, under the days: the window's Recent list, its sessions as one row that
 *  opens to its songs. A track opens in Liner Notes. */
function Recent(): React.JSX.Element {
  const recents = usePageRecents();
  const allowed = useControl().state === "allowed";
  const playState = useStore((s) => s.playState);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(t);
  }, []);
  const blocks = useMemo(() => buildBlocks(recents ?? []), [recents]);
  if (blocks.length === 0)
    return (
      <Quiet>
        {allowed
          ? "Search for artists, albums, tracks, playlists, presets, favorites and stations."
          : "Search for artists, albums and tracks."}
      </Quiet>
    );
  const state = playState?.state;
  const live =
    (state === "play" || state === "buffering" || state === "pause") &&
    recentMatchesPlayState(blocks[0].entries[0], playState);
  return (
    <div data-page-search-recent>
      {byDay(blocks, now).map((day) => (
        <section key={day.label} className="pb-5 last:pb-0">
          <Heading>{day.label}</Heading>
          <div className="space-y-1.5">
            {day.blocks.map((b) => {
              const playing = live && b === blocks[0];
              return b.session != null ? (
                <SessionLine key={b.id} block={b} now={now} playing={playing} />
              ) : (
                <PlayLine key={b.id} entry={b.entries[0]} now={now} playing={playing} />
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

/** A play: the track, opened in Liner Notes; a station's song, which has no names to open, only
 *  says what it was. */
function PlayLine({
  entry: e,
  now,
  playing = false,
}: {
  entry: RecentTrack;
  now: number;
  playing?: boolean;
}): React.JSX.Element {
  const openLinerNotes = useStore((s) => s.openLinerNotes);
  const ref = fromRecent(e);
  return (
    <MediaRow
      touch
      attrs={{ "data-page-recent-row": ref ? "track" : "song" }}
      title={e.title ?? e.station ?? "—"}
      subtitle={[e.artist, e.album].filter(Boolean).join(FACT_SEP) || undefined}
      kind={e.isRadio ? "station" : "track"}
      artUrl={e.artUrl}
      artKey={e.isRadio ? null : playKey(e.title, e.artist, e.album)}
      playing={playing}
      meta={<When at={e.at} now={now} playing={playing} />}
      onClick={ref ? () => openLinerNotes({ track: ref }) : undefined}
    />
  );
}

/** A station or AirPlay's songs, one row that opens to them. */
function SessionLine({
  block,
  now,
  playing,
}: {
  block: RecentBlock;
  now: number;
  playing: boolean;
}): React.JSX.Element {
  const [open, toggle] = useKeptOpen(block.id);
  const head = block.entries[0];
  const songs = block.entries.filter((e) => e.title != null);
  const name = head.isRadio ? (head.station ?? head.source) : (head.source ?? head.station);
  const latest = songText(songs[0] ?? head);
  return (
    <div data-page-recent-session={open ? "open" : "closed"}>
      <MediaRow
        touch
        attrs={{ "data-page-recent-row": "session" }}
        title={name ?? "—"}
        subtitle={
          songs.length > 1 ? `${latest}${FACT_SEP}${songs.length} songs` : (latest ?? undefined)
        }
        kind={head.isRadio ? "station" : "track"}
        artUrl={head.artUrl}
        artKey={head.isRadio ? null : playKey(head.title, head.artist, head.album)}
        playing={playing}
        meta={
          <span className="flex items-center gap-1.5">
            <When at={head.at} now={now} playing={playing} />
            {songs.length > 0 && (
              <ChevronRight
                size={18}
                className={cx("text-faint transition-transform", open && "rotate-90")}
              />
            )}
          </span>
        }
        onClick={songs.length > 0 ? toggle : undefined}
      />
      {open && (
        <div className="ml-6 mt-1.5 space-y-1.5 border-l border-edge pl-3">
          {songs.map((e) => (
            <PlayLine key={e.at} entry={e} now={now} />
          ))}
        </div>
      )}
    </div>
  );
}

/** When a play was: how long ago today, the time of day under an earlier day's heading. */
const When = ({
  at,
  now,
  playing,
}: {
  at: number;
  now: number;
  playing: boolean;
}): React.JSX.Element => (
  <span className="text-[12px]">
    {playing ? "Now" : fmtDayBucket(at, now) === "Today" ? fmtRelative(at, now) : fmtClock(at)}
  </span>
);
