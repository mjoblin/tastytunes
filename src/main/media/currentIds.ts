// AN ID IN HAND MAY HAVE MOVED, both ways round, in one home. The streamer's own USB server gives
// every object a new id across a standby and a replug, and a media server does when its library is
// read again, so an id from a listing, a favorite or the window's index can name nothing by the
// time it is used. freshObjectId asks before the id is used; withCurrentIds goes once more when the
// server answered that it is gone.
import { usbServer, type MediaIndexPools, type MediaNode } from "@shared/model";
import { nameKey } from "@shared/keys";
import {
  currentIdFor,
  pools as indexPools,
  poolsKept,
  revalidate,
  serverKnown,
} from "./mediaIndex";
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
 * THE ID A PLAY STARTS FROM (0.19.0). The streamer's own drive names its things by where they sit,
 * so once the drive has changed an id can name another album: its index is asked first. Any other
 * server's id is used as it is and looked for again only when it is refused: asked first, a play
 * would wait out a whole index whenever the library had been read again.
 */
export async function idForPlay(
  host: string,
  udn: string,
  id: string,
): Promise<{ id: string } | { gone: string }> {
  const server = serverKnown(udn);
  return server && usbServer(server) ? freshObjectId(host, udn, id) : { id };
}

/**
 * ONCE MORE UNDER THE CURRENT ID: a play or a preset save whose id its server answered as gone
 * (upnpBrowser's ObjectGoneError) goes again with the same thing's current id, found by a rebuild
 * of that server's index (mediaIndex.currentIdFor); with none found the refusal stands, and the
 * caller says so.
 */
export async function withCurrentIds<T>(
  host: () => string,
  serverUdn: string,
  id: string,
  act: (id: string) => Promise<T>,
): Promise<T> {
  try {
    return await act(id);
  } catch (e) {
    if (!(e instanceof ObjectGoneError)) throw e;
    const now = await currentIdFor(host(), serverUdn, id);
    if (now == null) throw e;
    return act(now);
  }
}
