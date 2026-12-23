// AN ID IN HAND MAY HAVE MOVED, both ways round, in one home. The streamer's own USB server gives
// every object a new id across a standby and a replug, and a media server does when its library is
// read again, so an id from a listing, a favorite or the window's index can name nothing by the
// time it is used. freshObjectId asks before the id is used; withCurrentIds goes once more when the
// server answered that it is gone.
import type { MediaIndexPools, MediaNode } from "@shared/model";
import { nameKey } from "@shared/keys";
import { currentIdFor, pools as indexPools, poolsKept, revalidate } from "./mediaIndex";
import { ObjectGoneError } from "./upnpBrowser";

/** The node of an id in a server's index, or null. */
export const nodeIn = (pool: MediaIndexPools, id: string): MediaNode | null =>
  pool.albums.find((n) => n.id === id) ??
  pool.tracks.find((n) => n.id === id) ??
  pool.artists.find((n) => n.id === id) ??
  null;

/**
 * BEFORE AN ID IS USED: the server's index is asked whether its ids still stand (one that does
 * answers at once), and when it was built again the same thing is found in it by content and its new
 * id answered, or `gone` with its title when it wasn't found.
 */
export async function freshObjectId(
  host: string,
  udn: string,
  id: string,
): Promise<{ id: string } | { gone: string }> {
  // as the id's own index names it, one being rebuilt included: that rebuild is often why it moved
  const before = poolsKept().find((p) => p.udn === udn);
  const node = before ? nodeIn(before, id) : null;
  if (!(await revalidate(host, udn, id))) return { id };
  const after = indexPools().find((p) => p.udn === udn);
  const again =
    node && after
      ? (node.isContainer ? [...after.albums, ...after.artists] : after.tracks).find(
          (n) =>
            nameKey(n.title) === nameKey(node.title) &&
            nameKey(n.artist) === nameKey(node.artist) &&
            (node.isContainer || nameKey(n.album) === nameKey(node.album)),
        )
      : null;
  return again ? { id: again.id } : { gone: node?.title ?? id };
}

/**
 * ONCE MORE UNDER THE CURRENT IDS: a play or a preset save whose id its server answered as gone
 * (upnpBrowser's ObjectGoneError) goes again with the same album's and track's current ids, found by
 * a rebuild of that server's index (mediaIndex.currentIdFor); with none found the refusal stands,
 * and the caller says so.
 */
export async function withCurrentIds<T>(
  host: () => string,
  serverUdn: string,
  id: string,
  from: string | undefined,
  act: (id: string, from?: string) => Promise<T>,
): Promise<T> {
  try {
    return await act(id, from);
  } catch (e) {
    if (!(e instanceof ObjectGoneError)) throw e;
    const at = host();
    const now = await currentIdFor(at, serverUdn, id);
    const nowFrom = from == null ? undefined : await currentIdFor(at, serverUdn, from);
    if (now == null || nowFrom === null) throw e;
    return act(now, nowFrom);
  }
}
