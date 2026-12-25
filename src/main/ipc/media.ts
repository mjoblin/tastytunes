import { IPC } from "@shared/ipc";
import {
  albumStart,
  favoriteKey,
  type AlbumStart,
  type ContentRef,
  type FavoriteAct,
  type FavoriteMedia,
  type MediaInfoQuery,
  type MediaItemAction,
} from "@shared/model";
import { deviceManager, streamerHost, streamerPlayer } from "../app/runtime";
import { broadcastSettings } from "../app/broadcast";
import { getSettings, updateSettings } from "../data/persist";
import { playAlbum } from "../media/albumPlay";
import { withCurrentIds } from "../media/currentIds";
import { actOnFavorite } from "../media/favoriteAct";
import * as mediaIndex from "../media/mediaIndex";
import { lookupMediaInfo } from "../media/mediaInfo";
import { listRecentCandidates } from "../media/recentList";
import { browse as mediaBrowse, presetSave, refreshServers } from "../media/upnpBrowser";
import { handle } from "../app/guard";

/** The media browser: servers, the indexes, browse, search, queueing, presets from the library, content resolve and the info lookups. (Split out of index.ts's registerIpc in the 0.11.0 sweep.) */
export function registerMediaIpc(): void {
  // Media browser — every call needs the connected streamer's host.
  handle(IPC.mediaServers, async () => {
    const servers = await refreshServers(streamerHost());
    // Fire-and-forget freshness: Tier A indexes build/rebuild in the
    // background whenever the Library lists servers; statuses push as they go.
    mediaIndex.ensureFresh(streamerHost(), servers);
    return servers;
  });
  handle(IPC.mediaIndexRebuild, async (_e, serverUdn: string) => {
    const servers = await refreshServers(streamerHost());
    const server = servers.find((x) => x.udn === serverUdn);
    if (server) await mediaIndex.rebuild(streamerHost(), server);
  });
  handle(IPC.mediaIndexRemove, (_e, serverUdn: unknown) => {
    if (typeof serverUdn === "string" && serverUdn) mediaIndex.removeIndex(serverUdn);
  });
  // a server's own Recently added list: chosen, off, or back to the one found by its name
  handle(IPC.setRecentlyAddedList, async (_e, serverUdn: unknown, choice: unknown) => {
    if (typeof serverUdn !== "string" || !serverUdn) return;
    const lists = { ...getSettings().recentlyAddedLists };
    if (choice === null) delete lists[serverUdn];
    else if (choice === "off") lists[serverUdn] = "off";
    else if (
      choice != null &&
      typeof choice === "object" &&
      "id" in choice &&
      "title" in choice &&
      "titlePath" in choice &&
      typeof choice.id === "string" &&
      typeof choice.title === "string" &&
      Array.isArray(choice.titlePath) &&
      choice.titlePath.every((t) => typeof t === "string")
    )
      lists[serverUdn] = { id: choice.id, title: choice.title, titlePath: choice.titlePath };
    else return;
    broadcastSettings(updateSettings({ recentlyAddedLists: lists }));
    await mediaIndex.refreshRecentList(streamerHost(), serverUdn);
  });
  // the folders Settings › Libraries offers as a server's own list
  handle(IPC.recentListCandidates, async (_e, serverUdn: unknown) => {
    if (typeof serverUdn !== "string") return [];
    const servers = await refreshServers(streamerHost());
    const server = servers.find((x) => x.udn === serverUdn);
    return server ? listRecentCandidates(streamerHost(), server) : [];
  });
  handle(IPC.mediaBrowse, (_e, serverUdn: string, objectId: string | null, titlePath: string[]) =>
    mediaBrowse(streamerHost(), serverUdn, objectId, titlePath),
  );
  handle(IPC.mediaSearch, (_e, serverUdn: string, query: string) =>
    // Index-first: a fresh local index answers instantly; live search covers
    // the rest (building, Tier C, or no index yet).
    mediaIndex.searchServer(streamerHost(), serverUdn, query),
  );
  handle(IPC.mediaSearchAll, (_e, query: string) => mediaIndex.searchAllIndexes(query));
  handle(IPC.mediaIndexPools, () => mediaIndex.pools());
  handle(
    IPC.mediaQueueAdd,
    async (
      _e,
      serverUdn: string,
      objectId: string,
      action: MediaItemAction,
      confirmLarge?: boolean,
    ) => {
      // awake before the ids are checked too, which can browse the streamer's own drive (the
      // queue write itself wakes it in any case: DeviceManager.queueAdd)
      await deviceManager.ensureAwake();
      const opts = { confirmLarge: confirmLarge === true };
      return withCurrentIds(streamerHost, serverUdn, objectId, (id) =>
        deviceManager.queueAdd(serverUdn, id, action, undefined, opts),
      );
    },
  );
  handle(
    IPC.mediaAlbumPlay,
    (
      _e,
      serverUdn: string,
      objectId: string,
      opts?: { from?: AlbumStart; titlePath?: string[] },
      confirmLarge?: boolean,
    ) => {
      const from = opts?.from;
      return playAlbum(streamerPlayer(), serverUdn, objectId, {
        pick: from && ((tracks) => albumStart(tracks, from)),
        titlePath: opts?.titlePath,
        confirmLarge: confirmLarge === true,
      });
    },
  );
  handle(IPC.favoriteAct, (_e, fav: FavoriteMedia, act: FavoriteAct, confirmLarge?: boolean) =>
    actOnFavorite(streamerPlayer(), fav, act, {
      confirmLarge: confirmLarge === true,
      heal: (patch) => void deviceManager.collections.favoriteUpdate(favoriteKey(fav), patch),
    }),
  );
  handle(IPC.mediaPresetSave, (_e, serverUdn: string, objectId: string, slot: number) =>
    withCurrentIds(streamerHost, serverUdn, objectId, (id) =>
      presetSave(streamerHost(), serverUdn, id, slot),
    ),
  );
  handle(IPC.contentResolve, (_e, ref: ContentRef) => deviceManager.contentResolve(ref));
  handle(IPC.mediaNodeInfo, (_e, query: MediaInfoQuery, purpose: unknown) => {
    const conn = deviceManager.connectionNow;
    // anything but an explicit act is a show: a show never rebuilds an index
    return lookupMediaInfo(
      conn.phase === "connected" ? conn.host : null,
      query,
      purpose === "act" ? "act" : "show",
    );
  });
}
