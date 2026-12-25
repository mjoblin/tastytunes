import { join } from "node:path";
import { app } from "electron";
import { registerCache } from "./diskCache";
import { EntryStore } from "./entryStore";
import { fetchPicture, pictureTimeMs } from "./artFetch";

/**
 * A PICTURE AS IT IS, FOR A WINDOW (0.20.0): the cover on Now Playing, an artist's photo or backdrop
 * drawn large, a card from a server that sizes its own (Asset). A window loaded these from the
 * network itself, whatever the address; now they come through the one picture fetch, as the
 * thumbnails always have (lookups/artFetch: an address on the local network only from the streamer
 * or a media server the app knows, every hop checked, never a StreamMagic command, capped, and only
 * a picture), served behind tt-art://whole (app/artProtocol). The page's policy allows no other way.
 *
 * What the browser did for them is done here: one fetch however many ask for a picture at once, no
 * more than AT_ONCE at a time from one host, and a picture from the internet kept for as long as
 * its server says it may be (KeptPicture), so an artist's page opened again has its backdrop. A
 * picture on the local network is never kept: the streamer's addresses come to name other pictures.
 */

/** The largest picture drawn as it is; past it the picture is refused, as the thumbnails' origin. */
const MAX_BYTES = 20 * 1024 * 1024;
const TIMEOUT_MS = 20_000;
/** From one host at a time, as a browser asks. */
const AT_ONCE = 6;

type Whole = { bytes: Buffer; type: string };

/** A picture kept, and until when it may be shown without asking for it again. */
interface KeptPicture {
  type: string;
  data: string;
  until: number;
}
/** Kept pictures: a few hundred KB each as a rule, so some tens of MB when full. */
export const WHOLE_KEPT_MAX = 80;
/** A picture larger than this is drawn and not kept, which bounds the store with its count. */
const KEEP_MAX_BYTES = 2 * 1024 * 1024;
/** Not worth a file for less. */
const KEEP_MIN_MS = 10 * 60 * 1000;
const kept = new EntryStore<KeptPicture, number>({
  dir: () => join(app.getPath("userData"), "cache"),
  name: "wholeart",
  cap: WHOLE_KEPT_MAX,
  summarize: (v) => v.until,
});
registerCache(kept);

const asking = new Map<string, Promise<Whole | null>>();

const hosts = new Map<string, { out: number; waiting: Array<() => void> }>();
/** One ask in its host's turn, the newest first: what a screen draws now goes ahead of what it asked
 *  for and has since left (lookups/artThumbs' gate). */
async function inTurn<T>(host: string, ask: () => Promise<T>): Promise<T> {
  const h = hosts.get(host) ?? { out: 0, waiting: [] };
  hosts.set(host, h);
  if (h.out < AT_ONCE) h.out++;
  else await new Promise<void>((go) => h.waiting.push(go));
  try {
    return await ask();
  } finally {
    // its place goes to the newest one waiting
    const next = h.waiting.pop();
    if (next) next();
    else if (--h.out === 0) hosts.delete(host);
  }
}

/** The picture at `url` as it is, or null when it can't be had. */
export function wholeArt(
  url: string,
  trusted: (hostname: string) => boolean,
): Promise<Whole | null> {
  const running = asking.get(url);
  if (running) return running;
  const until = kept.peekSummary(url);
  if (until != null && until > Date.now()) {
    const have = kept.get(url);
    if (have) return Promise.resolve({ bytes: Buffer.from(have.data, "base64"), type: have.type });
  }
  const run = inTurn(hostOf(url), () =>
    fetchPicture(url, trusted, {
      maxBytes: MAX_BYTES,
      timeoutMs: pictureTimeMs(url, TIMEOUT_MS),
      logged: false,
    }),
  )
    .then((got) => {
      if (got && (got.keepMs ?? 0) >= KEEP_MIN_MS && got.bytes.length <= KEEP_MAX_BYTES)
        kept.set(url, {
          type: got.type,
          data: got.bytes.toString("base64"),
          until: Date.now() + got.keepMs!,
        });
      return got;
    })
    .catch(() => null)
    .finally(() => asking.delete(url));
  asking.set(url, run);
  return run;
}

const hostOf = (url: string): string => (URL.canParse(url) ? new URL(url).host : "");
