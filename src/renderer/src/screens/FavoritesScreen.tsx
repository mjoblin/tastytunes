import { useEffect, useMemo, useRef, useState } from "react";
import { useKnownDrs } from "@/lib/audioAnalysis";
import { useWidthRoot, WidthColumn } from "@/components/chrome/ScreenWidth";
import { useSavedPerformer } from "@/hooks/useQueuePerformer";
import { Heart, Library, Loader2, MoreHorizontal, Play, RadioTower } from "lucide-react";
import {
  FACT_SEP,
  copiesOf,
  formatLabel,
  heartFacts,
  heartPeersFrom,
  nodeFacts,
  playKey,
  type MediaNode,
  type MediaItemAction,
  type MediaServerInfo,
  audioAnalysisKey,
} from "@shared/model";
import {
  favoriteContentKey,
  favoriteIsPlaying,
  favoriteKey,
  type Favorite,
  type FavoriteMedia,
  type FavoriteStation,
  type MediaIndexPools,
  NOT_IN_LIBRARY,
  queuedFavorite,
  type FavoriteAct,
} from "@shared/model";
import { type QueueListItem } from "@shared/smoip";
import { tt } from "@/api";
import { useStore } from "@/store";
import { RowAction } from "@/components/media/RowAction";
import { RowHeart } from "@/components/media/RowHeart";
import { MediaRow } from "@/components/media/MediaRow";
import { ContainerCard } from "@/components/library/LibraryCards";
import { AddToPlaylistPanel } from "@/components/overlays/AddToPlaylistPanel";
import { PresetPicker } from "@/components/library/LibraryMenus";
import { fromFavorite } from "@/lib/mediaRef";
import { refSiblings } from "@/lib/infoSteps";
import { recordPresetSaved, openRefInLibrary } from "@/lib/mediaActions";
import { NameLine } from "@/components/media/NameLine";
import { KeptFact } from "@/components/media/KeptFact";
import { albumMenuItems, trackMenuItems } from "@/lib/mediaMenus";
import { EmptyActions, EmptyState } from "@/components/chrome/EmptyState";
import { FilterInput } from "@/components/controls/FilterInput";
import { Segmented } from "@/components/controls/Segmented";
import { RowMenu } from "@/components/media/RowMenu";
import { useScrollMemory } from "@/hooks/useScrollMemory";
import { cx, matchesFilter } from "@/lib/format";
import {
  changeFavorites,
  favoriteAct,
  favoriteHasRoute,
  favoritePlaylistItems,
  favoritesAsEntered,
  libraryCopies,
  type FavoriteOutcome,
} from "@/lib/favorites";
import { flashTarget } from "@/lib/scroll";
import { playingStationName, stationMenuItems } from "@/lib/radio";
import { useStationTuning } from "@/hooks/useStationTuning";
import {
  cardsHeading,
  listHeading,
  ScreenTitle,
  GAP_BETWEEN,
  pageEdges,
} from "@/components/chrome/Chrome";
import { useQueueSourceActive } from "@/hooks/useQueueSourceActive";
import { useIndexPools } from "@/hooks/useIndexPools";
import { useFavoritesOutside } from "@/hooks/useFavoritesOutside";
import { lensIndexOf, useLensIndex } from "@/components/library/lenses/useLensIndex";
import { useCardDetails } from "@/components/library/useCardDetails";
import { keyedEvent, menuAt } from "@/lib/menuAt";
import { KeyedList } from "@/components/controls/KeyedList";
import type { ListItemAttrs } from "@/hooks/useListKeys";

/** Kind visibility — session memory, like the Radio screen's chip state. */
type FavKind = "all" | "station" | "album" | "track";
const FAV_KINDS: readonly FavKind[] = ["all", "station", "album", "track"];

/**
 * Favorites: the local cross-source collection — radio stations, albums, and
 * tracks hearted anywhere in the app. Grouped by kind (the search-results
 * idiom: albums render as media cards, stations/tracks as rows), with a
 * kind switch for collections too big to scan. Un-hearting here is SOFT:
 * the item stays for the session (dimmed, hollow heart — one click undoes
 * an accident) and is gone on the next visit.
 */
const NO_POOLS: MediaIndexPools[] = [];

export function FavoritesScreen(): React.JSX.Element {
  // each album card's format line, as the Albums view's cards have it (0.14.0)
  const formatLine = useStore((s) => s.settings.albumCardFormat);
  const cardPools = useIndexPools(formatLine);
  const cardIndex = useLensIndex(cardPools ?? NO_POOLS);
  const detailsOf = useCardDetails(cardPools ? cardIndex : null);
  // the performer the library knows for a track saved from a compilation queue (display only)
  const performerOf = useSavedPerformer();
  const favorites = useStore((s) => s.favorites);
  // DR wherever a track row is (2026-09-02): the favorite tracks' known integers
  const favTracks = useMemo(
    () => favorites.filter((f): f is FavoriteMedia => f.kind === "track"),
    [favorites],
  );
  const drKeys = useMemo(
    () =>
      favTracks.map((f) =>
        audioAnalysisKey({
          title: f.title,
          artist: f.artist,
          album: f.album,
          durationSecs: f.durationSecs ?? null,
        }),
      ),
    [favTracks],
  );
  const drByKey = useKnownDrs(drKeys);
  const anyDr = Object.keys(drByKey).length > 0;
  const drFor = (f: FavoriteMedia): number | null | undefined =>
    anyDr
      ? (drByKey[
          audioAnalysisKey({
            title: f.title,
            artist: f.artist,
            album: f.album,
            durationSecs: f.durationSecs ?? null,
          })
        ] ?? null)
      : undefined;
  const filter = useStore((s) => s.screenFilters.favorites);
  const setScreenFilter = useStore((s) => s.setScreenFilter);
  const setScreen = useStore((s) => s.setScreen);
  const playState = useStore((s) => s.playState);
  const effectivePlayId = useStore((s) => s.effectivePlayId);
  const queue = useStore((s) => s.queue);
  const connected = useStore((s) => s.connection.phase === "connected");
  const { presetCardSize, presetGap, presetFillRows } = useStore((s) => s.settings);
  const openInLibrary = useStore((s) => s.openInLibrary);
  const showToast = useStore((s) => s.showToast);
  const scrollRef = useScrollMemory("favorites");

  // Soft removal: what's displayed is the list AS ENTERED (plus anything
  // hearted while here); the live list only decides each item's heart state.
  const entered = useRef<Favorite[] | null>(null);
  if (entered.current === null) entered.current = favorites;
  const activeKeys = useMemo(() => new Set(favorites.map(favoriteKey)), [favorites]);
  const displayed = useMemo(
    () => favoritesAsEntered(entered.current ?? [], favorites),
    [favorites],
  );

  // Media servers decide whether album/track favorites have a play route.
  // null = NOT YET KNOWN — favorites stay bright on a guess, never dimmed
  // (the old []-initial state flashed "server is offline" on every visit
  // while the streamer answered /system/upnp, and a single transient fetch
  // failure stuck the false "offline" for the whole visit).
  // A failed fetch retries twice before offline is ever declared.
  const copyChip = useCopyChips(displayed);

  const mediaIndex = useStore((s) => s.mediaIndex);
  const [servers, setServers] = useState<MediaServerInfo[] | null>(null);
  useEffect(() => {
    if (!connected) {
      setServers(null);
      return;
    }
    let stale = false;
    const attempt = (n: number): void => {
      void tt
        .mediaServers()
        .then((list) => {
          if (!stale) setServers(list);
        })
        .catch(() => {
          if (stale) return;
          if (n < 2) setTimeout(() => attempt(n + 1), 700 * (n + 1));
          else setServers([]);
        });
    };
    attempt(0);
    return () => {
      stale = true;
    };
  }, [connected]);

  /** Whether there is a way to play it now, and why not where there isn't: its server is offline
   *  with no other to look on, or it is in no library (0.20.0: a song hearted over AirPlay). One in
   *  the queue all the same is played there, as a streaming service's can be. */
  const outside = useFavoritesOutside(displayed);
  const routeOf = (f: FavoriteMedia): { routed: boolean; why: string | null } => {
    if (servers != null && !favoriteHasRoute(f, servers, mediaIndex))
      return { routed: false, why: f.serverName ? `${f.serverName} is offline` : null };
    if (!outside(f)) return { routed: true, why: null };
    return { routed: f.kind === "track" && queuedAs(f) != null, why: NOT_IN_LIBRARY };
  };

  // View default, persisted (2026-08-06); sanitized on use so a hand-edited
  // settings file can't blank every section.
  const storedKind = useStore((s) => s.settings.favoritesKind);
  const kind: FavKind = FAV_KINDS.includes(storedKind) ? storedKind : "all";
  const saveSettings = useStore((s) => s.saveSettings);
  const setKind = (k: FavKind): void => {
    void saveSettings({ favoritesKind: k });
  };
  const stations = displayed.filter((f): f is FavoriteStation => f.kind === "station");
  const albums = displayed.filter((f): f is FavoriteMedia => f.kind === "album");
  const tracks = displayed.filter((f): f is FavoriteMedia => f.kind === "track");
  const match = (f: Favorite): boolean =>
    matchesFilter(
      filter,
      f.kind === "station"
        ? [f.name]
        : [f.title, f.artist, f.album, f.serverName, f.kind === "track" ? performerOf(f) : null],
    );
  const kindShown = (k: Exclude<FavKind, "all">): boolean => kind === "all" || kind === k;
  const shownStations = kindShown("station") ? stations.filter(match) : [];
  const shownAlbums = kindShown("album") ? albums.filter(match) : [];
  const someWhy = shownAlbums.some((f) => routeOf(f).why != null);
  const shownTracks = kindShown("track") ? tracks.filter(match) : [];
  const shownCount = shownStations.length + shownAlbums.length + shownTracks.length;
  const kindTotal =
    (kindShown("station") ? stations.length : 0) +
    (kindShown("album") ? albums.length : 0) +
    (kindShown("track") ? tracks.length : 0);

  // ---------------------------------------------------------------- stations

  // The same identity + play path + tuning window as Radio and unified search
  // (lib/radio, useStationTuning) — a favorite plays through playStation so
  // lastStation is recorded once the command LANDS, like everywhere else.
  const playingStation = playingStationName(playState);
  const { tuningUrl: tuning, play: playStation } = useStationTuning(playingStation);

  // ------------------------------------------------------------------- media

  const queueSourceActive = useQueueSourceActive();
  // one rule for what plays, here and on a second screen (shared/model favoriteIsPlaying)
  const albumPlaying = (f: FavoriteMedia): boolean =>
    favoriteIsPlaying(f, playState, queueSourceActive, libraryCopies);
  const trackPlaying = albumPlaying;

  const reportAct = (f: FavoriteMedia, { result }: FavoriteOutcome): void => {
    if (result === "missing")
      showToast({ kind: "error", text: `Couldn't find “${f.title}” in the library.` });
    if (result === "no-server")
      showToast({ kind: "error", text: "No media servers are available right now." });
  };

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const act = async (
    f: FavoriteMedia,
    el: HTMLElement | null,
    what: FavoriteAct,
  ): Promise<FavoriteOutcome> => {
    const key = favoriteKey(f);
    setBusyKey(key);
    try {
      const res = await favoriteAct(f, what);
      reportAct(f, res);
      if ((res.result === "ok" || res.result === "healed") && el) flashTarget(el);
      return res;
    } finally {
      setBusyKey((cur) => (cur === key ? null : cur));
    }
  };

  /** Album "Play": replace the queue and start at the first track. */
  const playAlbum = (f: FavoriteMedia, el: HTMLElement | null): void =>
    void act(f, el, { kind: "play" });

  const queueAction = (f: FavoriteMedia, action: MediaItemAction, el: HTMLElement | null): void =>
    void act(f, el, { kind: "queue", action });

  /** A track favorite's entry in the queue, if it has one (shared with a second screen's): what
   *  the play path jumps to and the play button's tooltip names. */
  const queuedAs = (f: FavoriteMedia): QueueListItem | null =>
    queuedFavorite(f, queue?.items ?? [], effectivePlayId, libraryCopies);

  /** Bare track click, queue-aware like the Library: jump if already queued. */
  const playTrack = (f: FavoriteMedia, el: HTMLElement | null): void => {
    const there = queuedAs(f);
    if (there?.id != null) {
      void tt.command({ type: "playQueueId", queueId: there.id });
      if (el) flashTarget(el);
      return;
    }
    queueAction(f, "PLAY_NOW", el);
  };

  /** Album card click: open it in the Library (validated + healed route). */
  const enterAlbum = (f: FavoriteMedia): void =>
    void act(f, null, { kind: "find" }).then((at) => {
      if (!("objectId" in at)) return;
      openInLibrary({
        serverUdn: at.serverUdn,
        objectId: at.objectId,
        titlePath: f.titlePath ?? [f.title],
        title: f.title,
      });
    });

  /**
   * Hearting again on THIS screen puts back the favorite as it was, not a fresh one: soft removal
   * leaves the row sitting there with an empty heart precisely so a misclick costs one click back. So
   * it keeps the ORIGINAL addedAt: stamping Date.now() (as this did) silently moved the row to the
   * top of a newest-first list, and you'd only find out next time you opened the screen. Hearting
   * from anywhere else in the app is a genuine add and still stamps now.
   *
   * This is also why there's no undo toast here: the reversal affordance never
   * left the screen. Toasts are for removals that take their own undo with them
   * (a playlist track, a whole playlist). Undo itself takes it back like any other step.
   */
  const toggleHeart = (f: Favorite): void =>
    void changeFavorites([f], !activeKeys.has(favoriteKey(f)));

  // ------------------------------------------------------------------- menus

  const [menu, setMenu] = useState<{ fav: FavoriteMedia; x: number; y: number } | null>(null);
  // a station's menu, its heart (lib/radio stationMenuItems): "." from the keyboard, a right-click
  const [stationMenu, setStationMenu] = useState<{
    station: FavoriteStation;
    x: number;
    y: number;
  } | null>(null);
  const [playlistFor, setPlaylistFor] = useState<{
    fav: FavoriteMedia;
    x: number;
    y: number;
  } | null>(null);
  const [presetFor, setPresetFor] = useState<{ fav: FavoriteMedia; x: number; y: number } | null>(
    null,
  );

  /** Save through favoriteAct (album-capable, heals) then the shared preset
   *  bookkeeping. Throws on failure so the panel stays open. */
  const savePresetFor = async (
    f: FavoriteMedia,
    slot: number,
    name: string | null,
  ): Promise<void> => {
    const { result } = await favoriteAct(f, { kind: "preset", slot });
    if (result === "missing" || result === "no-server") {
      showToast({ kind: "error", text: `Couldn't find “${f.title}” to save` });
      throw new Error("preset save failed");
    }
    await recordPresetSaved(fromFavorite(f), slot, name);
  };
  const openMenu = (fav: FavoriteMedia, e: React.MouseEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({ fav, ...menuAt(e) });
  };

  /** Adapter: a media favorite rendered through the Library's card component. */
  const asNode = (f: FavoriteMedia): MediaNode => ({
    id: f.objectId ?? favoriteKey(f),
    parentId: null,
    title: f.title,
    upnpClass: "object.container.album.musicAlbum",
    isContainer: true,
    artUrl: f.artUrl,
    artist: f.artist,
    album: null,
    year: null,
    trackNumber: null,
    durationSecs: null,
  });

  const total = displayed.length;

  const widthRoot = useWidthRoot("favorites");
  return (
    <div className="h-full flex flex-col" {...widthRoot}>
      <header className={`drag-region flex items-center ${GAP_BETWEEN} px-8 pt-8 pb-4`}>
        <ScreenTitle>Favorites</ScreenTitle>
        <div className="flex-1" />
        {total > 0 && (
          <>
            {/* header clusters read Filter first, then partition/sort/chips
                (app-wide hygiene pass, 2026-08-16) */}
            <FilterInput
              value={filter}
              onChange={(text) => setScreenFilter("favorites", text)}
              shown={shownCount}
              total={kindTotal}
            />
            <Segmented
              value={kind}
              onChange={setKind}
              options={[
                { value: "all" as const, label: "All" },
                { value: "station" as const, label: "Stations" },
                { value: "album" as const, label: "Albums" },
                { value: "track" as const, label: "Tracks" },
              ]}
            />
          </>
        )}
      </header>

      {total === 0 ? (
        <EmptyState
          icon={Heart}
          title="Nothing favorited yet"
          caption="Heart albums and tracks in the Library, stations on the Radio screen, or whatever's playing on Now Playing, and they all gather here."
        >
          <EmptyActions
            actions={[
              {
                label: "Library",
                icon: Library,
                keyHint: "I",
                onClick: () => setScreen("library"),
              },
              { label: "Radio", icon: RadioTower, keyHint: "R", onClick: () => setScreen("radio") },
            ]}
          />
        </EmptyState>
      ) : (
        <div ref={scrollRef} className={`flex-1 overflow-y-auto px-8 ${pageEdges()}`}>
          {shownCount === 0 && (
            <div className="text-[15px] text-faint pt-4 px-1">
              {filter
                ? `No matches for “${filter}”`
                : `No ${kind === "station" ? "Stations" : kind === "album" ? "Albums" : "Tracks"} favorited yet.`}
            </div>
          )}

          {shownStations.length > 0 && (
            <>
              <div className={listHeading("first")}>Stations</div>
              {/* FROM THE KEYBOARD (0.14.0): each kind one Tab stop, Enter plays or
                  opens as a click does, "." a favorite's More menu */}
              <WidthColumn of="favorites">
                <KeyedList
                  label="Stations"
                  count={shownStations.length}
                  onEnter={(_i, el) => el?.click()}
                  onMenu={(i, el) => {
                    const st = shownStations[i];
                    if (st) setStationMenu({ station: st, ...menuAt(keyedEvent(el)) });
                  }}
                  className="space-y-1.5"
                >
                  {(item) =>
                    shownStations.map((st, si) => {
                      const active = activeKeys.has(favoriteKey(st));
                      const playing = favoriteIsPlaying(st, playState, queueSourceActive);
                      return (
                        <StationFavRow
                          key={st.url}
                          item={item(si)}
                          station={st}
                          active={active}
                          playing={playing}
                          tuning={!playing && tuning === st.url}
                          onPlay={() =>
                            void playStation({
                              url: st.url,
                              name: st.name,
                              favicon: st.favicon,
                              uuid: st.radioBrowserUuid ?? undefined,
                            })
                          }
                          onHeart={() => toggleHeart(st)}
                          onMenu={(e) => {
                            e.preventDefault();
                            setStationMenu({ station: st, ...menuAt(e) });
                          }}
                        />
                      );
                    })
                  }
                </KeyedList>
              </WidthColumn>
            </>
          )}

          {shownAlbums.length > 0 && (
            <>
              <div className={cardsHeading("next")}>Albums</div>
              <KeyedList
                label="Albums"
                grid
                count={shownAlbums.length}
                onEnter={(i) => {
                  const f = shownAlbums[i];
                  if (f && routeOf(f).routed) enterAlbum(f);
                }}
                onMenu={(i, el) => {
                  const f = shownAlbums[i];
                  if (f) openMenu(f, keyedEvent(el));
                }}
                style={{
                  display: "grid",
                  gridTemplateColumns: presetFillRows
                    ? `repeat(auto-fill, minmax(${presetCardSize}px, 1fr))`
                    : `repeat(auto-fill, ${presetCardSize}px)`,
                  gap: presetGap,
                  paddingTop: 8,
                }}
              >
                {(item) =>
                  shownAlbums.map((f, ai) => {
                    const key = favoriteKey(f);
                    const active = activeKeys.has(key);
                    const { routed, why } = routeOf(f);
                    return (
                      <div
                        key={key}
                        data-fav-album={f.title}
                        className={cx("relative", (!active || !routed) && "opacity-50")}
                      >
                        {/* heart rides INSIDE the card (favorited/onHeart) so it
                          zooms and lifts with the hover animation */}
                        <ContainerCard
                          item={item(ai)}
                          node={asNode(f)}
                          badge={copyChip(f)}
                          // one that can't be played says why where the others' format stands,
                          // inside the card and at their height; with no formats shown, as a note,
                          // the others keeping its room
                          details={
                            detailsOf && why
                              ? { quality: null, label: why, tip: null, dr: null, lufs: null }
                              : detailsOf?.({
                                  ...asNode(f),
                                  serverUdn: f.serverUdn ?? undefined,
                                })
                          }
                          note={detailsOf ? undefined : (why ?? (someWhy ? "" : undefined))}
                          playing={albumPlaying(f)}
                          menuOpen={menu?.fav === f}
                          favorited={active}
                          onHeart={() => toggleHeart(f)}
                          onEnter={() => routed && enterAlbum(f)}
                          onPlay={routed ? (el) => playAlbum(f, el) : undefined}
                          borrowsCover
                          onMenu={(e) => openMenu(f, e)}
                        />
                        {busyKey === key && (
                          <Loader2
                            size={13}
                            className="spin text-gold/80 absolute top-3.5 left-3.5 z-10"
                          />
                        )}
                      </div>
                    );
                  })
                }
              </KeyedList>
            </>
          )}

          {shownTracks.length > 0 && (
            <>
              <div className={listHeading("next")}>Tracks</div>
              <WidthColumn of="favorites">
                <KeyedList
                  label="Tracks"
                  count={shownTracks.length}
                  onEnter={(_i, el) => el?.click()}
                  onMenu={(i, el) => {
                    const f = shownTracks[i];
                    if (f) openMenu(f, keyedEvent(el));
                  }}
                  className="space-y-1.5"
                >
                  {(item) =>
                    shownTracks.map((f, ti) => {
                      const key = favoriteKey(f);
                      const active = activeKeys.has(key);
                      const { routed, why } = routeOf(f);
                      return (
                        // MediaRow's reserved duration column is what keeps every
                        // heart on one vertical line — a track with no captured
                        // length shows '–:––' instead of letting the heart drift
                        <MediaRow
                          key={key}
                          item={item(ti)}
                          attrs={{ "data-fav-track": f.title }}
                          title={f.title}
                          kind="track"
                          artUrl={f.artUrl}
                          artKey={playKey(f.title, f.artist, f.album)}
                          subtitle={
                            <KeptFact fact={why}>
                              {(performerOf(f) ?? f.artist ?? f.album) && (
                                <>
                                  <NameLine
                                    artist={performerOf(f) ?? f.artist}
                                    album={f.album}
                                    // its album leads nowhere while it is in no library
                                    ref={outside(f) ? null : fromFavorite(f)}
                                  />
                                  {copyChip(f) ? `${FACT_SEP}${copyChip(f)}` : ""}
                                </>
                              )}
                            </KeptFact>
                          }
                          playing={trackPlaying(f)}
                          dimmed={!active || !routed}
                          duration={f.durationSecs ?? null}
                          dr={drFor(f)}
                          onClick={(el) => playTrack(f, el)}
                          onContextMenu={(e) => openMenu(f, e)}
                          actions={
                            <>
                              {routed && active && (
                                <RowAction
                                  icon={Play}
                                  label="Play"
                                  tip={
                                    queuedAs(f) != null
                                      ? "Play, already in the queue"
                                      : "Play now, slotted in after the current track"
                                  }
                                  pinned={menu?.fav === f}
                                  onClick={(e: React.MouseEvent) =>
                                    playTrack(
                                      f,
                                      (e.currentTarget as HTMLElement).closest("[data-fav-track]"),
                                    )
                                  }
                                />
                              )}
                              {/* one in no library keeps its menu: its notes, a search, its heart */}
                              {(routed || outside(f)) && active && (
                                <RowAction
                                  icon={MoreHorizontal}
                                  label="More actions"
                                  pinned={menu?.fav === f}
                                  onClick={(e) => openMenu(f, e)}
                                />
                              )}
                              {busyKey === key && (
                                <Loader2 size={13} className="spin text-gold/80 shrink-0" />
                              )}
                              {/* held: on THIS screen the heart is the state marker,
                              so it stays visible even unset (soft removal keeps
                              the row; the hollow heart is the one-click undo) */}
                              <RowHeart favorited={active} held onHeart={() => toggleHeart(f)} />
                            </>
                          }
                        />
                      );
                    })
                  }
                </KeyedList>
              </WidthColumn>
            </>
          )}
        </div>
      )}

      {stationMenu && (
        <RowMenu
          title={stationMenu.station.name}
          at={{ x: stationMenu.x, y: stationMenu.y }}
          onClose={() => setStationMenu(null)}
          items={stationMenuItems({
            favorited: activeKeys.has(favoriteKey(stationMenu.station)),
            onHeart: () => toggleHeart(stationMenu.station),
          })}
        />
      )}
      {menu && (
        <RowMenu
          title={menu.fav.title}
          at={{ x: menu.x, y: menu.y }}
          onClose={() => setMenu(null)}
          // The shared per-entity builders (lib/mediaMenus): a favorite's menu
          // is now the same track/album menu as everywhere else — including
          // the playlist, preset and search-everywhere verbs this screen
          // never offered before the consistency pass.
          items={(() => {
            const heart = {
              active: activeKeys.has(favoriteKey(menu.fav)),
              toggle: () => toggleHeart(menu.fav),
            };
            // in no library: what needs none, and Play where the queue has it
            if (outside(menu.fav))
              return menu.fav.kind === "album"
                ? albumMenuItems(fromFavorite(menu.fav), { heart, outside: true })
                : trackMenuItems(fromFavorite(menu.fav), {
                    heart,
                    outside: true,
                    playNow: routeOf(menu.fav).routed ? () => playTrack(menu.fav, null) : undefined,
                  });
            const shared = {
              playNext: () => queueAction(menu.fav, "PLAY_NEXT", null),
              append: () => queueAction(menu.fav, "APPEND", null),
              replaceQueue: () => queueAction(menu.fav, "REPLACE", null),
              saveToPreset: () => setPresetFor({ fav: menu.fav, x: menu.x, y: menu.y }),
              addToPlaylist: () => setPlaylistFor({ fav: menu.fav, x: menu.x, y: menu.y }),
              heart,
            };
            return menu.fav.kind === "album"
              ? albumMenuItems(fromFavorite(menu.fav), {
                  ...shared,
                  playNow: () => playAlbum(menu.fav, null),
                  openInLibrary: () => enterAlbum(menu.fav),
                })
              : trackMenuItems(fromFavorite(menu.fav), {
                  ...shared,
                  playNow: () => playTrack(menu.fav, null),
                  openInLibrary: () => void openRefInLibrary(fromFavorite(menu.fav)),
                  // Info steps through the favorite tracks as shown (lib/infoSteps)
                  infoList: refSiblings(tracks, menu.fav, fromFavorite),
                });
          })()}
        />
      )}
      {playlistFor && (
        <AddToPlaylistPanel
          label={playlistFor.fav.title}
          at={{ x: playlistFor.x, y: playlistFor.y }}
          onClose={() => setPlaylistFor(null)}
          resolve={() => favoritePlaylistItems(playlistFor.fav)}
        />
      )}
      {presetFor && (
        <PresetPicker
          picker={{ node: { title: presetFor.fav.title }, x: presetFor.x, y: presetFor.y }}
          onClose={() => setPresetFor(null)}
          onSave={async (slot, name) => {
            await savePresetFor(presetFor.fav, slot, name);
            setPresetFor(null);
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- components

function StationFavRow({
  station,
  active,
  playing,
  tuning,
  onPlay,
  onHeart,
  onMenu,
  item,
}: {
  /** In the keyed list: the row's id and index. */
  item?: ListItemAttrs;
  station: FavoriteStation;
  active: boolean;
  playing: boolean;
  tuning: boolean;
  onPlay(): void;
  onHeart(): void;
  /** Its More menu, the heart (a right-click, or "." in the keyed list). */
  onMenu(e: React.MouseEvent): void;
}): React.JSX.Element {
  // MediaRow carries the whole station treatment (tuning half-light, inline
  // eqbars); a soft-removed station dims and, like a soft-removed track, needs
  // its heart back before it plays again.
  return (
    <MediaRow
      item={item}
      attrs={{ "data-fav-station": station.name }}
      title={station.name}
      kind="station"
      artUrl={station.favicon}
      playing={playing}
      tuning={tuning}
      dimmed={!active}
      meta={
        tuning ? (
          <span className="text-gold/80 motion-safe:animate-pulse">tuning in…</span>
        ) : undefined
      }
      onClick={() => onPlay()}
      onContextMenu={onMenu}
      actions={<RowHeart favorited={active} held onHeart={onHeart} />}
    />
  );
}

/** Small portal menu (the ItemMenu idiom, but favorites-shaped items). */

/**
 * WHICH COPY a heart is on (0.13.0: each copy its own): when two hearts are on two
 * copies of one album or track, each says which it is, as the Library's cards do. An album wears
 * its card's chip (the lens index's copyBadge: its library, else its format, else its folder); a
 * track its library when the two are in two, else its format. The library is read only when two
 * such hearts are shown.
 */
function useCopyChips(shown: readonly Favorite[]): (f: FavoriteMedia) => string | undefined {
  const twins = useMemo(() => {
    const byKey = new Map<string, FavoriteMedia[]>();
    for (const f of shown) {
      if (f.kind === "station") continue;
      const k = favoriteContentKey(f);
      byKey.set(k, [...(byKey.get(k) ?? []), f]);
    }
    return new Map([...byKey].filter(([, list]) => list.length > 1));
  }, [shown]);
  const pools = useIndexPools(twins.size > 0);
  return useMemo(() => {
    if (!pools || twins.size === 0) return () => undefined;
    const index = lensIndexOf(pools);
    const peersOf = heartPeersFrom(pools);
    const copyOf = (f: FavoriteMedia): MediaNode | null => {
      const picked = copiesOf(heartFacts(f), peersOf(f), nodeFacts);
      return picked.length === 1 ? picked[0] : null;
    };
    const chips = new Map<FavoriteMedia, string | undefined>();
    for (const list of twins.values()) {
      const nodes = list.map(copyOf);
      const twoLibraries = new Set(nodes.map((n) => n?.serverUdn ?? null)).size > 1;
      list.forEach((f, i) => {
        const n = nodes[i];
        if (!n) return;
        chips.set(
          f,
          f.kind === "album"
            ? index.copyBadge(n)
            : ((twoLibraries ? n.serverName : formatLabel(n.format)) ?? undefined),
        );
      });
    }
    return (f) => chips.get(f);
  }, [pools, twins]);
}
