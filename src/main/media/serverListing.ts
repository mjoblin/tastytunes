import type { MediaServerInfo } from "@shared/model";
import { ensureFresh, unlistedServers } from "./mediaIndex";
import { answersAgain, refreshServers } from "./upnpBrowser";

/**
 * THE MEDIA SERVERS, LISTED FOR THE WHOLE APP (one home, 0.20.0): every listing the app makes for
 * its own sake (as the streamer connects, as the Library opens, an agent's) freshens the indexes
 * and is said to the windows, so an open Library shows what any of them found.
 *
 * A SERVER THAT LEFT IS LOOKED FOR UNTIL IT IS BACK. The network coming back brings the streamer
 * back first and a media server some seconds later, so the one listing made as the streamer
 * connects missed it, and nothing asked again until the Library was opened anew: it stayed "not on
 * the network" beside a server that was. While one is missing, or the last listing failed, the
 * streamer is asked again after each of LOOK_AGAIN_MS, then once a LOOK_LATER_MS. An ask is one
 * small read of the streamer's own list, and the missing server's description where that names it;
 * the whole listing is made only once it answers.
 */

/** The waits before each ask while a server is missing: close together at first (a network coming
 *  back), then a minute apart for some ten minutes (a computer restarting). */
export const LOOK_AGAIN_MS: readonly number[] = [
  5_000,
  10_000,
  20_000,
  30_000,
  ...Array.from({ length: 10 }, () => 60_000),
];
/** The wait after those: it may be asleep, or gone for good. */
export const LOOK_LATER_MS = 5 * 60_000;

interface Deps {
  /** The connected streamer's host, or null. */
  host(): string | null;
  /** Tells the windows the servers listed now. */
  tell(servers: MediaServerInfo[]): void;
}
let deps: Deps = { host: () => null, tell: () => undefined };
let timer: ReturnType<typeof setTimeout> | null = null;
let tries = 0;
let failed = false;

export function initServerListing(d: Deps): void {
  deps = d;
}

/** The servers the streamer lists, the indexes freshened behind the answer. */
export async function listServers(host: string): Promise<MediaServerInfo[]> {
  try {
    const servers = await refreshServers(host);
    failed = false;
    ensureFresh(host, servers);
    deps.tell(servers);
    if (unlistedServers().length > 0) lookAgain();
    else rest();
    return servers;
  } catch (e) {
    failed = true;
    lookAgain();
    throw e;
  }
}

/** As the streamer connects: the looking starts over, its first asks close together again. */
export function listServersAnew(host: string): void {
  rest();
  void listServers(host).catch(() => undefined);
}

function rest(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  tries = 0;
}

function lookAgain(): void {
  if (timer) return;
  timer = setTimeout(() => void look(), LOOK_AGAIN_MS[tries] ?? LOOK_LATER_MS);
  timer.unref?.();
  tries++;
}

async function look(): Promise<void> {
  timer = null;
  const host = deps.host();
  // no streamer to ask: the next to connect starts over (listServersAnew)
  if (!host) return rest();
  const back = failed || (await answersAgain(host, unlistedServers()).catch(() => false));
  if (back) await listServers(host).catch(() => undefined);
  else lookAgain();
}
