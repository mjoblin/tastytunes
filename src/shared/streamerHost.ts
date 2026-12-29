/**
 * THE STREAMER'S ADDRESS AS SOMEONE TYPES OR PASTES IT: a browser's address bar gives
 * "http://192.168.1.42/", which was dialed as it stood and never answered. The host alone, with a
 * port of its own kept and the standard one (80) dropped, so it is the same address the streamer
 * is found by.
 */
export function streamerHost(typed: string): string {
  const host = typed
    .trim()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
    .replace(/[/?#].*$/, "")
    .trim();
  return host.replace(/^([^:]+):80$/, "$1") || typed.trim();
}

/**
 * WHETHER THE STREAMER THAT ANSWERS IS ANOTHER THAN THE ONE MEANT (0.20.0), by the udn it says. An
 * address is only where a streamer was last seen: a router can give it to another one, which then
 * took the command meant for the first. One that doesn't say its udn is taken as the one meant, so
 * a model or firmware without it works by its address alone, and "uuid:X" is X (device/discovery).
 */
export function isAnotherStreamer(
  says: string | null | undefined,
  meant: string | null | undefined,
): boolean {
  const bare = (udn: string): string => udn.toLowerCase().replace(/^uuid:/, "");
  return !!says && !!meant && bare(says) !== bare(meant);
}

/** Whether a streamer in a list is the one connected to: by the udn each says, and by the address
 *  when one doesn't say. The same streamer can be connected to by its name, or by a second address,
 *  and by its address alone it was then listed twice, once as another to switch to. */
export function isThisStreamer(
  listed: { udn?: string | null; host: string },
  connected: { udn?: string | null; host: string | null },
): boolean {
  if (connected.host == null) return false;
  if (listed.udn && connected.udn) return !isAnotherStreamer(listed.udn, connected.udn);
  return listed.host === connected.host;
}
