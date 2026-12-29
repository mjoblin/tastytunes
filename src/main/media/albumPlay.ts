// PLAYING AN ALBUM, IN ONE HOME (0.19.0). The window's Play, its Play album from here, a favorite
// album, a second screen's and the agents' each woke the streamer, listed the album and queued it,
// each a little differently. They ask this now.
import {
  orderTracks,
  type AlbumPlayed,
  type MediaNode,
  type MediaQueueAction,
} from "@shared/model";
import { idForPlay } from "./currentIds";
import { currentIdFor } from "./mediaIndex";
import { containerAt, listContainer, ObjectGoneError, probeObject } from "./upnpBrowser";

/** The streamer an album is played on: the window's (app/runtime streamerPlayer), or the one an
 *  agent's call names (servers/mcp Target). */
export interface AlbumPlayer {
  host: string;
  ensureAwake(): Promise<void>;
  queueAdd(
    serverUdn: string,
    objectId: string,
    action: MediaQueueAction,
    playFromId?: string,
    opts?: { confirmLarge?: boolean },
  ): Promise<void>;
  /** A save to a preset slot, by the request that makes it (DeviceManager.savePreset): the window's
   *  streamer alone, whose presets the app keeps. */
  savePreset?(slot: number, write: () => Promise<unknown>): Promise<void>;
}

export interface AlbumPlayOptions {
  /** The track to start from, of the album's own tracks in album order; none is the first of the
   *  server's listing, the order the streamer queues, so that nothing before it goes unheard. */
  pick?: (tracks: MediaNode[]) => MediaNode | null;
  /** The titles that lead to it from the server's root, for a container no index holds. */
  titlePath?: readonly string[];
  /** The person agreed to a queue over LARGE_QUEUE_TRACKS; without it, LargeQueueError. */
  confirmLarge?: boolean;
}

/**
 * The queue replaced with an album, playing from its first track or the one `pick` names. Both ids
 * come from the album's OWN listing: a pooled or searched track's parent is the search scope, the
 * whole library on some servers. The streamer is woken first, since the album can be on its own
 * drive. An id that moved is found again (media/currentIds), then by the titles that lead to it.
 * A container with no tracks of its own is queued whole. Throws when the streamer or the media
 * server doesn't answer, and LargeQueueError.
 */
export async function playAlbum(
  on: AlbumPlayer,
  serverUdn: string,
  objectId: string,
  opts: AlbumPlayOptions = {},
): Promise<AlbumPlayed> {
  await on.ensureAwake();
  const held = await idForPlay(on.host, serverUdn, objectId);
  const first = "id" in held ? await playFrom(on, serverUdn, held.id, opts) : null;
  if (first) return first;
  const now =
    (await currentIdFor(on.host, serverUdn, objectId)) ??
    (opts.titlePath?.length ? await containerAt(on.host, serverUdn, opts.titlePath) : null);
  const again = now == null ? null : await playFrom(on, serverUdn, now, opts);
  return again ?? { ok: false, why: "gone", tracks: 0 };
}

/** The album under this id, or null when its server no longer has it. */
async function playFrom(
  on: AlbumPlayer,
  serverUdn: string,
  id: string,
  { pick, confirmLarge = false }: AlbumPlayOptions,
): Promise<AlbumPlayed | null> {
  const listed = await listContainer(on.host, serverUdn, id);
  if (listed === "missing") return null;
  if (typeof listed === "string") throw new Error("the media server did not answer");
  const own = listed.filter((n) => !n.isContainer);
  const tracks = orderTracks(own);
  const start = pick ? pick(tracks) : (own[0] ?? null);
  if (pick && !start) {
    // a server can answer an id it no longer has with an empty listing rather than a refusal
    if (own.length === 0 && (await probeObject(on.host, serverUdn, id)) === "missing") return null;
    return { ok: false, why: "no-track", tracks: tracks.length };
  }
  try {
    if (start) await on.queueAdd(serverUdn, id, "PLAY_FROM_HERE", start.id, { confirmLarge });
    else await on.queueAdd(serverUdn, id, "REPLACE", undefined, { confirmLarge });
  } catch (e) {
    if (e instanceof ObjectGoneError) return null;
    throw e;
  }
  return {
    ok: true,
    id,
    from: start ? { title: start.title, place: tracks.indexOf(start) + 1 } : null,
  };
}
