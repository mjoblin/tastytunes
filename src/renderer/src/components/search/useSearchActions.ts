// WHAT A SEARCH RESULT'S CLICK DOES (moved out of SearchScreen.tsx as it was, 0.16.0's tidy): a library
// result and a favorite, each delegating to the helper its own screen uses.
import type { Favorite, FavoriteMedia, MediaItemAction, MediaNode } from "@shared/model";
import { useStore } from "@/store";
import { libraryWrite } from "@/components/library/libraryWrite";
import { favoriteAct, type FavoriteOutcome } from "@/lib/favorites";
import { openArtist } from "@/lib/openArtist";
import { addToQueue } from "@/lib/queueEdits";
import { playStation } from "@/lib/radio";
import { nodeKind } from "./searchKit";

export function useSearchActions(): {
  playNode(node: MediaNode): void;
  queueNode(node: MediaNode, action: MediaItemAction): void;
  openFavorite(f: Favorite): void;
  queueFavorite(f: FavoriteMedia, action: "PLAY_NEXT" | "APPEND" | "REPLACE"): void;
} {
  const openInLibrary = useStore((s) => s.openInLibrary);
  const showToast = useStore((s) => s.showToast);

  // ---- actions. Every one delegates to the same helper its own screen uses.

  /** A library result's write to the queue, whichever verb sent it: as the Library's own, a library
   *  that is away or a write that didn't land is said (0.20.0). */
  const queueNode = (node: MediaNode, action: MediaItemAction): void => {
    const udn = node.serverUdn;
    if (!udn) return;
    const say = (text: string): void => showToast({ kind: "error", text });
    void libraryWrite([udn], say, () =>
      addToQueue([{ serverUdn: udn, objectId: node.id }], action, {
        title: node.title,
        container: node.isContainer,
      }),
    );
  };

  const playNode = (node: MediaNode): void => {
    const udn = node.serverUdn;
    if (!udn) return;
    // an ARTIST opens their page in the Library (2026-10-11): Search's results are the indexes',
    // and the page is built from them, the same on every server
    if (nodeKind(node) === "artist") {
      void openArtist(node.title);
      return;
    }
    if (node.isContainer) {
      openInLibrary({
        serverUdn: udn,
        objectId: node.id,
        titlePath: [node.title],
        title: node.title,
        upnpClass: node.upnpClass,
        fromSearch: true,
      });
      return;
    }
    queueNode(node, "PLAY_NOW");
  };

  const sayMissing = (f: FavoriteMedia, { result }: FavoriteOutcome): void => {
    if (result === "missing" || result === "no-server")
      showToast({ kind: "error", text: `Couldn't find “${f.title}”` });
  };
  const queueFavorite = (f: FavoriteMedia, action: "PLAY_NEXT" | "APPEND" | "REPLACE"): void =>
    void favoriteAct(f, { kind: "queue", action }).then((at) => sayMissing(f, at));

  const openFavorite = (f: Favorite): void => {
    if (f.kind === "station") {
      void playStation({ url: f.url, name: f.name, favicon: f.favicon });
      return;
    }
    const media = f;
    const album = media.kind === "album";
    void favoriteAct(media, { kind: album ? "find" : "play" }).then((at) => {
      sayMissing(media, at);
      if (!album || !("objectId" in at)) return;
      openInLibrary({
        serverUdn: at.serverUdn,
        objectId: at.objectId,
        titlePath: media.titlePath ?? [media.title],
        title: media.title,
        fromSearch: true,
      });
    });
  };

  return { playNode, queueNode, openFavorite, queueFavorite };
}
