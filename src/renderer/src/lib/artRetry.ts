import { WHOLE_ART } from "@shared/artUrl";

/**
 * A PICTURE THAT FAILS IS ASKED FOR AGAIN before the failure is believed (components/media/ArtImage,
 * hooks/useArtLoadable): twice, a beat apart, with a query the browser hasn't seen so it asks the
 * server rather than hand back the failure. A server's picture (its address, or as the app draws it:
 * artSrc's drawSrc) is retried, and so is
 * the display server's own (/art/<id>, on the page another screen opens), which keeps no failure,
 * so a second ask can work; a data URL, a blob or the thumbnail cache's never is. SO IS A PICTURE A
 * READ HANDED THE PAGE (/api/picture, Liner Notes' covers): its first ask can fail where a second
 * works (the Cover Art Archive slow or refusing for a moment, or the picture asked before the read
 * that names it has answered, its remembered answer drawn first), and a failure there was kept
 * until the screen was opened again (an artist's albums, some covers a plain disc).
 */
// AND A LATE ASK (0.18.0): a third, twenty seconds on, for a picture whose first asks fell in a
// burst the server was still working through (a row of covers drawn while the rest of the screen
// was asked); the fallback shows while it waits, and a cover the archive doesn't have answers its
// remembered "not there" at once (lookups/artFetch).
export const ART_RETRY_MS = [1500, 4000, 20000] as const;

/** The waits a failed picture has before it is given up on. The late one is only for a picture with
 *  nowhere else to be looked for: one that has (the library's, its album's from another) is looked for
 *  there after the first two, and its own is back once its server answers (hooks/useArtBack). */
export const retriesOf = (elsewhere: boolean): readonly number[] =>
  elsewhere ? ART_RETRY_MS.slice(0, 2) : ART_RETRY_MS;

/** Whether a failed picture is worth asking for again. */
export const artRetriable = (url: string): boolean =>
  /^https?:/i.test(url) ||
  url.startsWith(WHOLE_ART) ||
  url.startsWith("/art/") ||
  url.startsWith("/api/picture?");

/** The address of the `n`th retry (0 is the first ask, as it is). */
export const artRetryUrl = (url: string, n: number): string =>
  n > 0 && artRetriable(url) ? `${url}${url.includes("?") ? "&" : "?"}tt_retry=${n}` : url;
