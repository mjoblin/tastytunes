import { addressOf } from "@/lib/artSrc";

/**
 * WHAT WENT UNANSWERED IS ASKED FOR AGAIN ONCE ITS SERVICE ANSWERS (0.20.0). Every ask had a few
 * tries of its own over about a minute and then waited for the view to be opened again, so whatever
 * was on screen through a longer outage (the internet down, a router starting up) stayed empty after
 * it: lyrics, notes, a discography, the stations, the new releases, missing covers. A view whose own
 * tries are spent leaves its ask here while it is shown.
 *
 * ONE ASK FINDS OUT, THE REST FOLLOW: every SCOUT_MS the ask that has waited longest is made, and
 * any answer from its service, whoever asked, sends the others. So a service that is down is asked
 * one thing every two minutes, however much is waiting, and a screen fills at once when it is back.
 * An answer sends them at most once in WAKE_APART_MS: what is asked and fails again waits again, and
 * must not go round with the answers of others.
 */
export type Service =
  "musicbrainz" | "lrclib" | "listenbrainz" | "stations" | "library" | `pictures ${string}`;

/** The pictures of one server, by its address: another's being away says nothing of it. A second
 *  screen's by id (/art/) come from the app. */
export function picturesFrom(src: string | null): Service {
  const at = addressOf(src);
  return `pictures ${at && URL.canParse(at) ? new URL(at).host : "app"}`;
}

export const SCOUT_MS = 120_000;
export const WAKE_APART_MS = 15_000;

interface Waiting {
  asks: Set<() => void>;
  scout: ReturnType<typeof setTimeout> | null;
  wokenAt: number;
}
const services = new Map<Service, Waiting>();

const of = (service: Service): Waiting => {
  let w = services.get(service);
  if (!w) services.set(service, (w = { asks: new Set(), scout: null, wokenAt: -Infinity }));
  return w;
};

function watch(w: Waiting): void {
  if (w.asks.size === 0) {
    if (w.scout) clearTimeout(w.scout);
    w.scout = null;
    return;
  }
  w.scout ??= setTimeout(() => {
    w.scout = null;
    const [longest] = w.asks;
    w.asks.delete(longest);
    longest();
    watch(w);
  }, SCOUT_MS);
}

/** Every ask waiting on it made now, each once (one that fails waits again by asking to). */
function wake(w: Waiting): void {
  const asks = [...w.asks];
  if (asks.length === 0) return;
  w.asks.clear();
  w.wokenAt = performance.now();
  watch(w);
  for (const ask of asks) ask();
}

/** Makes `ask`, once, when the service is heard from again; returns what lets it go (the view
 *  closed, or showing something else). */
export function whenBack(service: Service, ask: () => void): () => void {
  const w = of(service);
  // an ask of its own each time, so two views waiting with one function are two
  const once = (): void => ask();
  w.asks.add(once);
  watch(w);
  return () => {
    w.asks.delete(once);
    watch(w);
  };
}

/** The service answered: whatever waits on it is asked for now. */
export function heardFrom(service: Service): void {
  const w = services.get(service);
  if (w && performance.now() - w.wokenAt >= WAKE_APART_MS) wake(w);
}

/** A way out is back: this device's network or a second screen's app, and everything that waits is
 *  asked for now; or the streamer or a media server, and what comes from those is (`near`): the
 *  library's folders and the pictures. */
export function isBack(near?: "near"): void {
  for (const [service, w] of services)
    if (!near || service === "library" || service.startsWith("pictures ")) wake(w);
}
