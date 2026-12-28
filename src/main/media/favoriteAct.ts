// A MEDIA FAVORITE, FOUND AND ACTED ON, IN ONE HOME (0.19.0: the window's Favorites and Search, a
// second screen's Favorites and the agents' play_favorite; the window had its own).
import {
  copiesOf,
  favoriteMatchesNode,
  heartFacts,
  nodeFacts,
  usbServer,
  type Favorite,
  type FavoriteAct,
  type FavoriteActed,
  type FavoriteMedia,
  type MediaNode,
  type MediaServerInfo,
} from "@shared/model";
import { playAlbum, type AlbumPlayer } from "./albumPlay";
import { idForPlay, withCurrentIds } from "./currentIds";
import { searchIndex, searchServer, standsOnDrive } from "./mediaIndex";
import {
  LargeQueueError,
  listContainer,
  ObjectGoneError,
  presetSave,
  probeObject,
  refreshServers,
} from "./upnpBrowser";

/** Where a favorite was found: under its own id on its own server, or by a search. */
export type FavoriteFound = FavoriteActed & { by?: "id" | "search" };

/**
 * Its own server's stored id first (ids rot, so a failure is expected and falls through; a large
 * queue's question never does). Then each server by content, its own first and those that can't be
 * searched last: the heart's own copy where a server holds two (0.13.0). Found on its own server
 * under another id, the heart is told through `heal`, so the next play takes the short way; found
 * on another server while its own is away, that copy plays and the heart stays on its own.
 */
export async function actOnFavorite(
  on: AlbumPlayer,
  fav: FavoriteMedia,
  act: FavoriteAct,
  opts: { confirmLarge?: boolean; heal?: (patch: Partial<Favorite>) => void } = {},
): Promise<FavoriteFound> {
  const servers = await refreshServers(on.host).catch((): MediaServerInfo[] => []);
  if (servers.length === 0) return { result: "no-server" };
  const run = (udn: string, id: string): Promise<string> =>
    doAct(on, fav, act, udn, id, opts.confirmLarge === true);
  const own = servers.find((s) => s.udn === fav.serverUdn);
  if (own && fav.objectId) {
    try {
      const held = await idForPlay(on.host, own.udn, fav.objectId);
      if ("id" in held) {
        const objectId = await run(own.udn, held.id);
        const moved = objectId !== fav.objectId;
        if (moved) opts.heal?.({ objectId });
        return {
          result: moved ? "healed" : "ok",
          by: "id",
          serverUdn: own.udn,
          serverName: own.name,
          objectId,
        };
      }
    } catch (e) {
      if (e instanceof LargeQueueError) throw e;
    }
  }
  const place = (s: MediaServerInfo): number => (s === own ? 0 : s.searchable ? 1 : 2);
  for (const server of [...servers].sort((a, b) => place(a) - place(b))) {
    try {
      const found = await heldBy(on, fav, act, server);
      if (!found) continue;
      const objectId = await run(server.udn, found.id);
      const at = { serverUdn: server.udn, serverName: server.name, objectId };
      if (fav.serverUdn != null && fav.serverUdn !== server.udn)
        return { result: "ok", by: "search", ...at };
      opts.heal?.({
        ...at,
        artUrl: fav.artUrl ?? found.artUrl,
        // a heart made where no length was known would otherwise show none forever
        durationSecs: fav.durationSecs ?? found.durationSecs,
        titlePath: null, // the way there led to the old id
      });
      return { result: "healed", by: "search", ...at };
    } catch (e) {
      if (e instanceof LargeQueueError) throw e;
      // this server's search or its copy failed: the next one
    }
  }
  return { result: "missing" };
}

/**
 * The favorite on this server, by its content, or null. On a server that can't be searched (the
 * streamer's own drive) only its index is looked in (0.20.0), nothing listed or walked, and the
 * drive itself is asked one thing, when its index holds a match: whether it still has that id.
 */
async function heldBy(
  on: AlbumPlayer,
  fav: FavoriteMedia,
  act: FavoriteAct,
  server: MediaServerInfo,
): Promise<MediaNode | null> {
  const among = (items: readonly MediaNode[]): MediaNode | null =>
    copiesOf(
      heartFacts(fav),
      items.filter((n) => favoriteMatchesNode(fav, n)),
      nodeFacts,
    )[0] ?? null;
  if (server.searchable) return among((await searchServer(on.host, server.udn, fav.title)).items);
  const indexed = (): MediaNode | null => among(searchIndex(server.udn, fav.title)?.items ?? []);
  const found = indexed();
  if (!found || !usbServer(server)) return found;
  // the drive answers only while the streamer is awake, and a wake gives everything on it a new id
  if (act.kind !== "find") await on.ensureAwake();
  return (await standsOnDrive(on.host, server, found.id)) ? indexed() : null;
}

/** The act on the favorite under this id, answering the id it landed on; throws when it didn't. */
async function doAct(
  on: AlbumPlayer,
  fav: FavoriteMedia,
  act: FavoriteAct,
  udn: string,
  id: string,
  confirmLarge: boolean,
): Promise<string> {
  if (act.kind === "find") {
    const there =
      fav.kind === "album"
        ? await listContainer(on.host, udn, id)
        : await probeObject(on.host, udn, id);
    if (there === "missing") throw new ObjectGoneError(id);
    if (there === "unreachable") throw new Error("the media server did not answer");
    return id;
  }
  if (act.kind === "play" && fav.kind === "album") {
    const played = await playAlbum(on, udn, id, {
      titlePath: fav.titlePath ?? undefined,
      confirmLarge,
    });
    if (!played.ok) throw new ObjectGoneError(id);
    return played.id;
  }
  return withCurrentIds(
    () => on.host,
    udn,
    id,
    async (at) => {
      if (act.kind === "preset") {
        const write = (): Promise<unknown> => presetSave(on.host, udn, at, act.slot);
        await (on.savePreset?.(act.slot, write) ?? write());
      } else {
        await on.ensureAwake();
        const action = act.kind === "play" ? "PLAY_NOW" : act.action;
        await on.queueAdd(udn, at, action, undefined, { confirmLarge });
      }
      return at;
    },
  );
}
