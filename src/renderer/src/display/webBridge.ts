import { ART_MAX_BYTES } from "@shared/artUrl";
import { INVOKE_METHODS, type PushMessage, type Snapshot, type TastyTunesApi } from "@shared/ipc";
import { isPageRead, NOT_PLAYING, PAGE_READS, PAGE_READS_HELD } from "@shared/pageReads";
import type {
  AppSettings,
  AudioAnalysis,
  LyricsQuery,
  MediaInfoQuery,
  MediaInfoTarget,
} from "@shared/model";
import type { PageLibraryApi } from "@shared/pageLibrary";
import { listenPushes } from "./live";
import { forThisPage, keepOwn, OWN_KEYS } from "./pageSettings";
import { askToLeave } from "./leaving";
import { inTurn } from "@/lib/pageLine";

/**
 * THE WINDOW'S API, AS A PAGE ON THE NETWORK HAS IT (0.17.0, Display on other screens). The
 * Display tree is the app's own (one home), and it reaches the app through window.tastytunes; in a
 * browser there is no preload, so this stands in for it, answering from the display server's
 * reads (main/servers/displayServer): the snapshot, the live channel (display/live), the
 * playing track's lyrics, its analysis and its cover. It has no
 * way back: a command does nothing, and a settings change (a scene picked, the lyrics hidden)
 * stays in this page. Every other method answers as if there were nothing: an empty list or
 * null.
 */

const LISTS = new Set([
  "discover",
  "artistImages",
  "artistCommons",
  "mediaServers",
  "mediaSearchAll",
]);

/** The only pictures a page asks for: the server's own, by the id it handed out. */
const OWN_ART = /^\/art\/[0-9a-f]{24}$/;

function dataUrlOf(bytes: Uint8Array, type: string): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${type};base64,${btoa(bin)}`;
}

/** THE COVER, as the window's fetchArt gives it: the scenes take their colors from its pixels
 *  (components/display/palette) and the Turntable draws it (feed), each from a data URL so the
 *  cathode finish can read their canvases back. Same origin, the server's /art/<id>, or (0.18.0,
 *  step 6) a picture a Liner Notes read named, by its address through /api/picture, which the
 *  server serves only for an address it handed out; capped as the window caps it; anything else
 *  is null. */
export async function pageArt(url: string): Promise<{ dataUrl: string } | null> {
  const path = OWN_ART.test(url)
    ? url
    : /^https?:\/\//i.test(url)
      ? `/api/picture?u=${encodeURIComponent(url)}`
      : null;
  if (!path) return null;
  try {
    const res = await fetch(path, { credentials: "same-origin" });
    if (!res.ok) return null;
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim();
    const length = Number(res.headers.get("content-length") ?? NaN);
    if (!/^image\/[\w.+-]+$/.test(type) || length > ART_MAX_BYTES) {
      await res.body?.cancel();
      return null;
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    return bytes.length > ART_MAX_BYTES ? null : { dataUrl: dataUrlOf(bytes, type) };
  } catch {
    return null;
  }
}

/** A cover past the streamer's own picture, which the server gives for the playing track only
 *  (main/servers/displayServer, /api/cover): the picture's page address, else null. */
async function pageCover(params: Record<string, string>): Promise<string | null> {
  try {
    const res = await inTurn("asked", () =>
      fetch(`/api/cover?${new URLSearchParams(params).toString()}`, {
        credentials: "same-origin",
      }),
    );
    const got: unknown = res.ok ? await res.json() : null;
    return typeof got === "string" && OWN_ART.test(got) ? got : null;
  } catch {
    return null;
  }
}

/** How long a read the app answered busy waits before each ask again: about 25 seconds in all. */
export const READ_BUSY_WAITS_MS = [800, 1600, 3200, 6400, 12800] as const;

/**
 * ONE OF THE LINER NOTES SCREEN'S READS (0.18.0), POSTed to the display server's read route. A read
 * the app answers BUSY (429: the screen's lookups that wait on the internet at their cap, twelve,
 * or its rate) was never started, so it waits and asks again (READ_BUSY_WAITS_MS): a tab asks more
 * than twelve at once (an artist's albums, their notes, the lineage, who they worked with) while
 * MusicBrainz answers one a second, and a part refused for it stayed empty until the screen was
 * opened again. Any other failure rejects at once. One that may ask the internet takes its turn
 * (lib/pageLine), and gives its place up while it waits to ask again.
 */
export async function pageRead(
  m: string,
  args: unknown[],
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<unknown> {
  const ask = async (): Promise<{ status: number; said: unknown }> => {
    const res = await fetch("/api/read", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json", "x-tastytunes": "read" },
      body: JSON.stringify({ m, a: args }),
    });
    return { status: res.status, said: res.ok ? await res.json() : undefined };
  };
  // a missing cover has its turn already, from the picture that wants it (lib/artFallback)
  const held = m === "albumArt" || (isPageRead(m) && PAGE_READS_HELD.has(m));
  for (let n = 0; ; n++) {
    const { status, said } = await (held ? ask() : inTurn("asked", ask));
    if (status === 429 && n < READ_BUSY_WAITS_MS.length) {
      await wait(READ_BUSY_WAITS_MS[n]);
      continue;
    }
    if (status < 200 || status > 299) throw new Error(`${m}: ${status}`);
    return said;
  }
}

/** The library's reads, a page's alone (shared/pageLibrary, held by lib/pageLibrary). */
const ofLibrary =
  <M extends keyof PageLibraryApi>(m: M) =>
  (...args: Parameters<PageLibraryApi[M]>) =>
    pageRead(m, args) as ReturnType<PageLibraryApi[M]>;
export const pageLibraryReads: PageLibraryApi = {
  libraryShelf: ofLibrary("libraryShelf"),
  libraryTitleTracks: ofLibrary("libraryTitleTracks"),
  libraryTracks: ofLibrary("libraryTracks"),
  libraryTrackPlace: ofLibrary("libraryTrackPlace"),
  libraryFind: ofLibrary("libraryFind"),
};

export function webBridge(): TastyTunesApi {
  let settings: AppSettings | null = null;
  listenPushes((msg) => {
    if (msg.kind === "settings") settings = msg.settings;
  });
  const known: Partial<TastyTunesApi> = {
    getSnapshot: async (): Promise<Snapshot> => {
      const res = await fetch("/api/snapshot", { credentials: "same-origin" });
      const snap = (await res.json()) as Snapshot;
      settings = snap.settings;
      return snap;
    },
    getSettings: async (): Promise<AppSettings> => {
      if (!settings) await known.getSnapshot!();
      return settings!;
    },
    // a change made on this page stays on this page: the settings a screen may keep (its scene,
    // the scenes' display-wide settings) are kept in its browser and outlast the app's pushes
    // (display/pageSettings); anything else lasts until the app's next word
    setSettings: (patch: Partial<AppSettings>): Promise<AppSettings> => {
      keepOwn(patch);
      const rest = Object.entries(patch).filter(([k]) => !(OWN_KEYS as string[]).includes(k));
      settings = { ...settings!, ...Object.fromEntries(rest) };
      return Promise.resolve(forThisPage(settings));
    },
    // the page's one live channel (display/live), which the page opens
    onPush: (cb: (msg: PushMessage) => void): (() => void) => listenPushes(cb),
    // the playing track's by a route of its own; any other's, a track opened in Liner Notes, by a
    // read, counted with the rest a screen asks
    fetchLyrics: async (q: LyricsQuery) => {
      const p = new URLSearchParams({
        artist: q.artist,
        title: q.title,
        album: q.album ?? "",
        duration: q.duration != null ? String(q.duration) : "",
      });
      const res = await inTurn("asked", () =>
        fetch(`/api/lyrics?${p.toString()}`, { credentials: "same-origin" }),
      );
      if (!res.ok) return null;
      type Answer = Awaited<ReturnType<TastyTunesApi["fetchLyrics"]>>;
      const said = (await res.json()) as Answer | typeof NOT_PLAYING;
      return said === NOT_PLAYING ? ((await pageRead("fetchLyrics", [q])) as Answer) : said;
    },
    // THE SCENES' ANALYSIS (stage 2): the window's question for the playing file, answered by
    // the server for the playing track only, then its stored analysis by the key that came
    // with it; nothing on the page ever measures (the stream calls answer empty below)
    mediaNodeInfo: async (q: MediaInfoQuery) => {
      if (q.kind !== "track") return null;
      const p = new URLSearchParams({
        title: q.title,
        artist: q.artist ?? "",
        album: q.album ?? "",
        duration: q.durationSecs != null ? String(q.durationSecs) : "",
        art: q.artUrl ?? "",
      });
      const res = await fetch(`/api/track?${p.toString()}`, { credentials: "same-origin" });
      return res.ok ? ((await res.json()) as MediaInfoTarget | null) : null;
    },
    audioAnalysisGet: async (key: string) => {
      const res = await fetch(`/api/analysis?key=${encodeURIComponent(key)}`, {
        credentials: "same-origin",
      });
      return res.ok ? ((await res.json()) as AudioAnalysis | null) : null;
    },
    fetchArt: pageArt,
    // THE COVERS PAST THE STREAMER'S PICTURE, as the window's best-art rule asks them: a radio
    // song's own (lib/radioCover), and the log's copy of a cover whose address died (an AirPlay
    // session's, lib/bestArt)
    radioCover: (artist: string, song: string) => pageCover({ artist, song }),
    recentCover: (key: string) => pageCover({ key }),
    command: () => Promise.resolve(),
    // a link out (the Liner Notes screen's sources, Discogs's notice) opens in this browser only
    // once asked and Opened (display/leaving): on a tablet's Home Screen app it leaves TastyTunes
    openExternal: (url: string) => {
      askToLeave(url);
      return Promise.resolve();
    },
  };
  // THE LINER NOTES SCREEN'S READS (0.18.0, step 6): answered by the app through the display
  // server's read route (POST, with the write route's checks: its name and its arguments in the
  // body, which has no address's length to outgrow), the window's own handlers behind the same
  // switches. A read that fails REJECTS, as the window's call does: answered empty, a failure
  // (the app restarting, the network blinking, a screen's cap reached) was kept as the answer, an
  // album's measurements stored as null and the Library as empty until a reload
  const reads = Object.fromEntries(
    PAGE_READS.map((m) => [m, (...args: unknown[]): Promise<unknown> => pageRead(m, args)]),
  );
  // EVERY method, written out from the channel table as the preload does, since the window's
  // wrapper (@/api) copies the methods it is given: the ones above answer, the rest answer empty
  const nothing = Object.fromEntries(
    INVOKE_METHODS.map((m) => [m, () => Promise.resolve(LISTS.has(m) ? [] : null)]),
  );
  return {
    ...nothing,
    reportDisplayMode: () => {},
    ...reads,
    ...known,
  } as unknown as TastyTunesApi;
}
