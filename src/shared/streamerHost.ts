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
