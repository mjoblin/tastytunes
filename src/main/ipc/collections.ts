import { IPC } from "@shared/ipc";
import type { ContentRef, Favorite, Playlist, PlaylistItem, RecentTrack } from "@shared/model";
import { deviceManager } from "../app/runtime";
import { isPanelSender, notePanelActivationEnd, notePanelActivationStart } from "../app/tray";
import { getRecents } from "../data/recents";
import { decorateRecents, setRecentArtNotifier } from "../lookups/recentArt";
import { passingCover, setPassingCoverNotifier } from "../lookups/passingCover";
import { handle } from "../app/guard";

/** The collections: recently played, favorites, playlists and the queue restore. (Split out of index.ts's registerIpc in the 0.11.0 sweep.) */
export function registerCollectionsIpc(): void {
  handle(IPC.getRecents, () => decorateRecents(getRecents()));
  handle(IPC.recentCover, (_e, key: string) =>
    typeof key === "string" ? passingCover(key, () => deviceManager.snapshot()) : null,
  );
  setRecentArtNotifier((key) => deviceManager.collections.captured(key));
  setPassingCoverNotifier((key) => deviceManager.collections.coverFound(key));
  handle(IPC.clearRecents, () => deviceManager.collections.clearRecents());
  handle(IPC.recentsRestore, (_e, list: RecentTrack[]) =>
    deviceManager.collections.recentsRestore(list),
  );
  handle(IPC.favoriteAdd, (_e, fav: Favorite) => deviceManager.collections.favoriteAdd(fav));
  handle(IPC.favoriteRemove, (_e, key: string) => deviceManager.collections.favoriteRemove(key));
  handle(IPC.favoriteUpdate, (_e, key: string, patch: Partial<Favorite>) =>
    deviceManager.collections.favoriteUpdate(key, patch),
  );
  handle(IPC.playlistCreate, (_e, name: string, items: PlaylistItem[]) =>
    deviceManager.collections.playlistCreate(name, items),
  );
  handle(IPC.playlistRename, (_e, id: string, name: string) =>
    deviceManager.collections.playlistRename(id, name),
  );
  handle(IPC.playlistDelete, (_e, id: string) => deviceManager.collections.playlistDelete(id));
  handle(IPC.playlistRestore, (_e, playlist: Playlist) =>
    deviceManager.collections.playlistRestore(playlist),
  );
  handle(IPC.queueRestore, (_e, ref: ContentRef, position: number) =>
    deviceManager.queueRestore(ref, position),
  );
  handle(IPC.playlistSetItems, (_e, id: string, items: PlaylistItem[]) =>
    deviceManager.collections.playlistSetItems(id, items),
  );
  handle(IPC.playlistAppend, (_e, id: string, items: PlaylistItem[]) =>
    deviceManager.collections.playlistAppend(id, items),
  );
  // The tray panel gets special handling around this one verb, and it's
  // identified by its SENDER rather than by anything it tells us: a run started
  // from the panel holds the panel open against an accidental blur, and if the
  // panel was deliberately closed mid-run its report becomes an OS
  // notification. See tray.ts for the ruling.
  handle(IPC.playlistActivate, async (e, id: string) => {
    const fromPanel = isPanelSender(e.sender);
    if (fromPanel) notePanelActivationStart(id);
    try {
      const result = await deviceManager.playlistActivate(id);
      if (fromPanel) notePanelActivationEnd(result);
      return result;
    } catch (err) {
      if (fromPanel) notePanelActivationEnd(null);
      throw err;
    }
  });
  handle(IPC.playlistActivateCancel, () => deviceManager.cancelPlaylistActivation());
}
