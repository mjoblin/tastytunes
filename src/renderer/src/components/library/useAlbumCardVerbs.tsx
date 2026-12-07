import { useState } from "react";
import type { MediaNode } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { isFavorited, toggleFavorite } from "@/lib/favorites";
import { fromNode, refToFavorite } from "@/lib/mediaRef";
import { albumMenuItems } from "@/lib/mediaMenus";
import { menuAt } from "@/lib/menuAt";
import { openAlbumNode, playAlbumNode, queueRef, saveRefToPreset } from "@/lib/mediaActions";
import { RowMenu } from "@/components/media/RowMenu";
import { PresetPicker } from "@/components/library/LibraryMenus";
import { AddToPlaylistPanel, itemFromNode } from "@/components/overlays/AddToPlaylistPanel";

type At = { album: MediaNode; x: number; y: number };

/**
 * AN ALBUM CARD'S VERBS AWAY FROM THE LIBRARY'S LISTING (0.18.0): the heart chip and the whole
 * album menu (the queue verbs, the Library, the preset and the playlist, the heart, Info) for the
 * album cards shown elsewhere (the Library's Recently added, History's Rediscover), as every album
 * card has them; they had only Play, the Library and the heart in a thinner menu. One home for the
 * shelves, its popovers drawn where the shelf draws `popovers`.
 */
export function useAlbumCardVerbs(): {
  /** The card whose menu is open, to hold its hover look. */
  menuKey: string | null;
  openMenu(album: MediaNode, e: React.MouseEvent): void;
  /** The card's heart chip: null for an album that can't be a favorite. */
  heartOf(album: MediaNode): { favorited: boolean; onHeart(): void } | null;
  popovers: React.JSX.Element;
} {
  const favorites = useStore((s) => s.favorites);
  const [menu, setMenu] = useState<At | null>(null);
  const [preset, setPreset] = useState<At | null>(null);
  const [playlist, setPlaylist] = useState<At | null>(null);
  const refOf = (album: MediaNode) => fromNode(album, album.serverUdn, album.serverName);
  const keyOf = (album: MediaNode) => `${album.serverUdn}|${album.id}`;
  const heartOf = (album: MediaNode) => {
    const fav = refToFavorite(refOf(album));
    return fav
      ? { favorited: isFavorited(fav, favorites), onHeart: () => void toggleFavorite(fav) }
      : null;
  };
  const items = (at: At) => {
    const ref = refOf(at.album);
    const heart = heartOf(at.album);
    return albumMenuItems(ref, {
      playNow: () => void playAlbumNode(at.album),
      playNext: () => void queueRef(ref, "PLAY_NEXT"),
      append: () => void queueRef(ref, "APPEND"),
      openInLibrary: () => openAlbumNode(at.album),
      saveToPreset: () => setPreset(at),
      addToPlaylist: () => setPlaylist(at),
      heart: heart ? { active: heart.favorited, toggle: heart.onHeart } : undefined,
    });
  };
  const popovers = (
    <>
      {menu && (
        <RowMenu
          title={menu.album.title}
          at={{ x: menu.x, y: menu.y }}
          onClose={() => setMenu(null)}
          items={items(menu)}
        />
      )}
      {preset && (
        <PresetPicker
          picker={{ node: { title: preset.album.title }, x: preset.x, y: preset.y }}
          onClose={() => setPreset(null)}
          onSave={async (slot, name) => {
            await saveRefToPreset(refOf(preset.album), slot, name);
            setPreset(null);
          }}
        />
      )}
      {playlist && (
        <AddToPlaylistPanel
          label={playlist.album.title}
          at={{ x: playlist.x, y: playlist.y }}
          onClose={() => setPlaylist(null)}
          resolve={async () => {
            // an album expands to its tracks, as the Library's own panel does
            const { album } = playlist;
            if (!album.serverUdn) return [];
            const kids = await tt.mediaBrowse(album.serverUdn, album.id, []);
            return kids
              .filter((k) => !k.isContainer)
              .map((k) => itemFromNode(k, album.serverUdn ?? null, album.serverName ?? null));
          }}
        />
      )}
    </>
  );
  return {
    menuKey: menu ? keyOf(menu.album) : null,
    openMenu: (album, e) => {
      e.preventDefault();
      e.stopPropagation();
      setMenu({ album, ...menuAt(e) });
    },
    heartOf,
    popovers,
  };
}
