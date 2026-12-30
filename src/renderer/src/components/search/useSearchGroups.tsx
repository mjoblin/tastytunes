// THE SEARCH SCREEN'S FIVE CATEGORIES, AS DATA (moved out of SearchScreen.tsx as they were, 0.16.0's
// tidy): the library, presets, playlists, favorites and radio, each with its rows; the scopes a
// later unified Search will work from.
import { useMemo } from "react";
import { MoreHorizontal, Play } from "lucide-react";
import type { Favorite, MediaItemAction, MediaNode, Playlist, RadioStation } from "@shared/model";
import { favoriteKey, NOT_IN_LIBRARY, performerLine, savedArtKey } from "@shared/model";
import { FACT_SEP } from "@/lib/mediaFacts";
import type { PresetItem } from "@shared/smoip";
import { nameKey } from "@shared/keys";
import { tt } from "@/api";
import { useStore } from "@/store";
import { KeptFact } from "@/components/media/KeptFact";
import { MediaRow } from "@/components/media/MediaRow";
import { StationRow } from "@/components/media/StationRow";
import { RowAction } from "@/components/media/RowAction";
import { RowHeart } from "@/components/media/RowHeart";
import { changeFavorites, isFavorited, toggleFavorite } from "@/lib/favorites";
import { activatePlaylist } from "@/lib/playlists";
import { fromNode, refToFavorite, type MediaRef } from "@/lib/mediaRef";
import { playingStationName, stationMenuItems } from "@/lib/radio";
import { useFavoritesOutside } from "@/hooks/useFavoritesOutside";
import { useIndexPools } from "@/hooks/useIndexPools";
import { CardBadge } from "@/components/library/LibraryCards";
import { ARTIST_BADGE_TIP, COPY_BADGE_TIP } from "@/components/library/lenses/lensShared";
import { lensIndexOf } from "@/components/library/lenses/useLensIndex";
import { useStationTuning } from "@/hooks/useStationTuning";
import { useLitPresets } from "@/hooks/useLitPresets";
import { menuAt } from "@/lib/menuAt";
import { SEARCH_CATEGORIES, type SearchCategoryId, type SearchGroup } from "@/lib/searchGroups";
import { kindLabel, nodeKind, type SearchRow } from "./searchKit";
import type { SearchRowMenu } from "./useSearchMenus";

export function useSearchGroups({
  libShown,
  libTotal,
  presetResults,
  playlistResults,
  favResults,
  radio,
  radioPending,
  radioFailed,
  hidden,
  radioDirectory,
  playNode,
  queueNode,
  openFavorite,
  openNodeMenu,
  openFavMenu,
  setRowMenu,
}: {
  libShown: MediaNode[];
  libTotal: number;
  presetResults: PresetItem[];
  playlistResults: Playlist[];
  favResults: Favorite[];
  radio: RadioStation[] | null;
  radioPending: boolean;
  radioFailed: boolean;
  hidden: Set<SearchCategoryId>;
  radioDirectory: boolean;
  playNode(node: MediaNode): void;
  queueNode(node: MediaNode, action: MediaItemAction): void;
  openFavorite(f: Favorite): void;
  openNodeMenu(node: MediaNode, e: React.MouseEvent): void;
  openFavMenu(f: Favorite, e: React.MouseEvent, outside: boolean): void;
  setRowMenu(menu: SearchRowMenu | null): void;
}): Array<SearchGroup<SearchRow>> {
  const favorites = useStore((s) => s.favorites);
  const presets = useStore((s) => s.presets?.presets ?? null);
  // Over ALL presets, not the filtered results: uniqueness-based matching
  // (duplicate saved queues light only an unambiguous match) must see the
  // same field the Presets screen sees, or a filter can fake uniqueness.
  const litPresets = useLitPresets(presets ?? []);
  const connection = useStore((s) => s.connection);
  const jumpToPlaylist = useStore((s) => s.jumpToPlaylist);
  const connected = connection.phase === "connected";

  /** Hearted, by its copy — null fav (artists, identity-less) = no heart. */
  const refFavorited = (ref: MediaRef): boolean => {
    const fav = refToFavorite(ref);
    return fav != null && isFavorited(fav, favorites);
  };

  // WHICH COPY A RESULT IS, by the Library's one rule: the chip its card there wears, only when
  // there is another copy (every line once named its library, with one library too)
  const pools = useIndexPools(libShown.length > 0);
  const copyOf = (node: MediaNode): { label: string; tip: string } | null => {
    if (!pools) return null;
    const index = lensIndexOf(pools);
    const kind = nodeKind(node);
    const label =
      kind === "artist"
        ? index.artistBadge(node)
        : kind === "album"
          ? index.copyBadge(node)
          : index.trackCopyBadge(node);
    return label ? { label, tip: kind === "artist" ? ARTIST_BADGE_TIP : COPY_BADGE_TIP } : null;
  };

  // a found favorite in no library can't be played: its row says so, as the Favorites screen's does
  const outside = useFavoritesOutside(favResults);

  const favStationUrls = useMemo(
    () =>
      new Set(favorites.filter((f) => f.kind === "station").map((f) => (f as { url: string }).url)),
    [favorites],
  );

  // Station rows light up like the Radio screen's — same audible-name match,
  // same tuning-in window, from the same shared helpers, so the row for a
  // playing stream can't be lit on one screen and dead on the other.
  const playState = useStore((s) => s.playState);
  const radioPlayingName = playingStationName(playState);
  const { tuningUrl, play: playRadio } = useStationTuning(radioPlayingName);

  // ---- The five categories, as data. Every group renders from this list, so a
  // ---- chip, a count, a cap and a sort can't disagree about what a category is.
  // ---- The ORDER is the NAV RAIL'S: one spatial habit for the whole app, so
  // ---- scanning results reuses the muscle memory the sidebar built. Since the
  // ---- rail became user-reorderable (2026-07-26) that means the USER'S order,
  // ---- read live below — the rationale transfers wholesale, and a rail someone
  // ---- deliberately arranged is a stronger claim on their muscle memory than
  // ---- our default ever was. The literal's own order is now just a starting
  // ---- point for that sort.
  // ---- (Radio used to be kept last, as the group that arrives late. It isn't a
  // ---- rule: if the user puts Radio first, Radio goes first, and its own
  // ---- pending state already handles arriving late.)

  const built: Array<SearchGroup<SearchRow>> = [
    {
      id: "library",
      ...SEARCH_CATEGORIES.library,
      total: libTotal,
      rows: libShown.map((node) => {
        const ref = fromNode(node);
        const fav = refToFavorite(ref);
        const copy = copyOf(node);
        return {
          key: `${node.serverUdn}:${node.id}`,
          sortKey: node.title,
          kind: nodeKind(node),
          node: (
            <MediaRow
              title={node.title}
              // who it is by, then a track's album or an album's year, as a second screen's
              // search says them
              subtitle={[
                performerLine(node, node.albumArtist),
                nodeKind(node) === "track" ? node.album : node.year?.slice(0, 4),
              ]
                .filter(Boolean)
                .join(FACT_SEP)}
              meta={
                copy && (
                  <span className="grid max-w-40 grid-cols-[minmax(0,max-content)]">
                    <CardBadge label={copy.label} tip={copy.tip} />
                  </span>
                )
              }
              artUrl={node.artUrl}
              artistName={nodeKind(node) === "artist" ? node.title : null}
              // a cover its library lacks, as the Library's own rows find one
              fallbackArt={
                nodeKind(node) === "artist"
                  ? undefined
                  : {
                      artist: node.albumArtist ?? node.artist,
                      album: nodeKind(node) === "track" ? node.album : node.title,
                    }
              }
              kind={nodeKind(node)}
              badge={kindLabel(nodeKind(node))}
              duration={nodeKind(node) === "track" ? node.durationSecs : undefined}
              actions={
                <>
                  {/* A container's click OPENS it, so playing needs its own
                      button; a track's click already plays. */}
                  {node.isContainer && nodeKind(node) !== "artist" && (
                    <RowAction
                      icon={Play}
                      label={`Play ${node.title}`}
                      onClick={() => queueNode(node, "PLAY_NOW")}
                    />
                  )}
                  <RowAction
                    icon={MoreHorizontal}
                    label="More actions"
                    onClick={(e) => openNodeMenu(node, e)}
                  />
                  {fav && (
                    <RowHeart
                      favorited={refFavorited(ref)}
                      held={false}
                      onHeart={() => void toggleFavorite(fav)}
                    />
                  )}
                </>
              }
              onClick={() => playNode(node)}
              onContextMenu={(e) => openNodeMenu(node, e)}
            />
          ),
        };
      }),
    },
    {
      id: "presets",
      ...SEARCH_CATEGORIES.presets,
      total: presetResults.length,
      rows: presetResults.map((p) => ({
        key: String(p.id ?? p.name),
        sortKey: p.name ?? "",
        node: (
          <MediaRow
            title={p.name ?? `Preset ${p.id}`}
            subtitle={p.type}
            artUrl={p.art_url}
            kind="preset"
            badge="Preset"
            meta={p.id != null ? `#${p.id}` : undefined}
            // NOT `p.is_playing` — the device's flag is untrustworthy in both
            // directions; useLitPresets is the one derivation (see its memo).
            playing={p.id != null && litPresets.has(p.id)}
            dimmed={!connected}
            onClick={() => {
              if (p.id != null) void tt.command({ type: "recallPreset", presetId: p.id });
            }}
          />
        ),
      })),
    },
    {
      id: "playlists",
      ...SEARCH_CATEGORIES.playlists,
      total: playlistResults.length,
      rows: playlistResults.map((p) => ({
        key: p.id,
        sortKey: p.name,
        node: (
          <MediaRow
            title={p.name}
            subtitle={`${p.items.length} ${p.items.length === 1 ? "track" : "tracks"}`}
            kind="playlist"
            badge="Playlist"
            // never dimmed: the row's CLICK opens the playlist, which is local
            // and fine offline — only the Play action needs the streamer, and
            // activatePlaylist reports that failure itself
            actions={
              <RowAction
                icon={Play}
                label={`Play ${p.name}`}
                onClick={() => void activatePlaylist(p)}
              />
            }
            onClick={() => jumpToPlaylist(p.id)}
          />
        ),
      })),
    },
    {
      id: "favorites",
      ...SEARCH_CATEGORIES.favorites,
      total: favResults.length,
      rows: favResults.map((f) => ({
        key: favoriteKey(f),
        sortKey: f.kind === "station" ? f.name : f.title,
        node: (
          <MediaRow
            title={f.kind === "station" ? f.name : f.title}
            subtitle={
              f.kind === "station" ? (
                "Station"
              ) : (
                <KeptFact fact={outside(f) ? NOT_IN_LIBRARY : null}>
                  {[f.artist, f.kind === "album" ? "Album" : f.album]
                    .filter(Boolean)
                    .join(FACT_SEP)}
                </KeptFact>
              )
            }
            artUrl={f.kind === "station" ? f.favicon : f.artUrl}
            // a saved picture that no longer answers, replaced as the Favorites screen replaces it
            artKey={f.kind === "station" ? null : savedArtKey(f)}
            kind={f.kind === "station" ? "station" : f.kind}
            badge={f.kind === "station" ? "Station" : f.kind === "album" ? "Album" : "Track"}
            duration={f.kind === "track" ? (f.durationSecs ?? null) : undefined}
            dimmed={!connected || outside(f)}
            actions={
              <>
                {f.kind !== "station" && (
                  <RowAction
                    icon={MoreHorizontal}
                    label="More actions"
                    onClick={(e) => openFavMenu(f, e, outside(f))}
                  />
                )}
                <RowHeart favorited held={false} onHeart={() => void changeFavorites([f], false)} />
              </>
            }
            onClick={() => openFavorite(f)}
            onContextMenu={(e) => openFavMenu(f, e, outside(f))}
          />
        ),
      })),
    },
  ];

  // The directory setting decides whether this category EXISTS. Pushed after
  // the literal rather than filtered out of it, so "off" leaves no chip, no
  // count and no way to reach radio-browser from this screen at all.
  if (radioDirectory) {
    built.push({
      id: "radio",
      ...SEARCH_CATEGORIES.radio,
      total: radio?.length ?? 0,
      pending: radioPending,
      // Hidden and never asked these words, or asked and not answered: we don't KNOW the count, and
      // printing 0 would claim we looked. The chip stays live so it can be switched back on.
      unknown: radioFailed || (hidden.has("radio") && radio === null),
      failed: radioFailed,
      rows: (radio ?? []).map((st) => {
        const playing = radioPlayingName != null && nameKey(st.name) === radioPlayingName;
        const favorited = favStationUrls.has(st.url);
        const heart = (): void =>
          void toggleFavorite({
            kind: "station",
            name: st.name,
            url: st.url,
            favicon: st.favicon,
            radioBrowserUuid: st.uuid !== st.url ? st.uuid : null,
          });
        return {
          key: st.uuid,
          sortKey: st.name,
          node: (
            <StationRow
              station={st}
              playing={playing}
              tuning={!playing && tuningUrl === st.url}
              favorited={favorited}
              onHeart={heart}
              onPlay={() => void playRadio(st)}
              // its heart from the keyboard ("."), whose button the results list keeps out of
              // the Tab order
              onMenu={(e) => {
                e.preventDefault();
                setRowMenu({
                  title: st.name,
                  ...menuAt(e),
                  items: stationMenuItems({ favorited, onHeart: heart }),
                });
              }}
              // no onSave: save-to-preset belongs to the Radio screen, where
              // the panel has room — omitting the prop omits the button
            />
          ),
        };
      }),
    });
  }

  return built;
}
