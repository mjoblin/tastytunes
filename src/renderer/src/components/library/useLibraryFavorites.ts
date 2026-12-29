import { type FavoriteMedia, type MediaNode } from "@shared/model";
import { useStore } from "@/store";
import { isFavorited, setFavorites, toggleFavorite } from "@/lib/favorites";

// The Library's FAVORITES, lifted out of LibraryScreen (2026-09-13, the fourth
// lift of the screen's hygiene round): a node as a favorite payload with its
// resolution hints, whether a node is a favorite, and the hearts, single and
// batched (one aggregate undo entry for the lot). The screen keeps the trail
// titles (its synthetic crumb ids are known there) and hands them in.

export function useLibraryFavorites(d: {
  serverUdn: string | null;
  serverName: string | null;
  searchMode: boolean;
  /** The current trail's titles, the synthetic crumbs stripped. */
  pathTitles: string[];
  albumNode: MediaNode | null;
  albumArtist: string | null;
  albumArt: string | null;
}) {
  const { serverUdn, serverName, searchMode, pathTitles, albumNode, albumArtist, albumArt } = d;
  const favorites = useStore((s) => s.favorites);
  /**
   * A library node as a favorite payload. Content identity + resolution
   * hints: the entered album's titlePath is the current trail (it already
   * ends in the album); a listed node appends its own title. Search results
   * carry no trustworthy trail (their true folder is unknown) — null.
   */
  const mediaFav = (node: MediaNode): Omit<FavoriteMedia, "addedAt"> => ({
    kind: node.isContainer ? "album" : "track",
    title: node.title,
    artist: node === albumNode ? (albumArtist ?? node.artist) : node.artist,
    album: node.isContainer ? null : node.album,
    artUrl: node === albumNode ? (albumArt ?? node.artUrl) : node.artUrl,
    serverUdn: node.serverUdn ?? serverUdn,
    serverName: node.serverName ?? serverName,
    objectId: node.id,
    titlePath: searchMode
      ? null
      : node === albumNode
        ? pathTitles
        : node.isContainer
          ? [...pathTitles, node.title]
          : pathTitles,
    durationSecs: node.isContainer ? null : node.durationSecs,
    // which copy (0.13.0): a heart is per copy, and two copies on one server differ by format
    rate: node.format?.rate ?? null,
    bits: node.format?.bits ?? null,
  });
  const nodeFavorited = (node: MediaNode): boolean => isFavorited(mediaFav(node), favorites);
  const heartNode = (node: MediaNode): void => void toggleFavorite(mediaFav(node));
  /** The batch heart verbs: one undo entry for the lot. */
  const heartNodes = (nodes: MediaNode[], allIn: boolean): void =>
    void setFavorites(nodes.map(mediaFav), !allIn);

  return { nodeFavorited, heartNode, heartNodes };
}
