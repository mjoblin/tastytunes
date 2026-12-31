import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { pipeline } from "node:stream";
import { createGzip, gzip } from "node:zlib";
import {
  DISPLAY_VERB_RULES,
  isDisplayVerb,
  screenName,
  type DisplayControl,
  type DisplayControlAnswer,
  type DisplayVerb,
  type DisplayVerbArgs,
} from "@shared/displayControl";
import { deriveNowPlaying, type NowPlayingMeta } from "@shared/nowPlaying";
import type { PushMessage, Snapshot } from "@shared/ipc";
import {
  PAGE_READS_HELD,
  PAGE_READS_LISTENING,
  isPageRead,
  pageReadArgsOk,
  type PageRead,
  NOT_PLAYING,
} from "@shared/pageReads";
import {
  audioAnalysisKey,
  playingFacts,
  playKey,
  type AudioAnalysis,
  type LyricsQuery,
  type LyricsResult,
  type MediaInfoQuery,
  type MediaInfoTarget,
  type MediaNode,
} from "@shared/model";
import {
  artIdOf,
  clockedLine,
  displayControlLine,
  displayPush,
  displaySnapshot,
} from "./displayFeed";
import { DisplayPictures, type Picture, type PictureDeps } from "./displayPictures";
import { SCREEN_ID } from "./displayScreens";
import { hostAllowed } from "./hostCheck";

/**
 * DISPLAY ON OTHER SCREENS (0.17.0): while its switch is on, the app serves its Display mode to any
 * browser on the local network, on its own port, for a tablet or another computer beside the
 * hi-fi. GET and the live channel, ONE WRITE ROUTE (POST /api/control): a fixed list of verbs
 * (shared/displayControl), from a screen the app has allowed, and ONE READ ROUTE (POST /api/read):
 * the Liner Notes screen's questions, nothing else reachable. A page that failed says why in the
 * app's log (POST /api/failed). No GET changes anything.
 *
 * - A TOKEN in the address (the one Settings shows): the first visit presents it as ?t=, the
 *   server answers with a cookie and sends the browser to the bare address, so the token never
 *   sits in the address bar, a referrer or a picture's request again. Without it, nothing but a
 *   page saying where to find the address. A new token ends every open screen at once
 *   (closeScreens), and their reconnect meets that page.
 * - The page's data is the reduced feed (displayFeed): the playing track, its state, the display
 *   settings; pictures by the id the feed handed out, never by address. A list's row or card asks
 *   for its picture's small copy (?size=, lib/artSrc), made and kept by the window's own thumbnail
 *   cache (lookups/artThumbs); the cover and the scenes take the picture as it is.
 * - THE LIVE CHANNEL IS WHOLE ON ITS OWN: every connection opens with the reduced snapshot, so a
 *   reconnect after a wake or a restart never shows the old track, and a ping every few seconds
 *   lets the page tell a quiet app from a lost one. Before the snapshot it says which build of the
 *   page it serves, in which run of the app (`event: build`), so a page left open across an update
 *   reloads into the new one rather than running the old for days, and before drawing anything the
 *   new one sent (display/live), and a page left open across a relaunch reloads too: what it was
 *   handed (its pictures' addresses, its stations) lived in the last run's memory.
 * - Lyrics by address only for the track that is playing; any other's, a track opened in Liner
 *   Notes (0.19.0), are a read, as below.
 * - THE LINER NOTES SCREEN'S READS (0.18.0) go by POST with the write route's checks, the read's
 *   name and its arguments in a JSON body: a crafted link can't make the app look something up or
 *   keep a match, and a read's arguments have no address's length to outgrow. Each is asked with
 *   what its handler takes (shared/pageReads). They can make the app look things up (an artist,
 *   an album, a station), so a screen's reads that may ask outside are capped: so many in a few
 *   seconds, and so many waiting at once, past which they are answered busy, never queued behind
 *   the owner's own. The listening record goes only where listeningFor says, its pushes too.
 * - THE SCENES' ANALYSIS, FINISHED (stage 2): the page asks which library file is playing (the
 *   window's own question, answered only for the playing track, with the file's ids left out)
 *   and then that file's stored analysis, by the key it is named with; it never measures
 *   anything, so a track the app hasn't analyzed shows the Sleeve's face, as in the window. When
 *   the window stores the analysis of a track a page asked about (it measures a track as it
 *   plays), every open page hears it (`event: measured`, with the key) and asks again.
 * - The page is the app's own Display tree (one home), built as a second entry of the renderer
 *   (display.html), with a web bridge in place of the window's API.
 * - ON THE HOME SCREEN: a tablet can add the page to its Home Screen and open it as an app of its
 *   own, with no browser around it. The web app description (/manifest.webmanifest) goes only to a
 *   page let in, and its start address carries the token, since a home-screen app keeps its own
 *   cookies, apart from the browser's; the icons go to anyone (they say only "TastyTunes"), since
 *   a home screen may fetch them without the page's cookie. A new address ends it, as every screen.
 * - EACH SCREEN ITS OWN ID (controls on the other screens): every browser is given an id of its own
 *   at its first visit (the tt_screen cookie, beside the token's), and the app's approvals are
 *   kept by it (displayScreens). Each open screen hears where it stands over its own line of the
 *   live channel (`event: control`), so it draws only what it may do.
 * - THE WRITE ROUTE'S CHECKS, in order (the read route's the same, its header saying "read"): the
 *   Host as everywhere; an Origin equal to the page's own (a missing or null one refused); a header
 *   a form can't send, with a JSON body (a cross-site page would need a preflight this server never
 *   answers); the token's cookie; the screen's id; a known verb; a small rate cap per screen
 *   (volume steps a budget of their own, so a turn of the ring never takes Pause's place). Then the app decides (deps.steer): the switch, the screen's
 *   approval, what the source can do.
 */

export interface DisplayDeps extends PictureDeps {
  snapshot(): Snapshot;
  lyrics(query: LyricsQuery): Promise<LyricsResult | null | "unreachable">;
  lyricsAllowed(): boolean;
  /** The library file a query names, as the window's Info finds it (a show: no index rebuilt). */
  trackInfo(query: MediaInfoQuery): Promise<MediaInfoTarget | null>;
  /** A stored analysis by its content key. */
  analysis(contentKey: string): AudioAnalysis | null;
  /** A radio song's own cover, when the switches want one (lookups/radioCover). */
  radioCover(artist: string, song: string): Promise<string | null>;
  /** A passing play's cover when the streamer won't hand it over, by the play's key: the app's
   *  copy, its album's, or the archive's (lookups/passingCover). */
  recentCover(key: string): Promise<string | null>;
  token(): Promise<string>;
  /** The built renderer (out/renderer): display.html and its assets. */
  pageDir: string;
  /** The server stopped on its own (an error after it was listening). */
  failed?(message: string): void;
  /** Where a screen stands and what it may see of the controls, by its id. */
  controlFor(screen: string | null): DisplayControl;
  /** One of the Liner Notes screen's read-only questions (shared/pageReads), answered as the
   *  window's ask is (app/guard pageRead). */
  read(method: PageRead, args: readonly unknown[]): Promise<unknown>;
  /** Whether a screen may have the listening record (its reads, its pushes): one the owner allowed,
   *  his switches on. */
  listeningFor(screen: string | null): boolean;
  /** A screen's verb, past the route's checks: what the app did with it. */
  steer(
    screen: string,
    name: string,
    verb: DisplayVerb,
    args: DisplayVerbArgs,
  ): DisplayControlAnswer;
}

const COOKIE = "tt_display";
/** The home screen's icons (src/renderer/public), served without the token. */
const HOME_ICONS = new Set(["/apple-touch-icon.png", "/app-icon-192.png", "/app-icon-512.png"]);
/** Each browser's own id, given at its first visit: the app's approvals are kept by it. */
const SCREEN_COOKIE = "tt_screen";
/** The one write route, and the header its requests carry (a form can't send one). */
export const CONTROL_PATH = "/api/control";
export const CONTROL_HEADER = "x-tastytunes";
/** The one read route: its header the same, saying "read". */
export const READ_PATH = "/api/read";
/** A read's body: its name and its arguments, at most a library's list of names or keys. */
const MAX_READ_BODY = 1 << 20;
/** A screen's reads that may ask outside the app: at most this many in a few seconds, and this
 *  many waiting at once (a browser asks six at a time; past these it is a loop or a script). */
export const READ_RATE = { count: 120, ms: 10_000 } as const;
export const READ_WAITING = 12;
/** And this many waiting across every screen: a screen's id is whatever its cookie says, so a
 *  script holding the address could name a new screen with each request and never meet the
 *  screen's own count. A browser asks six at a time, so four screens at their busiest fit; past
 *  that a lookup is answered busy, and its part stays empty until the screen next asks for it. */
export const READ_WAITING_ALL = 24;
/** Where a page that failed says why, as it loads again (display/reload); its header "failed". */
export const FAILED_PATH = "/api/failed";
/** Its body, and what of it the log keeps: a line, from a screen at most so often. */
const MAX_FAILED_BODY = 8192;
const FAILED_SAID = 400;
export const FAILED_RATE = { count: 3, ms: 10 * 60_000 } as const;
/** A page's read whose handler failed is said in the app's log once in this long for each read
 *  (each line a push to every window and a file append), its arguments already checked at the door. */
const READ_FAIL_SAID_MS = 60_000;
/** A verb's body is a few bytes, an album's ask (its server and index id) a few hundred, a
 *  favorite's key (a station's address, an album's names and its copy) up to 2 KB; anything longer
 *  isn't one. */
const MAX_CONTROL_BODY = 4096;
/** At most this many commands from one screen in a few seconds: a screen's runaway repeat stops
 *  here as well as on the page. THE VOLUME HAS A BUDGET OF ITS OWN (0.18.0): counted against the
 *  shared cap, a turn of the ring held all eight places and Pause was refused while it ran (too
 *  loud, thirty steps down, fifteen seconds, and no Pause). A post carries up to VOLUME_COUNT_MAX
 *  steps, at most every 150 ms from a turn (display/volumeAsk), so a turn rides in posts, not in
 *  steps; up and down share the budget, and the limit holds every step up in main. */
export const CONTROL_RATE = { count: 8, ms: 4_000 } as const;
export const VOLUME_RATE = { count: 8, ms: 1_000 } as const;
/** The analysis keys handed out with the playing file, kept for its next few asks (and forgotten
 *  with the screens, closeScreens). */
const MAX_TRACK_KEYS = 20;
/** A ping this often; the page counts the app lost after a few missed (display/live). */
export const PING_MS = 5_000;
/** Screens at once; more is someone else's loop, not a household. */
const MAX_SCREENS = 16;
/** The kinds a screen's rate cap counts: its commands, its steps up, its steps down, its reads
 *  that may ask outside. */
const RATE_KINDS = 4;
/** The rate cap's memory, at most: each kind's entry for twice the screens at once, the least
 *  recently heard let go first. */
export const MAX_RATE_KEYS = 2 * RATE_KINDS * MAX_SCREENS;
/** A screen whose unread pushes pass this has stopped reading: it is let go. */
const MAX_UNREAD_BYTES = 1 << 20;
const PAGE_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  // the silent video that keeps a tablet's screen on is the page's own, inline (display/useKeepAwake:
  // a browser's video wants a server that answers byte ranges, and the page's files are sent whole)
  "media-src data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");
/** AN ANSWER GOES COMPRESSED to a browser that takes it (0.18.0): JSON past this size, and the
 *  page's text files. A library's index was 2.7 MB as it was written (some thirty at 60,000
 *  tracks), and the page's script went whole each time. */
const ZIP_MIN = 1_024;
/** The page's files compressed: its text, never its pictures (already compressed). */
const ZIPPED_TYPES = new Set([".html", ".js", ".mjs", ".css", ".json", ".svg"]);
/** A picture is only ever a picture: opened as a page, an SVG's script can't run. */
const PICTURE_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ico": "image/x-icon",
};
const NO_ADDRESS = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>TastyTunes</title><body style="font:16px system-ui;background:#111;color:#ddd;display:grid;place-items:center;height:100vh;margin:0;text-align:center"><p>Open the address shown in TastyTunes, in Settings › Second screen.</p></body>`;

/** The pushes that can change what a screen may do: the switches (settings), the source and its
 *  controls, the volume and the streamer's own limit on it (zone audio), the queue, the connection, and for presets and the sleeping screen the
 *  presets, the playlists and a playlist's loading, the favorites, the inputs, the power, what is held, a recall's answer and
 *  a wake, and the sleep timer. */
const CONTROL_KINDS: ReadonlySet<PushMessage["kind"]> = new Set([
  "settings",
  "connection",
  "playState",
  "nowPlaying",
  "zoneState",
  "zoneAudio",
  "queue",
  "presets",
  "playlists",
  "favorites",
  // an album's or a track's heart is by its id in the library, which a rebuild can change
  "mediaIndex",
  "sources",
  "playlistActivation",
  "systemPower",
  "held",
  "recalledPreset",
  "presetRecallDead",
  "presetDeadCleared",
  "waking",
  "sleep",
]);

const heartsLine = (hearts: readonly string[] | null): string =>
  `event: hearts\ndata: ${JSON.stringify(hearts)}\n\n`;

const newScreenId = (): string => randomBytes(16).toString("hex");

function sameToken(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

/** A cookie's value; a malformed one reads as none. */
function cookieOf(req: IncomingMessage, name: string): string | null {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k !== name) continue;
    try {
      return decodeURIComponent(v.join("="));
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * A cookie that lasts a year, for this server's own pages. SameSite=Lax, not Strict: a browser
 * sends a Lax cookie on a top-level visit from another site, so the address opened from a link in
 * a mail or a web chat lets the screen in and keeps its id (a Strict one is held back there, and
 * the screen met "Open the address" with a new id in place of an allowed one). It never sends one
 * on a cross-site POST, frame or fetch, and the write route keeps its Origin, header and JSON
 * checks besides; no GET changes anything.
 */
const cookieLine = (name: string, value: string): string =>
  `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`;

/** The screen's own id, or null without a well-formed one. */
function screenOf(req: IncomingMessage): string | null {
  const id = cookieOf(req, SCREEN_COOKIE);
  return id != null && SCREEN_ID.test(id) ? id : null;
}

/** A JSON body of at most `max` bytes, or null (too long, or not JSON). */
function bodyOf(req: IncomingMessage, max: number): Promise<unknown> {
  return new Promise((resolve) => {
    const parts: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > max) {
        resolve(null);
        req.destroy();
        return;
      }
      parts.push(c);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(parts).toString("utf8")));
      } catch {
        resolve(null);
      }
    });
    req.on("error", () => resolve(null));
  });
}

function urlOf(req: IncomingMessage): URL | null {
  try {
    return new URL(req.url ?? "/", "http://display.local");
  } catch {
    return null;
  }
}

/** What is playing, as the page reads it from the same frames (shared/nowPlaying). */
const playingNow = (snap: Snapshot): NowPlayingMeta =>
  deriveNowPlaying(snap.playState ?? null, snap.nowPlaying ?? null);

/** The asked track is the one playing: its title and artist, its album and length if asked. */
export function asksForPlaying(
  q: LyricsQuery,
  snap: Snapshot,
  { noArtist = false }: { noArtist?: boolean } = {},
): boolean {
  const track = playingNow(snap).track;
  if (!track || !q.title) return false;
  // `noArtist`: a file with no artist tag is asked for by its title alone, when the streamer
  // names no artist either (the playing file's route; lyrics are never asked without one)
  const artist = q.artist ? q.artist === track.artist : noArtist && !track.artist;
  return (
    q.title === track.title &&
    artist &&
    (q.album == null || q.album === track.album) &&
    (q.duration == null || q.duration === snap.playState?.metadata?.duration)
  );
}

/** The playing station's song, or null off the radio, between songs, or for a title that doesn't
 *  split into both. */
export const playingRadioSong = (snap: Snapshot): { artist: string; song: string } | null =>
  playingNow(snap).song ?? null;

/** The playing track's key in the log (playKey), as the page asks its saved cover by it; null on
 *  the radio or with nothing titled. */
export function playingCoverKey(snap: Snapshot): string | null {
  const { isRadio, title, subtitle, album } = playingNow(snap);
  return isRadio || !title ? null : playKey(title, subtitle, album);
}

export class DisplayServer {
  private http: Server | null = null;
  /** Each open screen: the token it was let in under, its id, and the control line, the volume and
   *  the library's hearts it last heard. */
  private readonly clients = new Map<
    ServerResponse,
    {
      token: string;
      screen: string | null;
      control: string | null;
      volume: string | null;
      hearts: readonly string[] | null;
    }
  >();
  /** Each screen's last few commands, for the rate cap. */
  private readonly sent = new Map<string, number[]>();
  /** Each screen's reads that may ask outside, still waiting for their answer, and all of them. */
  private readonly waiting = new Map<string, number>();
  private waitingAll = 0;
  /** When each read's failure was last said in the log. */
  private readonly failSaid = new Map<string, number>();
  /** An answer kept as it was sent, for as long as it is the same object: the index, the one large
   *  answer a page asks again, turned to text and compressed once while the library stands
   *  (media/mediaIndex poolsKept hands out the same object until an index changes). ITS COMPRESSED
   *  COPY ALONE once made: the text, the larger half, is made again for a browser that takes no
   *  gzip; until then the text is kept. */
  private readonly packed = new WeakMap<object, { text?: string; zipped?: Buffer }>();
  private readonly trackKeys = new Set<string>();
  private ping: ReturnType<typeof setInterval> | null = null;
  private listening: { port: number; host: string } | null = null;

  private readonly pictures: DisplayPictures;

  constructor(private readonly deps: DisplayDeps) {
    this.pictures = new DisplayPictures(deps);
  }

  get running(): boolean {
    return this.listening != null;
  }

  get port(): number | null {
    return this.listening?.port ?? null;
  }

  get screens(): number {
    return this.clients.size;
  }

  /** What the rate cap remembers (for the tests). */
  get rateKeys(): number {
    return this.sent.size;
  }

  /** Starts on `port` (0 for any) at `host`; resolves once listening, rejects on a port in use. */
  start(port: number, host = "0.0.0.0"): Promise<void> {
    if (this.http) return Promise.resolve();
    const server = createServer((req, res) => void this.handle(req, res));
    server.maxConnections = 64;
    server.headersTimeout = 10_000;
    server.requestTimeout = 15_000;
    this.http = server;
    return new Promise((resolve, reject) => {
      const early = (e: Error): void => {
        if (this.http === server) this.http = null;
        reject(e);
      };
      server.once("error", early);
      server.listen(port, host, () => {
        server.off("error", early);
        // an error once listening stops the server, so its switch can still start it again
        server.on("error", (e) => {
          if (this.http !== server) return;
          this.deps.log(`Second screen stopped: ${e.message}`);
          this.stop();
          this.deps.failed?.(e.message);
        });
        const a = server.address();
        this.listening = { port: typeof a === "object" && a ? a.port : port, host };
        this.ping = setInterval(() => void this.pingScreens(), PING_MS);
        this.deps.log(`Second screen is on, port ${this.listening.port}`);
        resolve();
      });
    });
  }

  stop(): void {
    if (this.ping) clearInterval(this.ping);
    this.ping = null;
    this.closeScreens();
    this.http?.close();
    this.http = null;
    if (this.listening) this.deps.log("Second screen is off");
    this.listening = null;
    this.pictures.clear();
    this.sent.clear();
  }

  /** Every open screen let go, the server still listening: after a new address, each screen's
   *  reconnect meets the "open the address" page. The analysis keys go with them (at a stop too),
   *  so no page opened after hears of a track asked about before. */
  closeScreens(): void {
    for (const c of this.clients.keys()) c.end();
    this.clients.clear();
    this.trackKeys.clear();
    this.http?.closeAllConnections();
  }

  /** What the streamer reports reaches every open page, reduced. */
  push(msg: PushMessage): void {
    if (this.clients.size === 0) return;
    const out = displayPush(msg, this.pictures.line);
    if (out) {
      const line = `data: ${JSON.stringify(out)}\n\n`;
      // the listening record's pushes go only to the screens that may have it
      if (out.kind === "playEvent" || out.kind === "playStats") {
        for (const [c, client] of this.clients)
          if (this.deps.listeningFor(client.screen) && !this.write(c, line)) this.clients.delete(c);
      } else this.send(line);
    }
    // what a screen may do follows the switches, the source and the queue
    if (CONTROL_KINDS.has(msg.kind)) this.pushControl();
  }

  /** Each open screen hears where it stands, when that changed since it last heard; and its volume
   *  and the library's hearts on lines of their own, when those changed, so a step neither sends the
   *  queue again nor draws the page again from its root. */
  pushControl(): void {
    for (const [c, client] of this.clients) {
      const { line, volume, hearts } = this.controlLines(client.screen);
      if (line !== client.control) {
        client.control = line;
        if (!this.write(c, `event: control\ndata: ${clockedLine(line, Date.now())}\n\n`)) {
          this.clients.delete(c);
          continue;
        }
      }
      if (volume !== client.volume) {
        client.volume = volume;
        if (!this.write(c, `event: volume\ndata: ${volume}\n\n`)) {
          this.clients.delete(c);
          continue;
        }
      }
      if (hearts !== client.hearts) {
        client.hearts = hearts;
        if (!this.write(c, heartsLine(hearts))) this.clients.delete(c);
      }
    }
  }

  /** Every few seconds: a screen let in under an address since replaced (its request read the
   *  old token a moment before the new one was stored) is let go; the rest hear the ping. */
  private async pingScreens(): Promise<void> {
    const token = await this.deps.token().catch(() => null);
    if (token == null) return;
    for (const [c, { token: under }] of this.clients)
      if (!sameToken(under, token)) {
        this.clients.delete(c);
        c.end();
      }
    this.send("event: ping\ndata: 1\n\n");
  }

  private send(line: string): void {
    for (const c of this.clients.keys()) if (!this.write(c, line)) this.clients.delete(c);
  }

  /** Where a screen stands, as sent: its queue's pictures by an id this server handed out, written
   *  with the app's clock (clockedLine), which this leaves out so a line is compared without it;
   *  and THE VOLUME ON A LINE OF ITS OWN (0.18.0): a step changes the streamer's level, and inside
   *  the line it sent the whole of it again (the queue up to its rows, the presets, the playlists)
   *  and drew the page again from its root, at every step. The line carries none; nor the library's
   *  hearts (0.20.0), which can be thousands and change only as a favorite does: the list itself, the
   *  same one until then (media/hearts), so it is told from the last by which list it is. */
  private controlLines(screen: string | null): {
    line: string;
    volume: string;
    hearts: readonly string[] | null;
  } {
    const {
      volume,
      hearts = null,
      ...rest
    } = displayControlLine(this.deps.controlFor(screen), this.pictures.line);
    return {
      line: JSON.stringify({ ...rest, volume: null }),
      volume: JSON.stringify(volume),
      hearts,
    };
  }

  /** One screen's line, or false for a screen that stopped reading (it is let go). */
  private write(c: ServerResponse, line: string): boolean {
    if (c.writableLength > MAX_UNREAD_BYTES) {
      c.destroy();
      return false;
    }
    c.write(line);
    return true;
  }

  private base(
    res: ServerResponse,
    status: number,
    headers: Record<string, string | string[]> = {},
  ): void {
    res.writeHead(status, {
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "x-frame-options": "DENY",
      "cache-control": "no-store",
      ...headers,
    });
  }

  private refuse(res: ServerResponse, status: number, body = ""): void {
    this.base(res, status, body ? { "content-type": "text/html; charset=utf-8" } : {});
    res.end(body);
  }

  /** The responses whose browser takes gzip (its Accept-Encoding). */
  private readonly zips = new WeakSet<ServerResponse>();

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (/\bgzip\b/.test(String(req.headers["accept-encoding"] ?? ""))) this.zips.add(res);
    // nothing a request without the token sends reaches the log (each line is a push to every
    // window and a file append): only a request let in can fail out loud (a read says its own
    // handler's failure, read below)
    let admitted = false;
    try {
      // the one write route, the one read route and a failed page's word, with their own checks
      if (req.method === "POST" && req.url === CONTROL_PATH) return await this.control(req, res);
      if (req.method === "POST" && req.url === READ_PATH) return await this.read(req, res);
      if (req.method === "POST" && req.url === FAILED_PATH) return await this.failed(req, res);
      if (req.method !== "GET" && req.method !== "HEAD") {
        this.base(res, 405, { allow: "GET, HEAD" });
        return void res.end();
      }
      const url = urlOf(req);
      if (!url || !hostAllowed(req.headers.host, "network")) return this.refuse(res, 400);
      if (HOME_ICONS.has(url.pathname))
        return this.file(res, url.pathname.slice(1), { "cache-control": "public, max-age=86400" });
      const token = await this.deps.token();
      const given = url.searchParams.get("t");
      // the first visit: the token from the address becomes a cookie, and the address loses it
      if (given != null) {
        if (!sameToken(given, token)) return this.refuse(res, 401, NO_ADDRESS);
        // and the browser's own id, kept when it already has one (and given another year)
        this.base(res, 303, {
          location: "/",
          "set-cookie": [
            cookieLine(COOKIE, token),
            cookieLine(SCREEN_COOKIE, screenOf(req) ?? newScreenId()),
          ],
        });
        return void res.end();
      }
      if (!sameToken(cookieOf(req, COOKIE) ?? "", token)) return this.refuse(res, 401, NO_ADDRESS);
      admitted = true;
      const path = url.pathname;
      // THE PAGE RENEWS BOTH COOKIES, the same token and the same id for another year: a cookie
      // lasts a year, and a screen kept in a tab at the bare address, or a Home Screen app whose
      // start presents the token but not its id, came back a year on as a new screen (its
      // approval asked for again) or shut out. The token stays the door, so this lets in nothing
      // new; a screen opened before screens had ids is given one now
      if (path === "/" || path === "/index.html")
        return this.file(res, "display.html", {
          "content-security-policy": PAGE_CSP,
          "set-cookie": [
            cookieLine(COOKIE, token),
            cookieLine(SCREEN_COOKIE, screenOf(req) ?? newScreenId()),
          ],
        });
      if (path === "/manifest.webmanifest") return this.manifest(res, token);
      if (path === "/api/snapshot")
        return this.json(res, displaySnapshot(this.deps.snapshot(), this.pictures.line));
      if (path === "/api/live") return this.live(req, res, token);
      if (path === "/api/lyrics") return await this.lyrics(res, url);
      if (path === "/api/track") return await this.track(res, url);
      if (path === "/api/analysis") return this.storedAnalysis(res, url);
      if (path === "/api/cover") return await this.cover(res, url);
      if (path === "/api/picture") return await this.readPicture(res, url);
      const art = /^\/art\/([0-9a-f]{24})$/.exec(path);
      if (art)
        return this.picture(res, await this.pictures.byId(art[1], url.searchParams.get("size")));
      if (path.startsWith("/assets/"))
        return this.file(res, path.slice(1), {
          "cache-control": "public, max-age=31536000, immutable",
        });
      // its name carries no hash, so a browser asks again each time
      if (path === "/display-guard.js")
        return this.file(res, path.slice(1), { "cache-control": "no-cache" });
      this.base(res, 404);
      res.end();
    } catch (e) {
      if (admitted) this.deps.log(`a page's request failed: ${(e as Error).message}`);
      if (!res.headersSent) this.base(res, 500);
      res.end();
    }
  }

  private json(res: ServerResponse, body: unknown, status = 200, keep = false): void {
    const held = keep && typeof body === "object" && body !== null ? body : null;
    const packed = held ? this.packed.get(held) : undefined;
    const send = (zipped: Buffer): void => {
      this.base(res, status, {
        "content-type": "application/json",
        "content-encoding": "gzip",
        vary: "accept-encoding",
      });
      res.end(zipped);
    };
    if (packed?.zipped && this.zips.has(res)) return send(packed.zipped);
    const text = packed?.text ?? JSON.stringify(body);
    const plain = (): void => {
      this.base(res, status, { "content-type": "application/json" });
      res.end(text);
    };
    // the text kept until a compressed copy is made (never beside one)
    if (held && !packed?.zipped) this.packed.set(held, { text });
    if (!this.zips.has(res) || text.length < ZIP_MIN) return plain();
    // compressed off the main thread (zlib's pool), and sent plain if that fails
    gzip(text, (e, zipped) => {
      if (!e && held) this.packed.set(held, { zipped });
      if (res.destroyed) return;
      if (e) return plain();
      send(zipped);
    });
  }

  /** The web app description a tablet's Home Screen reads: TastyTunes, standalone, black, its
   *  start address carrying the token (the header comment's ON THE HOME SCREEN). */
  private manifest(res: ServerResponse, token: string): void {
    this.base(res, 200, { "content-type": "application/manifest+json" });
    res.end(
      JSON.stringify({
        name: "TastyTunes",
        short_name: "TastyTunes",
        start_url: `/?t=${encodeURIComponent(token)}`,
        scope: "/",
        display: "standalone",
        background_color: "#000000",
        theme_color: "#000000",
        icons: [
          { src: "/app-icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/app-icon-512.png", sizes: "512x512", type: "image/png" },
        ],
      }),
    );
  }

  /** THE ONE WRITE ROUTE: a screen's verb, past every check (the header comment's list). */
  private async control(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const screen = await this.admit(req, res, "control");
    if (!screen) return;
    const body = (await bodyOf(req, MAX_CONTROL_BODY)) as Record<string, unknown> | null;
    if (!body || !isDisplayVerb(body.verb)) return this.refuse(res, 400);
    const verb = body.verb;
    const args = DISPLAY_VERB_RULES[verb].takes(body);
    if (!args) {
      // said in the log, unlike a malformed button's verb: these carry what a page made
      if (
        verb === "playAlbum" ||
        verb === "playTrack" ||
        verb === "queueAlbum" ||
        verb === "queueTrack"
      )
        this.deps.log(`${verb} from a screen refused: not a server and an id`);
      return this.refuse(res, 400);
    }
    if (!this.withinRate(screen, verb)) return this.json(res, { refused: "busy" }, 429);
    const name = screenName(req.headers["user-agent"] ?? "", body.touch === true);
    const answer = this.deps.steer(screen, name, verb, args);
    // 409, what it asked can't be done now; 403, this screen may not ask it
    const cant = "refused" in answer && (answer.refused === "nothing" || answer.refused === "full");
    this.json(res, answer, "done" in answer ? 200 : cant ? 409 : 403);
    // the screen hears where it stands now (an ask raised, say)
    this.pushControl();
  }

  /** A PAGE THAT FAILED SAYS WHY (0.19.0): a tablet has no console anyone opens, so a page that
   *  drew nothing and loaded itself again left no trace anywhere. One line in the app's log, from
   *  a screen that holds the address, in printable characters, cut to a line's length and at most
   *  a few in ten minutes from every screen together. */
  private async failed(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!(await this.admit(req, res, "failed"))) return;
    const body = (await bodyOf(req, MAX_FAILED_BODY)) as { why?: unknown } | null;
    if (typeof body?.why !== "string") return this.refuse(res, 400);
    if (!this.within(["failed"], [FAILED_RATE])) return this.refuse(res, 429);
    const why = body.why
      .replace(/[^\p{L}\p{N}\p{P}\p{S} ]+/gu, " ")
      .replace(/ {2,}/g, " ")
      .trim();
    this.deps.log(
      `a second screen's page failed and is loading again: ${why.slice(0, FAILED_SAID)}`,
    );
    this.json(res, { heard: true });
  }

  /** A page's POST past the checks its routes share (the header comment's list, to the
   *  screen's id): the screen, or null once it is refused. */
  private async admit(
    req: IncomingMessage,
    res: ServerResponse,
    route: "control" | "read" | "failed",
  ): Promise<string | null> {
    const no = (status: number): null => {
      this.refuse(res, status);
      return null;
    };
    if (!hostAllowed(req.headers.host, "network")) return no(400);
    const origin = req.headers.origin;
    if (!origin || origin !== `http://${req.headers.host}`) return no(403);
    if (req.headers[CONTROL_HEADER] !== route) return no(403);
    if (!/^application\/json(;|$)/.test(req.headers["content-type"] ?? "")) return no(415);
    if (!sameToken(cookieOf(req, COOKIE) ?? "", await this.deps.token())) return no(401);
    return screenOf(req) ?? no(403);
  }

  /** Within the rate cap: a volume post its own (VOLUME_RATE) and no other, every other verb
   *  CONTROL_RATE. */
  private withinRate(screen: string, verb: DisplayVerb): boolean {
    if (DISPLAY_VERB_RULES[verb].rate === "volume")
      return this.within([`${screen}:volume`], [VOLUME_RATE]);
    return this.within([screen], [CONTROL_RATE]);
  }

  /** Within each of the caps for its kind; heard against every one when within all. */
  private within(kinds: string[], caps: ReadonlyArray<{ count: number; ms: number }>): boolean {
    const now = Date.now();
    const recent = kinds.map((k, i) =>
      (this.sent.get(k) ?? []).filter((at) => now - at < caps[i].ms),
    );
    if (recent.some((r, i) => r.length >= caps[i].count)) return false;
    // moved to the end as it is heard, so the oldest is the least recently heard
    kinds.forEach((k, i) => {
      this.sent.delete(k);
      this.sent.set(k, [...recent[i], now]);
    });
    // down to the bound however many a stream of made-up ids brings
    while (this.sent.size > MAX_RATE_KEYS) this.sent.delete(this.sent.keys().next().value!);
    return true;
  }

  private live(req: IncomingMessage, res: ServerResponse, token: string): void {
    // the screen went while its token was read (handle's await): its close has already been
    // heard, so it would never give its place back
    if (req.destroyed || res.destroyed) return;
    if (this.clients.size >= MAX_SCREENS) {
      this.base(res, 503, { "retry-after": "30" });
      return void res.end();
    }
    this.base(res, 200, { "content-type": "text/event-stream", connection: "keep-alive" });
    res.write("retry: 3000\n\n");
    // the build first: a page from an older one reloads before it is handed a snapshot it may
    // not know how to draw (a scene added since, say)
    res.write(`event: build\ndata: ${JSON.stringify(this.build())}\n\n`);
    const snap = displaySnapshot(this.deps.snapshot(), this.pictures.line);
    res.write(`event: snapshot\ndata: ${JSON.stringify(snap)}\n\n`);
    const screen = screenOf(req);
    const { line: control, volume, hearts } = this.controlLines(screen);
    res.write(`event: control\ndata: ${clockedLine(control, Date.now())}\n\n`);
    res.write(`event: volume\ndata: ${volume}\n\n`);
    res.write(heartsLine(hearts));
    this.clients.set(res, { token, screen, control, volume, hearts });
    req.on("close", () => this.clients.delete(res));
  }

  /** The playing track's lyrics, asked as the page derives the track, never counted against the
   *  screen's reads; for any other the page is told so, and asks by a read (webBridge), so a
   *  crafted link still can't make the app look a song up. */
  private async lyrics(res: ServerResponse, url: URL): Promise<void> {
    if (!this.deps.lyricsAllowed()) return this.json(res, null);
    const p = url.searchParams;
    const duration = Number(p.get("duration"));
    const query: LyricsQuery = {
      artist: p.get("artist") ?? "",
      title: p.get("title") ?? "",
      album: p.get("album") || null,
      duration: p.get("duration") && Number.isFinite(duration) && duration > 0 ? duration : null,
    };
    if (!asksForPlaying(query, this.deps.snapshot())) return this.json(res, NOT_PLAYING);
    this.json(res, await this.deps.lyrics(query));
  }

  /** The playing library file, as the window's mediaNodeInfo answers it, but only for the track
   *  that is playing and with only what the scenes read: its tags, its length, its class. Its ids
   *  stand in as one opaque id, and its analysis key is noted, so the page hears once it is measured
   *  (analysisStored). */
  private async track(res: ServerResponse, url: URL): Promise<void> {
    const p = url.searchParams;
    const duration = Number(p.get("duration"));
    const asked: LyricsQuery = {
      artist: p.get("artist") ?? "",
      title: p.get("title") ?? "",
      album: p.get("album") || null,
      duration: p.get("duration") && Number.isFinite(duration) && duration > 0 ? duration : null,
    };
    if (!asksForPlaying(asked, this.deps.snapshot(), { noArtist: true }))
      return this.json(res, null);
    // the page's picture address is an id this server handed out: the query gets the real one
    const art = /^\/art\/([0-9a-f]{24})$/.exec(p.get("art") ?? "");
    const found = await this.deps.trackInfo({
      kind: "track",
      title: asked.title,
      artist: asked.artist || null,
      album: asked.album,
      durationSecs: asked.duration,
      artUrl: art ? this.pictures.lineAddress(art[1]) : null,
      // which copy plays, as the window asks it, from the app's own play state (a page's picture
      // addresses are this server's); a disc is asked for by its length instead
      ...(asked.duration == null
        ? { facts: playingFacts(this.deps.snapshot().playState?.metadata) }
        : {}),
    });
    const n = found?.node;
    if (!n || n.isContainer) return this.json(res, null);
    const key = audioAnalysisKey(n);
    this.trackKeys.delete(key);
    this.trackKeys.add(key);
    while (this.trackKeys.size > MAX_TRACK_KEYS)
      this.trackKeys.delete(this.trackKeys.keys().next().value!);
    const node: MediaNode = {
      id: artIdOf(key),
      parentId: null,
      title: n.title,
      upnpClass: n.upnpClass,
      isContainer: false,
      artUrl: null,
      artist: n.artist,
      album: n.album,
      year: n.year ?? null,
      trackNumber: n.trackNumber ?? null,
      durationSecs: n.durationSecs,
      serverUdn: "display",
    };
    this.json(res, { node });
  }

  /** The window stored a track's analysis: a page showing that track asks for it now, rather
   *  than at the next track. Only a key handed out with a playing file is named: one of the last
   *  MAX_TRACK_KEYS a page asked about since the screens were last let go (closeScreens), so a page
   *  may hear of a track that played before it opened, never of one no page asked about. */
  analysisStored(key: string): void {
    if (this.clients.size === 0 || !this.trackKeys.has(key)) return;
    this.send(`event: measured\ndata: ${JSON.stringify(key)}\n\n`);
  }

  /** A track's stored analysis by its key: the playing file's, or a library track's opened in Liner
   *  Notes (0.19.0), whose measures any screen is told already (audioStatsMany). Nothing is measured
   *  for it. */
  private storedAnalysis(res: ServerResponse, url: URL): void {
    this.json(res, this.deps.analysis(url.searchParams.get("key") ?? ""));
  }

  /** A cover past the streamer's picture, for the playing track only, as a data URL or null: a
   *  radio song's own (asked by its artist and song), or a passing play's when the streamer won't
   *  hand its own over (asked by the play's key: lookups/passingCover). */
  private async cover(res: ServerResponse, url: URL): Promise<void> {
    const p = url.searchParams;
    const snap = this.deps.snapshot();
    const key = p.get("key");
    if (key != null)
      return this.json(
        res,
        key === playingCoverKey(snap)
          ? this.pictures.cover(await this.deps.recentCover(key))
          : null,
      );
    const playing = playingRadioSong(snap);
    if (!playing || p.get("artist") !== playing.artist || p.get("song") !== playing.song)
      return this.json(res, null);
    this.json(res, this.pictures.cover(await this.deps.radioCover(playing.artist, playing.song)));
  }

  /**
   * THE LINER NOTES SCREEN ON A SECOND SCREEN (0.18.0, step 6): one of the screen's read-only
   * questions (PAGE_READS), by POST past the write route's checks, its name and its arguments in
   * a JSON body ({ m, a }), each argument of the shape its handler takes; answered by the window's
   * own handler, behind the same switches. The listening record only where listeningFor says; a
   * read that may ask outside the app within the screen's cap (busy past it). Each web address in
   * the answer is noted, so the page may then ask for that picture (/api/picture), and for nothing
   * else; never an address the page itself sent, which an answer can repeat (an artist asked about
   * by a "name" that is an address), or any screen could have the app fetch what it chose.
   */
  private async read(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const screen = await this.admit(req, res, "read");
    if (!screen) return;
    const body = (await bodyOf(req, MAX_READ_BODY)) as { m?: unknown; a?: unknown } | null;
    if (!body || !isPageRead(body.m)) return this.refuse(res, 404);
    const method = body.m;
    const args = body.a ?? [];
    if (!Array.isArray(args) || !pageReadArgsOk(method, args)) return this.refuse(res, 400);
    if (PAGE_READS_LISTENING.has(method) && !this.deps.listeningFor(screen))
      return this.json(res, { refused: "listening" }, 403);
    const outside = !PAGE_READS_HELD.has(method);
    if (outside) {
      const waiting = this.waiting.get(screen) ?? 0;
      if (
        waiting >= READ_WAITING ||
        this.waitingAll >= READ_WAITING_ALL ||
        !this.within([`${screen}:read`], [READ_RATE])
      )
        return this.json(res, { refused: "busy" }, 429);
      this.waiting.set(screen, waiting + 1);
      this.waitingAll++;
    }
    let got: unknown;
    try {
      got = await this.deps.read(method, args);
    } catch (e) {
      // A HANDLER THAT FAILS IS SAID (0.18.0): handle logs only a GET let in, and a read is a POST,
      // so a fault in a handler a page asked was a silent 500 the page took as "nothing"
      this.readFailed(method, e);
      throw e;
    } finally {
      if (outside) {
        const left = (this.waiting.get(screen) ?? 1) - 1;
        if (left > 0) this.waiting.set(screen, left);
        else this.waiting.delete(screen);
        this.waitingAll--;
      }
    }
    // the shelf's pictures are its albums' and its artists', albums first; it is packed once while it
    // is the same
    const shelf = method === "libraryShelf";
    if (shelf) this.pictures.noteIndex(got);
    else this.pictures.noteAnswer(got, args);
    this.json(res, got ?? null, 200, shelf);
  }

  /** A page's read whose handler failed, in the log: once a minute for each read. */
  private readFailed(method: string, e: unknown): void {
    const now = Date.now();
    if (now - (this.failSaid.get(method) ?? -Infinity) < READ_FAIL_SAID_MS) return;
    this.failSaid.set(method, now);
    this.deps.log(`a page's ${method} read failed: ${e instanceof Error ? e.message : String(e)}`);
  }

  /** A picture a read handed the page, by its address; any other isn't served. */
  private async readPicture(res: ServerResponse, url: URL): Promise<void> {
    const p = url.searchParams;
    this.picture(res, await this.pictures.handed(p.get("u") ?? "", p.get("size")));
  }

  /** A picture sent, or not found. */
  private picture(res: ServerResponse, got: Picture | null): void {
    if (!got) {
      this.base(res, 404);
      return void res.end();
    }
    this.base(res, 200, {
      "content-type": got.type,
      "content-security-policy": PICTURE_CSP,
      "cache-control": "private, max-age=86400",
    });
    res.end(got.bytes);
  }

  /** This run of the app. What a page was handed lives in this run's memory (the pictures its
   *  reads named, the stations it may play), so a page carried across a quit and a relaunch met
   *  404s for its covers (each then looked up elsewhere) and refusals for its stations: the run
   *  rides with the build, and a page whose app started again reloads as for a new build. */
  private readonly run = randomBytes(6).toString("hex");
  /** Which build of the page this server serves, in which run of the app: its HTML's hash (the
   *  HTML names the hashed assets, so any change to the page changes it), read once, and the run. */
  private buildId: string | null = null;
  private build(): string {
    if (this.buildId == null) {
      try {
        const html = readFileSync(join(this.deps.pageDir, "display.html"));
        this.buildId = createHash("sha256").update(html).digest("hex").slice(0, 16);
      } catch {
        this.buildId = "";
      }
    }
    return this.buildId ? `${this.buildId}.${this.run}` : "";
  }

  /** A file from the built page, never outside it. */
  private file(res: ServerResponse, rel: string, headers: Record<string, string | string[]>): void {
    const root = normalize(this.deps.pageDir);
    const full = normalize(join(root, rel));
    if (!full.startsWith(root + sep) || !existsSync(full) || !statSync(full).isFile()) {
      this.base(res, 404);
      return void res.end();
    }
    const zipped = this.zips.has(res) && ZIPPED_TYPES.has(extname(full));
    this.base(res, 200, {
      "content-type": TYPES[extname(full)] ?? "application/octet-stream",
      ...(zipped ? { "content-encoding": "gzip", vary: "accept-encoding" } : {}),
      ...headers,
    });
    // both ends closed however it finishes: a browser gone partway left the file open (pipe
    // closes neither), forty dropped downloads forty open files
    const read = createReadStream(full);
    const over = (): void => {};
    if (zipped) pipeline(read, createGzip(), res, over);
    else pipeline(read, res, over);
  }
}
