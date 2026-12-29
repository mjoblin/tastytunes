import { nameKey } from "./keys";

/**
 * OPEN IN A STREAMING SERVICE (0.20.0): where an album, an artist or a track is on Apple Music,
 * Qobuz, Spotify and TIDAL. A page of its own where MusicBrainz links one (main asks:
 * lookups/streamingLinks), else the service's own search for its names. Only links, as "Search on
 * YouTube" is: nothing is sent to a service until the reader opens one, and no account is asked for.
 *
 * A link is never passed on as MusicBrainz has it: its service, kind and number are read out of it
 * and the address is written here, so the four forms a service has had over the years open the one
 * page, and nothing but these four addresses can come of an answer.
 */
export const STREAMING_SERVICES = ["apple", "qobuz", "spotify", "tidal"] as const;
export type StreamingService = (typeof STREAMING_SERVICES)[number];

export const STREAMING_NAMES: Record<StreamingService, string> = {
  apple: "Apple Music",
  qobuz: "Qobuz",
  spotify: "Spotify",
  tidal: "TIDAL",
};

export const STREAMING_KINDS = ["album", "artist", "track"] as const;
export type StreamingKind = (typeof STREAMING_KINDS)[number];

/** What is looked for: an artist by name alone, an album or a track by its artist and title. */
export interface StreamingSubject {
  kind: StreamingKind;
  artist: string;
  /** Empty for an artist. */
  title: string;
  /** Its MusicBrainz id where the asker has it: an album's release group, an artist's own. */
  id: string | null;
  /** The edition playing, where it has a name of its own: its page there before the album's. */
  edition?: string | null;
}

/** Where one service has it: its page, or a search. */
export interface StreamingPlace {
  service: StreamingService;
  url: string;
  /** Its own page there; else the service's search. */
  page: boolean;
}

/** One link MusicBrainz lists, read. */
export interface StreamingLink {
  service: StreamingService;
  id: string;
  /** Apple Music's alone: the country whose store the number is from, in lower case. */
  country: string | null;
  /** The release it is listed on, for an album: a deluxe edition's link is another album. */
  title: string | null;
}

const HOSTS: Record<string, StreamingService> = {
  "music.apple.com": "apple",
  "itunes.apple.com": "apple",
  "www.qobuz.com": "qobuz",
  "open.qobuz.com": "qobuz",
  "play.qobuz.com": "qobuz",
  "open.spotify.com": "spotify",
  "tidal.com": "tidal",
  "listen.tidal.com": "tidal",
};

/** What a service's number looks like, so nothing else is ever put in an address. */
const NUMBER: Record<StreamingService, RegExp> = {
  apple: /^\d{3,12}$/,
  qobuz: /^[a-z0-9]{3,20}$/,
  spotify: /^[A-Za-z0-9]{22}$/,
  tidal: /^\d{1,12}$/,
};

/** A link's service and number, when it is one of the four services' album or artist pages. The
 *  number is the address's last part whatever stands before it (a country, a slug, /browse). */
export function streamingLinkOf(
  url: string,
  kind: "album" | "artist",
): Omit<StreamingLink, "title"> | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const service = Object.hasOwn(HOSTS, u.hostname) ? HOSTS[u.hostname] : undefined;
  if (!service) return null;
  const parts = u.pathname.split("/").filter(Boolean);
  // Qobuz's store calls an artist an interpreter
  if (!parts.includes(kind) && !(kind === "artist" && parts.includes("interpreter"))) return null;
  const last = parts[parts.length - 1];
  const id = service === "apple" ? last.replace(/^id/, "") : last;
  if (!NUMBER[service].test(id)) return null;
  const country =
    service === "apple" && /^[a-z]{2}$/i.test(parts[0]) ? parts[0].toLowerCase() : null;
  return { service, id, country };
}

/** Qobuz's stores by country, the ones with a search page. Its search page has no address without
 *  one, and a store it doesn't have is an error page, so any other country reads the US one. */
const QOBUZ_STORES: Record<string, string> = {
  ar: "ar-es",
  at: "at-de",
  au: "au-en",
  be: "be-fr",
  br: "br-pt",
  ca: "ca-en",
  ch: "ch-de",
  cl: "cl-es",
  co: "co-es",
  de: "de-de",
  dk: "dk-en",
  es: "es-es",
  fi: "fi-en",
  fr: "fr-fr",
  gb: "gb-en",
  ie: "ie-en",
  it: "it-it",
  jp: "jp-ja",
  lu: "lu-fr",
  mx: "mx-es",
  nl: "nl-nl",
  no: "no-en",
  nz: "nz-en",
  pt: "pt-pt",
  se: "se-en",
  us: "us-en",
};

/** A country as an address has it, "us" for none. */
const countryOf = (region: string | null | undefined): string =>
  region && /^[a-z]{2}$/i.test(region) ? region.toLowerCase() : "us";

function pageUrl(link: Omit<StreamingLink, "title">, kind: "album" | "artist"): string {
  switch (link.service) {
    case "apple":
      return `https://music.apple.com/${countryOf(link.country)}/${kind}/${link.id}`;
    // the address its apps share: the app where there is one, else the web player
    case "qobuz":
      return `https://open.qobuz.com/${kind}/${link.id}`;
    case "spotify":
      return `https://open.spotify.com/${kind}/${link.id}`;
    case "tidal":
      return `https://tidal.com/${kind}/${link.id}`;
  }
}

/** What a search is for: an album of many artists by its title alone. */
function searchWords(s: StreamingSubject): string {
  const artist = s.kind !== "artist" && /^various artists$/i.test(s.artist.trim()) ? "" : s.artist;
  return `${artist} ${s.kind === "artist" ? "" : s.title}`.replace(/\s+/g, " ").trim();
}

function searchUrl(
  service: StreamingService,
  subject: StreamingSubject,
  region: string | null | undefined,
): string {
  const words = encodeURIComponent(searchWords(subject));
  const country = countryOf(region);
  switch (service) {
    case "apple":
      return `https://music.apple.com/${country}/search?term=${words}`;
    case "qobuz": {
      const store = Object.hasOwn(QOBUZ_STORES, country) ? QOBUZ_STORES[country] : "us-en";
      return `https://www.qobuz.com/${store}/search/${subject.kind}s/${words}`;
    }
    case "spotify":
      return `https://open.spotify.com/search/${words}/${subject.kind}s`;
    case "tidal":
      return `https://tidal.com/search?q=${words}`;
  }
}

/** The one link to open among a service's: the edition playing before the album's own title, that
 *  before another edition's, then the one the most releases carry, then the first listed. Apple Music's are the reader's own
 *  country's alone: a number from another country's store may have no page in theirs. */
function chosenLink(
  service: StreamingService,
  subject: StreamingSubject,
  links: readonly StreamingLink[],
  region: string | null | undefined,
): StreamingLink | null {
  const theirs = links.filter(
    (l) => l.service === service && (service !== "apple" || l.country === countryOf(region)),
  );
  const times = new Map<string, number>();
  for (const l of theirs) times.set(l.id, (times.get(l.id) ?? 0) + 1);
  const titledAs = (title: string | null | undefined): StreamingLink[] =>
    title ? theirs.filter((l) => l.title != null && nameKey(l.title) === nameKey(title)) : [];
  const edition = titledAs(subject.edition);
  const titled = edition.length > 0 ? edition : titledAs(subject.title);
  let best: StreamingLink | null = null;
  for (const l of titled.length > 0 ? titled : theirs)
    if (!best || (times.get(l.id) ?? 0) > (times.get(best.id) ?? 0)) best = l;
  return best;
}

/** The four services for a subject, by name: its page on each where a link is known, else a search
 *  there. With no links yet, the four searches. */
export function streamingPlaces(
  subject: StreamingSubject,
  links: readonly StreamingLink[],
  region: string | null | undefined,
): StreamingPlace[] {
  const { kind } = subject;
  return STREAMING_SERVICES.map((service) => {
    const link = kind === "track" ? null : chosenLink(service, subject, links, region);
    return link && kind !== "track"
      ? { service, url: pageUrl(link, kind), page: true }
      : { service, url: searchUrl(service, subject, region), page: false };
  });
}
