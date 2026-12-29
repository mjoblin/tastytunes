import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, Globe, Library, MoreHorizontal } from "lucide-react";
import { isUnanswered, playKey } from "@shared/model";
import { tt } from "@/api";
import { WidthColumn, WidthRow } from "@/components/chrome/ScreenWidth";
import { useStore } from "@/store";
import { BAR_AT_EDGE, Chip } from "@/components/chrome/Chrome";
import { EmptyState } from "@/components/chrome/EmptyState";
import { SortChip } from "@/components/controls/SortChip";
import { MediaRow } from "@/components/media/MediaRow";
import { RowAction } from "@/components/media/RowAction";
import { RowMenu } from "@/components/media/RowMenu";
import { useScrollMemory } from "@/hooks/useScrollMemory";
import { useIndexPools } from "@/hooks/useIndexPools";
import { useWholeRecord } from "@/hooks/useWholeRecord";
import {
  heardElsewhere,
  mostHeardFirst,
  type HeardArtist,
  type HeardTrack,
} from "@shared/elsewhere";
import { listed } from "@shared/listed";
import { openRefInLibrary } from "@/lib/mediaActions";
import { openArtist } from "@/lib/openArtist";
import { streamingItem, type MediaMenuItem } from "@/lib/mediaMenus";
import type { MediaRef } from "@/lib/mediaRef";
import { cx, fmtCount, fmtRelative, matchesFilter } from "@/lib/format";
import { FACT_SEP } from "@/lib/mediaFacts";
import { Lru } from "@/lib/lru";
import { ArtistAbout } from "@/components/media/ArtistAbout";
import { menuAt, openMenuOn } from "@/lib/menuAt";
import { ListKeysContext, useListKeys, type ListItemAttrs } from "@/hooks/useListKeys";

/**
 * The History screen's ELSEWHERE (0.8.0): the artists the record met away from
 * the library (lib/elsewhere), one list. An artist row says how much of them
 * was heard and where, and whether the library holds them; it opens to the
 * tracks heard and, with the Artist info setting on, to the same MusicBrainz
 * and Wikipedia summary Now Playing's context panel shows. The row of an
 * artist the library holds goes to their page there. Nothing here can be
 * played: there is nothing of it to play.
 *
 * SHAPE (after the first build listed every track and every radio song in
 * three modes): the track-level link to the library came up nearly empty,
 * and the tracks were largely unknown where the artists were recognized. A
 * row has to say whether it relates to something in the library, and get
 * more information on it. So the unit is the artist, the relation is at the
 * artist's level (albums of their own in the library, or a credit), and the
 * information is in-app.
 */
type Sort = "heard" | "recent";
let elsewhereMem: { sort: Sort; reversed: boolean; ownedOnly: boolean; open: string[] } = {
  sort: "heard",
  reversed: false,
  ownedOnly: false,
  open: [],
};

/** How many tracks a row may take to the Cover Art Archive before it gives
 *  up: each try there is one or two MusicBrainz requests behind a gate of one
 *  per second, shared with the lookups a user is waiting on, and a list of
 *  hundreds of artists scrolling past must not queue a minute of them. ONE:
 *  the most-heard track that names an album. Saved covers cost nothing and
 *  are tried for every track first. */
const ARCHIVE_TRIES = 1;

/** A heard track's picture, in two parts, each cached on its own key: the
 *  app's own saved copy of an AirPlay cover (captured while the streamer's URL
 *  lived), and the Cover Art Archive when album-art lookups are on (main gates
 *  it and caches its misses). Split so an artist's row can try every track's
 *  saved cover, then a bounded few at the archive. */
const coverCache = new Lru<string, Promise<string | null>>(300);
function savedCover(t: Pick<HeardTrack, "title" | "artist" | "album">): Promise<string | null> {
  const key = playKey(t.title, t.artist, t.album);
  let p = coverCache.get(key);
  if (!p) {
    p = tt.recentCover(key).catch(() => null);
    coverCache.set(key, p);
  }
  return p;
}
const archiveCache = new Lru<string, Promise<string | null>>(300);
function archiveArt(t: Pick<HeardTrack, "artist" | "album">): Promise<string | null> {
  if (!t.artist || !t.album) return Promise.resolve(null);
  const key = `${t.artist.toLowerCase()}|${t.album.toLowerCase()}`;
  let p = archiveCache.get(key);
  if (!p) {
    // answers stay, misses go: main caches the definitive ones itself and a
    // transient failure must not blank the row for the session
    p = tt.albumArt(t.artist, t.album).then(
      (u) => (isUnanswered(u) ? null : u),
      () => null,
    );
    archiveCache.set(key, p);
    void p.then((u) => u == null && archiveCache.delete(key));
  }
  return p;
}
async function trackArt(t: HeardTrack): Promise<string | null> {
  return (await savedCover(t)) ?? archiveArt(t);
}
/** THE ARTIST'S PICTURE COMES FROM ANY OF THEIR TRACKS, not the most-heard
 *  one alone: that one is often a radio song with no album name, or a play
 *  from before covers were captured, and the row stayed blank while its third
 *  track had a cover.
 *  Saved covers for every track first, then the archive for the first few
 *  that name an album. */
async function artistArt(tracks: readonly HeardTrack[]): Promise<string | null> {
  for (const t of tracks) {
    const cover = await savedCover(t);
    if (cover) return cover;
  }
  let asked = 0;
  for (const t of tracks) {
    if (!t.artist || !t.album) continue;
    if (asked++ >= ARCHIVE_TRIES) break;
    const art = await archiveArt(t);
    if (art) return art;
  }
  return null;
}
/** How long a row must stay on screen before it asks for its picture: a flick
 *  through a hundred rows then asks for nothing, and stopping on ten asks for
 *  ten. Every row that merely passed through the viewport used to queue a
 *  MusicBrainz search, one a second for as long as the scroll had been, too
 *  heavy a load on MusicBrainz. */
const DWELL_MS = 500;
/** Asked only once the row has DWELLED on screen: a list of hundreds must not
 *  fire hundreds of lookups. A picture found is kept for the session; a miss
 *  is asked again on the next mount, and main answers a definitive one from
 *  its own cache at once. */
const rowArtCache = new Lru<string, Promise<string | null>>(300);
function useLazyArt(
  ref: React.RefObject<HTMLElement | null>,
  key: string,
  load: () => Promise<string | null>,
): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let live = true;
    let dwell = 0;
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((x) => x.isIntersecting)) {
        // gone before it dwelled: nothing asked
        if (dwell) clearTimeout(dwell);
        dwell = 0;
        return;
      }
      if (dwell) return;
      dwell = window.setTimeout(() => {
        dwell = 0;
        io.disconnect();
        let p = rowArtCache.get(key);
        if (!p) {
          p = loadRef.current();
          rowArtCache.set(key, p);
        }
        void p.then((u) => {
          if (u == null) rowArtCache.delete(key); // a miss is main's to remember, not ours
          if (live) setUrl(u);
        });
      }, DWELL_MS);
    });
    io.observe(el);
    return () => {
      live = false;
      if (dwell) clearTimeout(dwell);
      io.disconnect();
    };
  }, [ref, key]);
  return url;
}

const refOf = (title: string, artist: string | null, album: string | null): MediaRef => ({
  kind: "track",
  title,
  artist,
  album,
  artUrl: null,
  durationSecs: null,
  url: null,
  serverUdn: null,
  serverName: null,
  objectId: null,
  rate: null,
  bits: null,
});
const times = (n: number, one: string, many: string): string =>
  `${fmtCount(n)} ${n === 1 ? one : many}`;
export function HistoryElsewhere({
  filter,
  streamer,
  onCounts,
}: {
  filter: string;
  /** The rail's streamer facet: null is every streamer. */
  streamer: string | null;
  /** The header's filter reports shown / total from here. */
  onCounts(shown: number, total: number): void;
}): React.JSX.Element {
  const { events, years, allLoaded } = useWholeRecord(streamer);
  const recordOn = useStore((s) => s.settings.listeningRecord);
  const requestSearch = useStore((s) => s.requestSearch);
  const showToast = useStore((s) => s.showToast);
  const pools = useIndexPools(true);
  const heard = useMemo(() => heardElsewhere(events, pools), [events, pools]);
  const scrollRef = useScrollMemory("history:elsewhere");
  const [sort, setSortState] = useState<Sort>(elsewhereMem.sort);
  const [reversed, setReversed] = useState(elsewhereMem.reversed);
  const [ownedOnly, setOwnedOnly] = useState(elsewhereMem.ownedOnly);
  const [open, setOpen] = useState<string[]>(elsewhereMem.open);
  const remember = (next: Partial<typeof elsewhereMem>): void => {
    elsewhereMem = { ...elsewhereMem, ...next };
  };
  const toggleOpen = (key: string): void => {
    const next = open.includes(key) ? open.filter((k) => k !== key) : [...open, key];
    remember({ open: next });
    setOpen(next);
  };
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  const inLibrary = useMemo(() => heard.artists.filter((a) => a.inLibrary), [heard.artists]);
  const pool = ownedOnly ? inLibrary : heard.artists;
  const artists = useMemo(() => {
    const kept = pool.filter((a) =>
      matchesFilter(filter, [
        a.name,
        ...a.tracks.map((t) => t.title),
        ...a.tracks.map((t) => t.album),
        ...a.where,
      ]),
    );
    kept.sort((a, b) => (sort === "heard" ? mostHeardFirst(a, b) : b.lastAt - a.lastAt));
    return reversed ? kept.reverse() : kept;
  }, [pool, filter, sort, reversed]);
  useEffect(() => onCounts(artists.length, pool.length), [onCounts, artists.length, pool.length]);

  // FROM THE KEYBOARD (0.14.0): the list one Tab stop; up and down through the
  // artists and an open artist's tracks, as the Timeline's sessions and their plays; Enter opens
  // or closes an artist, or opens a track the library holds, as its click does; "." the row's
  // More menu. An open artist's About links stay Tab stops of their own.
  const lines = useMemo(
    () =>
      artists.flatMap((a) => [
        a.key,
        ...(open.includes(a.key) ? a.tracks.map((t) => `${a.key}|${t.key}`) : []),
      ]),
    [artists, open],
  );
  const lineOf = useMemo(() => new Map(lines.map((k, i) => [k, i])), [lines]);
  const keys = useListKeys({
    count: lines.length,
    onEnter: (_i, el) => el?.click(),
    onMenu: (_i, el) => openMenuOn(el),
  });
  const itemFor = (key: string): ListItemAttrs | undefined => {
    const i = lineOf.get(key);
    return i == null ? undefined : keys.item(i);
  };

  const [menu, setMenu] = useState<{
    title: string;
    x: number;
    y: number;
    items: MediaMenuItem[];
    /** Whose menu: the artist's or the track's key, so that row holds its hover. */
    key: string;
  } | null>(null);
  const copy = (text: string): void => {
    void navigator.clipboard
      .writeText(text)
      .then(() => showToast({ kind: "success", text: "Copied." }));
  };
  const lookUp = (query: string, type: "artist" | "recording"): void =>
    void tt.openExternal(
      `https://musicbrainz.org/search?type=${type}&method=indexed&query=${encodeURIComponent(query)}`,
    );
  const trackMenu = (e: React.MouseEvent, t: HeardTrack): void => {
    e.preventDefault();
    e.stopPropagation();
    const q = [t.title, t.artist].filter(Boolean).join(" ");
    setMenu({
      key: t.key,
      title: t.title,
      ...menuAt(e),
      items: [
        ...(t.owned
          ? [
              {
                label: "Open in Library",
                run: () => void openRefInLibrary(refOf(t.title, t.artist, t.album)),
              },
            ]
          : []),
        { label: "Search the library", run: () => requestSearch(q, "library") },
        { label: "Look it up", run: () => lookUp(q, "recording") },
        ...(t.owned
          ? []
          : streamingItem({ kind: "track", artist: t.artist ?? "", title: t.title, id: null })),
        { label: "Copy", run: () => copy(t.artist ? `${t.artist} - ${t.title}` : t.title) },
      ],
    });
  };
  const artistMenu = (e: React.MouseEvent, a: HeardArtist): void => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({
      key: a.key,
      title: a.name,
      ...menuAt(e),
      items: [
        ...(a.inLibrary ? [{ label: "Go to artist", run: () => void openArtist(a.name) }] : []),
        { label: "Search the library", run: () => requestSearch(a.name, "library") },
        { label: "Look it up", run: () => lookUp(a.name, "artist") },
        ...(a.inLibrary
          ? []
          : streamingItem({ kind: "artist", artist: a.name, title: "", id: null })),
        { label: "Copy", run: () => copy(a.name) },
      ],
    });
  };

  if (years != null && years.length === 0) {
    return (
      <EmptyState
        icon={Globe}
        title="Nothing heard elsewhere yet"
        caption={
          recordOn
            ? "The artists you play through AirPlay, a cast or a streaming service, or hear on internet radio, gather here, with how each relates to your library."
            : "The listening record is off. Turn it on in Settings › History and this list will follow."
        }
      />
    );
  }

  // the summary says what the record actually saw, in its own names
  const via = [
    heard.sources.length > 0 ? `through ${listed(heard.sources, { max: 3 })}` : null,
    heard.stations > 0
      ? `on ${times(heard.stations, "internet radio station", "internet radio stations")}`
      : null,
  ]
    .filter(Boolean)
    .join(", and ");
  const n = heard.artists.length;
  const owned = inLibrary.length;
  const summary =
    n === 0
      ? ""
      : n === 1
        ? `1 artist heard ${via}, and ${owned === 0 ? "not " : ""}in your library.`
        : `${times(n, "artist", "artists")} heard ${via}. ${
            owned === 0
              ? "None of them are in your library."
              : `${owned === n ? "All" : fmtCount(owned)} of them ${owned === 1 ? "is" : "are"} in your library.`
          }`;

  return (
    <div className="h-full flex flex-col">
      {menu && (
        <RowMenu
          title={menu.title}
          at={{ x: menu.x, y: menu.y }}
          onClose={() => setMenu(null)}
          items={menu.items}
        />
      )}
      <WidthRow className="flex items-center gap-3 pb-3 pl-1" data-history-elsewhere-toolbar>
        <Chip
          state={ownedOnly ? "active" : "idle"}
          onClick={() => {
            remember({ ownedOnly: !ownedOnly });
            setOwnedOnly(!ownedOnly);
          }}
          data-elsewhere-owned-only={ownedOnly ? "on" : "off"}
          data-tip="Only the artists in your library, with an album or a credit on a track."
          className="tip-bottom tip-wide motion-safe:active:scale-95"
        >
          In your library{owned > 0 ? `${FACT_SEP}${fmtCount(owned)}` : ""}
        </Chip>
        {!allLoaded && <span className="microlabel motion-safe:animate-pulse">reading…</span>}
        <div className="flex-1" />
        <SortChip<Sort>
          sorts={[
            { value: "heard", label: "Most heard" },
            { value: "recent", label: "Last heard" },
          ]}
          neutral="heard"
          value={sort}
          reversed={reversed}
          onChange={(s) => {
            remember({ sort: s, reversed: false });
            setSortState(s);
            setReversed(false);
          }}
          onToggleReverse={() => {
            remember({ reversed: !reversed });
            setReversed(!reversed);
          }}
        />
      </WidthRow>
      <div
        ref={scrollRef}
        // ring room, the floating rows' idiom: their ring and hover fill sit
        // outside the border box, and a scroller clips at its padding box
        className={`flex-1 min-h-0 overflow-y-auto pl-1.5 -ml-1.5 pb-8 ${BAR_AT_EDGE}`}
        data-history-elsewhere={ownedOnly ? "owned" : "all"}
      >
        <WidthColumn of="history">
          {summary && (
            <div className="px-1 pb-3 text-[12px] text-faint" data-elsewhere-summary>
              {summary}
            </div>
          )}
          {artists.length === 0 && (!allLoaded || pools == null) ? null : artists.length === 0 ? (
            <div className="text-[15px] text-faint pt-3 px-1">
              {filter
                ? `No matches for “${filter}”`
                : ownedOnly
                  ? "None of these artists is in your library yet."
                  : "Nothing heard away from your library yet."}
            </div>
          ) : (
            <div {...keys.container} aria-label="Heard elsewhere" className="space-y-1.5">
              <ListKeysContext.Provider value={true}>
                {artists.map((a) => (
                  <ArtistRow
                    key={a.key}
                    a={a}
                    now={now}
                    open={open.includes(a.key)}
                    onToggle={() => toggleOpen(a.key)}
                    menuFor={menu?.key ?? null}
                    onMenu={(e) => artistMenu(e, a)}
                    onTrackMenu={trackMenu}
                    itemFor={itemFor}
                  />
                ))}
              </ListKeysContext.Provider>
            </div>
          )}
        </WidthColumn>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------- row pieces

function Meta({
  count,
  lastAt,
  now,
}: {
  count: string;
  lastAt: number;
  now: number;
}): React.JSX.Element {
  return (
    // ONE WIDTH for every row: the time reads "Sep 4" on one and "23 hr ago" on
    // the next, and a column that shrank to its text moved the actions beside
    // it from row to row. w-20 holds the longest, "59 min ago".
    <div className="shrink-0 w-20 text-right">
      <div className="text-[11.5px] tabular-nums text-faint">{fmtRelative(lastAt, now)}</div>
      <div className="text-[10.5px] mt-0.5 text-faint/70 tabular-nums">{count}</div>
    </div>
  );
}

function More({
  onMenu,
  open,
}: {
  onMenu(e: React.MouseEvent): void;
  /** This row's menu is the one open. */
  open: boolean;
}): React.JSX.Element {
  return <RowAction icon={MoreHorizontal} label="More actions" onClick={onMenu} open={open} />;
}

function ArtistRow({
  a,
  now,
  open,
  onToggle,
  menuFor,
  onMenu,
  onTrackMenu,
  itemFor,
}: {
  a: HeardArtist;
  now: number;
  open: boolean;
  onToggle(): void;
  /** The key of the row whose menu is open, this artist's or one of its tracks'. */
  menuFor: string | null;
  onMenu(e: React.MouseEvent): void;
  onTrackMenu(e: React.MouseEvent, t: HeardTrack): void;
  /** In the keyed list: the artist's row (its key) or a track's (artist|track). */
  itemFor(key: string): ListItemAttrs | undefined;
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement | null>(null);
  // the count is in the key: the record loads a year at a time, and a row that
  // resolved on a partial track list looks again when more of them arrive
  const art = useLazyArt(ref, `artist:${a.key}:${a.tracks.length}`, () => artistArt(a.tracks));
  // which kind of page the Library has for them: their albums, or the tracks
  // that credit them — the second is what a Go to artist will show
  const relation =
    a.albums > 0
      ? `in your library, ${times(a.albums, "album", "albums")}`
      : a.credits > 0
        ? `credited on ${times(a.credits, "track", "tracks")} in your library`
        : null;
  const line = [
    `${times(a.tracks.length, "track", "tracks")} heard`,
    listed(a.where, { max: 3 }),
    relation,
  ]
    .filter(Boolean)
    .join(FACT_SEP);
  return (
    <div ref={ref} data-elsewhere-artist={a.key} data-open={open ? "" : undefined}>
      <MediaRow
        item={itemFor(a.key)}
        attrs={{ "data-elsewhere-row": "artist", "data-owned": a.inLibrary ? "" : undefined }}
        held={menuFor === a.key}
        title={a.name}
        subtitle={line}
        kind="artist"
        artUrl={art}
        // THE DISCLOSURE IS A MARK, NOT AN ACTION: the Timeline's session rows'
        // chevron, at the row's far edge, always there, turned when open. It sat
        // among the hover actions first, pinned while open, and read as a boxed
        // third button between two others.
        meta={
          <span className="flex items-center gap-2">
            <Meta count={times(a.heard, "time", "times")} lastAt={a.lastAt} now={now} />
            <ChevronRight
              size={14}
              className={cx("shrink-0 text-faint transition-transform", open && "rotate-90")}
              data-elsewhere-disclosure={open ? "open" : "closed"}
            />
          </span>
        }
        // the row OPENS; the artist's page in the Library is the action beside
        // it, so every row answers a click the same way whether or not the
        // library holds the artist
        onClick={onToggle}
        onContextMenu={onMenu}
        actions={
          <>
            {a.inLibrary && (
              <RowAction
                icon={Library}
                label="Go to artist"
                tip="Go to artist"
                onClick={() => void openArtist(a.name)}
              />
            )}
            <More onMenu={onMenu} open={menuFor === a.key} />
          </>
        }
      />
      {open && (
        <div className="ml-12 mr-1 mt-1 mb-3 space-y-2" data-elsewhere-open={a.key}>
          <ArtistAbout name={a.name} />
          <div className="space-y-1">
            {a.tracks.map((t) => (
              <TrackRow
                key={t.key}
                item={itemFor(`${a.key}|${t.key}`)}
                t={t}
                now={now}
                held={menuFor === t.key}
                onMenu={(e) => onTrackMenu(e, t)}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function TrackRow({
  item,
  t,
  now,
  held,
  onMenu,
}: {
  item?: ListItemAttrs;
  t: HeardTrack;
  now: number;
  held: boolean;
  onMenu(e: React.MouseEvent): void;
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement | null>(null);
  const art = useLazyArt(ref, `track:${t.key}`, () => trackArt(t));
  const line = [t.album, listed(t.where, { max: 3 }), t.owned ? "in your library" : null]
    .filter(Boolean)
    .join(FACT_SEP);
  return (
    <div ref={ref}>
      <MediaRow
        item={item}
        attrs={{ "data-elsewhere-row": "track", "data-owned": t.owned ? "" : undefined }}
        held={held}
        title={t.title}
        subtitle={line || undefined}
        kind="track"
        artUrl={art}
        dense
        meta={<Meta count={times(t.heard, "time", "times")} lastAt={t.lastAt} now={now} />}
        onClick={
          t.owned ? () => void openRefInLibrary(refOf(t.title, t.artist, t.album)) : undefined
        }
        onContextMenu={onMenu}
        actions={<More onMenu={onMenu} open={held} />}
      />
    </div>
  );
}
