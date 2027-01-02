import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { InvokeMethod } from "@shared/ipc";
import {
  albumCopyOf,
  DEFAULT_SETTINGS,
  type AppSettings,
  type MediaIndexPools,
  type MediaNode,
} from "@shared/model";
import { setMatch } from "../data/albumMatches";
import { anyWaiting, holdListen } from "../lookups/lbWaiting";
import type { MbReleaseAnswer } from "../lookups/releaseMatch";
import { ask, methods } from "./__fixtures__/handlers";

// WITH ITS SWITCH OFF, A LOOKUP ASKS NOTHING: every handler here registered for real, the requests
// that would leave the app counted. Each is asked twice, its own switch off and then on with the
// rest of the switches on both times, so one that asks nothing either way can't pass for one its
// switch holds back; and every handler is in one of the lists below, so a new one says which.

const id = (n: number): string => `46000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const release = JSON.parse(
  readFileSync(
    join(__dirname, "../lookups/__fixtures__/musicbrainz-release-blur-the-best-of.json"),
    "utf8",
  ),
) as MbReleaseAnswer & { id: string; relations: unknown[] };
// where it was recorded, which the kept answer doesn't have
release.relations = [
  { type: "recorded at", "target-type": "place", place: { id: id(20), name: "The Studio" } },
];
const track = { artist: "Band", title: "Song", album: "Record", duration: 200 };

const node = (over: Partial<MediaNode>): MediaNode => ({
  id: "x",
  parentId: null,
  title: "Song",
  upnpClass: "object.item.audioItem.musicTrack",
  isContainer: false,
  artUrl: null,
  artist: "Band",
  album: "Record",
  year: null,
  trackNumber: 1,
  durationSecs: 200,
  serverUdn: "s",
  ...over,
});
/** An album in the library, by an artist of its own, so nothing asked of one is kept for another. */
const inLibrary = (key: string, artist: string) => {
  const tracks = [1, 2, 3].map((n) =>
    node({ id: `${key}-${n}`, title: `Song ${n}`, trackNumber: n, artist }),
  );
  const bare = node({
    id: key,
    title: "Record",
    upnpClass: "object.container.album.musicAlbum",
    isContainer: true,
    artist,
  });
  const copy = albumCopyOf(bare, tracks);
  const ref = { album: { serverUdn: "s", id: key, title: "Record", artist, year: null } };
  return { album: { ...bare, copy }, tracks, copy, ref };
};
const one = inLibrary("one", "Band");
const matched = inLibrary("two", "Matched Band");
const pool: MediaIndexPools = {
  udn: "s",
  serverName: "Server",
  albums: [one.album, matched.album],
  artists: [],
  tracks: [...one.tracks, ...matched.tracks],
};

let settings: AppSettings;
const kept = new Map<string, string | null>();
const updated: Array<Partial<AppSettings>> = [];
const told: string[] = [];
vi.mock("../app/guard", async () => (await import("./__fixtures__/handlers")).guard);
vi.mock("../app/runtime", () => ({
  deviceManager: { log: () => {}, connectionNow: { phase: "disconnected" } },
  connectedHost: () => null,
}));
vi.mock("../app/broadcast", () => ({
  broadcastArtistPicture: () => told.push("picture"),
  broadcastLbEmailNeeded: () => told.push("email"),
  broadcastSettings: () => told.push("settings"),
}));
vi.mock("../app/display", () => ({ syncDisplay: () => told.push("display") }));
vi.mock("../data/persist", () => ({
  getSettings: () => settings,
  updateSettings: (patch: Partial<AppSettings>) => {
    updated.push(patch);
    return (settings = { ...settings, ...patch });
  },
  newMcpToken: () => Promise.resolve(true),
}));
vi.mock("../data/secrets", () => ({
  encryptsHere: () => Promise.resolve(true),
  hasSecret: (k: string) => kept.get(k) != null,
  getSecret: (k: string) => Promise.resolve(kept.get(k) ?? null),
  readSecret: (k: string) =>
    Promise.resolve(
      kept.get(k) ? { state: "saved", value: kept.get(k) as string } : { state: "absent" },
    ),
  secretHint: (k: string) => Promise.resolve(kept.get(k)?.slice(-4) ?? null),
  setSecret: (k: string, v: string | null) => Promise.resolve(void kept.set(k, v)),
}));
vi.mock("../media/mediaIndex", async (actual) => ({
  ...(await actual<Record<string, unknown>>()),
  pools: () => [pool],
}));

/** What the internet answers, and every address asked. */
let answer: (url: string) => Response;
const asked: string[] = [];
const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

beforeAll(async () => {
  (await import("./lookups")).registerLookupsIpc();
});
beforeEach(() => {
  vi.useFakeTimers();
  asked.length = updated.length = told.length = 0;
  kept.clear();
  settings = { ...DEFAULT_SETTINGS };
  answer = () => json({});
  vi.stubGlobal("fetch", (url: unknown) => {
    asked.push(String(url));
    return Promise.resolve(answer(String(url)));
  });
});
afterEach(() => vi.useRealTimers());
afterAll(() => vi.unstubAllGlobals());

/** Asked, and its waits (MusicBrainz's one a second) run through until it answers. */
async function answered(method: InvokeMethod, args: unknown[]): Promise<unknown> {
  let done = false;
  const got = ask(method, args).finally(() => (done = true));
  got.catch(() => {});
  for (let i = 0; i < 240 && !done; i++) await vi.advanceTimersByTimeAsync(500);
  return got;
}

const ON = {
  artistInfo: true,
  lyrics: true,
  albumArtLookup: true,
  radioCovers: true,
  newReleases: true,
} as const satisfies Partial<AppSettings>;
type Switch = keyof typeof ON;

/** Each lookup that leaves the app by a switch: the switches that each hold it back alone, and what
 *  to ask it with, given a name of the row's own, so none is answered from another's. */
const SWITCHED: Partial<Record<InvokeMethod, [Switch[], (name: string) => unknown[]]>> = {
  artistImages: [["artistInfo"], (n) => [n]],
  artistCommons: [["artistInfo"], (n) => [n]],
  artistFanart: [["artistInfo"], (n) => [n]],
  artistLogo: [["artistInfo"], (n) => [n]],
  setArtistChoice: [
    ["artistInfo"],
    (n) => [n, { kind: "image", url: "https://upload.wikimedia.org/a.jpg" }],
  ],
  fetchArtistInfo: [["artistInfo"], (n) => [n]],
  fetchAlbumInfo: [["artistInfo"], (n) => [n, "Album"]],
  fetchDiscTracks: [["artistInfo"], () => [id(1), 10, 2400]],
  fetchTrackInfo: [["artistInfo"], (n) => [{ ...track, artist: n }]],
  albumReleaseChoices: [["artistInfo"], () => [one.ref, true]],
  albumSingles: [["artistInfo"], () => [one.ref]],
  albumOfGroup: [["artistInfo"], () => [id(2)]],
  artistInfluences: [["artistInfo"], (n) => [n]],
  similarArtists: [["artistInfo"], (n) => [n, id(3)]],
  artistTopSongs: [["artistInfo"], (n) => [n, id(4)]],
  artistReleases: [["artistInfo", "newReleases"], (n) => [n, id(5)]],
  newReleases: [["newReleases"], () => ["popular"]],
  popularReleases: [["newReleases"], () => []],
  memberBands: [["artistInfo"], (n) => [n]],
  artistAlbums: [["artistInfo"], (n) => [n, id(6)]],
  libraryArtistIs: [["artistInfo"], () => ["Band", id(7)]],
  trackLineage: [["artistInfo"], () => [id(8)]],
  songCovers: [["artistInfo"], () => [id(9)]],
  pictureCredit: [
    ["artistInfo"],
    () => ["https://upload.wikimedia.org/wikipedia/commons/a/ab/B.jpg"],
  ],
  artistBackdrop: [["artistInfo"], (n) => [n, id(10)]],
  fetchLyrics: [["lyrics"], (n) => [{ ...track, artist: n }]],
  albumArt: [["albumArtLookup"], (n) => [n, "Album", null]],
  radioCover: [["albumArtLookup", "radioCovers"], (n) => [n, "Song"]],
};

/** Read from what an album's match has kept: nothing of it with Liner notes off either. */
const OF_A_MATCH = [
  "albumRecord",
  "albumRelease",
  "albumPlaces",
  "albumVersions",
  "albumCredits",
  "discogsPressing",
  "albumDiscArt",
] as const satisfies readonly InvokeMethod[];

/** No switch of its own, and why. */
const NO_SWITCH: Partial<Record<InvokeMethod, string>> = {
  artistPictures: "asks nothing: what is known",
  artistChoices: "a choice's copy, kept with the pictures on",
  pickArtistPictureFile: "a file on this computer",
  takeArtistChoiceBack: "asks nothing",
  artistFacts: "asks nothing",
  creditArtist: "a credit of several names alone",
  streamingPlaces: "the searches with Liner notes off, its links with it on",
  soundsLike: "asks nothing",
  libraryGenres: "asks nothing: what is kept",
  albumKinds: "asks nothing: what is kept",
  artistWorkedWith: "asks nothing: what is kept",
  artistAppearsOn: "asks nothing: the library's own",
  albumsOfPeople: "asks nothing: what is kept",
  chooseAlbumRelease: "refused in words",
  albumArtHeld: "asks nothing: what is kept",
  embeddedArt: "the media server",
  fetchArt: "a picture already offered",
  lbValidate: "a token a person saved",
  lbEmailNeeded: "asks nothing",
  secretsStatus: "asks nothing",
  keysSaved: "asks nothing",
  setFanartKey: "a key a person gave",
  setDiscogsToken: "a token a person gave",
  setLbToken: "a token a person gave",
  mcpTokenReveal: "asks nothing",
  mcpTokenNew: "asks nothing",
  lookupCacheStats: "asks nothing",
  clearLookupCaches: "asks nothing",
  artThumbsStats: "asks nothing",
  clearArtThumbs: "asks nothing",
  radioSearch: "a search a person made",
  radioTop: "the Radio screen opened",
  radioByTags: "a genre a person chose",
};

describe("a lookup with its switch off", () => {
  const rows = Object.entries(SWITCHED).flatMap(([m, [switches, args]]) =>
    switches.map((s) => [m as InvokeMethod, s, args(`${m} ${s}`)] as const),
  );
  const on = (over: Partial<AppSettings> = {}): AppSettings => ({
    ...DEFAULT_SETTINGS,
    ...ON,
    ...over,
  });
  beforeEach(() => {
    for (const k of ["lbToken", "fanartKey", "discogsToken"]) kept.set(k, "a-key");
  });

  it.each(rows)("%s asks nothing with %s off, and asks with it on", async (method, off, args) => {
    settings = on({ [off]: false });
    await answered(method, args);
    expect(asked).toEqual([]);
    settings = on();
    await answered(method, args).catch(() => {});
    expect(asked.length).toBeGreaterThan(0);
  });

  it.each(OF_A_MATCH)("%s says nothing of a matched album with Liner notes off", async (method) => {
    answer = (url) =>
      json(
        url.includes(`/release/${release.id}`)
          ? release
          : url.includes("/release?")
            ? { releases: [release], "release-count": 1 }
            : {},
      );
    await answered("clearLookupCaches", []);
    setMatch(matched.copy, { release: release.id, how: "chosen", at: 1, chosen: true });
    settings = on();
    // its release kept, as the album's page asks for it first
    await answered("albumRecord", [matched.ref]);
    asked.length = 0;
    const shown = await answered(method, [matched.ref]);
    if (method === "discogsPressing" || method === "albumDiscArt")
      expect(asked.length).toBeGreaterThan(0);
    else expect(shown).not.toBeNull();
    asked.length = 0;
    settings = on({ artistInfo: false });
    expect(await answered(method, [matched.ref])).toBeNull();
    expect(asked).toEqual([]);
  });

  it("says why a release can't be chosen", async () => {
    settings = on({ artistInfo: false });
    expect(await answered("chooseAlbumRelease", [one.ref, { none: true }])).toMatchObject({
      ok: false,
      why: expect.stringContaining("Turn on Liner notes") as string,
    });
  });

  it("is every handler's to say: each is listed with its switch, or why it has none", () => {
    const listed = [...Object.keys(SWITCHED), ...OF_A_MATCH, ...Object.keys(NO_SWITCH)];
    expect([...methods()].sort()).toEqual([...listed].sort());
  });
});

describe("a key or token a person gives", () => {
  const cases = [
    ["setFanartKey", "fanartKey", "fanart"],
    ["setDiscogsToken", "discogsToken", "discogs"],
  ] as const;
  it.each(cases)("%s: checked before it is kept, a refused one never kept", async (method, k) => {
    answer = () => json({}, 401);
    expect(await answered(method, [" new-key "])).toBe("refused");
    expect(kept.get(k)).toBeUndefined();
    answer = () => json({});
    expect(await answered(method, [" new-key "])).toBe("works");
    expect(kept.get(k)).toBe("new-key");
  });

  it.each(cases)("%s: kept when its service can't be asked", async (method, k) => {
    answer = () => {
      throw new TypeError("fetch failed");
    };
    expect(await answered(method, ["new-key"])).toBe("unreachable");
    expect(kept.get(k)).toBe("new-key");
  });

  it.each(cases)("%s: a blank one asks nothing and keeps what was", async (method, k) => {
    kept.set(k, "old-key");
    for (const blank of ["", "  ", 5, undefined])
      expect(await answered(method, [blank])).toBe("refused");
    expect(asked).toEqual([]);
    expect(kept.get(k)).toBe("old-key");
  });

  it.each(cases)("%s: removed, its hint comes back if it was put away", async (method, k, hint) => {
    kept.set(k, "old-key");
    settings = { ...DEFAULT_SETTINGS, linerHintsHidden: ["notes-off", hint] };
    expect(await answered(method, [null])).toBe("removed");
    expect(kept.get(k)).toBeNull();
    expect(updated).toEqual([{ linerHintsHidden: ["notes-off"] }]);
    expect(told).toEqual(["settings"]);
    // one never put away writes nothing
    updated.length = 0;
    await answered(method, [null]);
    expect(updated).toEqual([]);
  });

  it("a ListenBrainz token: refused, kept with its name, or kept unasked", async () => {
    answer = () => json({ code: 200, valid: false });
    expect(await answered("setLbToken", ["t"])).toEqual({ verdict: "refused", userName: null });
    expect(kept.get("lbToken")).toBeUndefined();
    answer = () => json({ code: 200, valid: true, user_name: "someone" });
    expect(await answered("setLbToken", [" t "])).toEqual({
      verdict: "works",
      userName: "someone",
    });
    expect(kept.get("lbToken")).toBe("t");
    answer = () => {
      throw new TypeError("fetch failed");
    };
    expect(await answered("setLbToken", ["u"])).toEqual({ verdict: "unreachable", userName: null });
    expect(kept.get("lbToken")).toBe("u");
    asked.length = 0;
    expect(await answered("setLbToken", [" "])).toMatchObject({ verdict: "refused" });
    expect(await answered("setLbToken", [null])).toMatchObject({ verdict: "removed" });
    expect(asked).toEqual([]);
    expect(kept.get("lbToken")).toBeNull();
  });

  it("a ListenBrainz token: what waits to be sent goes with its account, never to another's", async () => {
    const listen = {
      listened_at: 1,
      track_metadata: { artist_name: "Band", track_name: "Song" },
    };
    answer = () => json({ code: 200, valid: true, user_name: "me" });
    kept.set("lbToken", "mine");
    holdListen(listen);
    expect((await answered("setLbToken", ["mine-new"])) as object).toMatchObject({
      verdict: "works",
    });
    expect(anyWaiting()).toBe(true);
    // the new token's account is asked for first, then the saved one's
    let asks = 0;
    answer = () => json({ code: 200, valid: true, user_name: asks++ === 0 ? "them" : "me" });
    await answered("setLbToken", ["theirs"]);
    expect(anyWaiting()).toBe(false);
    // one no longer good says nothing of whose it was, so what waited is kept
    holdListen(listen);
    asks = 0;
    answer = () =>
      asks++ === 0
        ? json({ code: 200, valid: true, user_name: "me" })
        : json({ code: 200, valid: false });
    await answered("setLbToken", ["renewed"]);
    expect(anyWaiting()).toBe(true);
    await answered("setLbToken", [null]);
    expect(anyWaiting()).toBe(false);
  });

  it("is never told to a window: that one is saved, and how it ends", async () => {
    kept.set("fanartKey", "a-long-secret");
    kept.set("lbToken", "another-secret");
    expect(await answered("keysSaved", [])).toEqual({ fanartKey: true, discogsToken: false });
    expect(await answered("secretsStatus", [])).toEqual({
      encrypted: true,
      lbToken: "cret",
      mcpToken: null,
      fanartKey: "cret",
      discogsToken: null,
    });
  });

  it("the agents' new token has the second screen's address read again", async () => {
    expect(await answered("mcpTokenNew", [])).toEqual({ keysSetAside: true });
    expect(told).toEqual(["display"]);
  });
});

describe("most-played songs", () => {
  it("are asked for with a ListenBrainz token alone", async () => {
    settings = { ...DEFAULT_SETTINGS, ...ON };
    expect(await answered("artistTopSongs", ["Tokenless Band", id(30)])).toBeNull();
    expect(asked).toEqual([]);
  });
});

describe("what a window sends", () => {
  const wrong = [
    null,
    undefined,
    5,
    "",
    {},
    { album: { serverUdn: 5, id: "al" } },
    { playing: {} },
  ];
  it.each(OF_A_MATCH)("%s answers a ref of the wrong shape with nothing", async (method) => {
    settings = { ...DEFAULT_SETTINGS, ...ON };
    kept.set("fanartKey", "a-key");
    for (const ref of wrong) expect(await answered(method, [ref])).toBeNull();
    expect(asked).toEqual([]);
  });

  it("can't choose a picture that wasn't offered", async () => {
    settings = { ...DEFAULT_SETTINGS, ...ON };
    const choice = { kind: "image", url: "https://elsewhere.test/a.jpg" };
    expect(await answered("setArtistChoice", ["Unoffered Band", choice])).toBe(false);
    expect(await answered("setArtistChoice", ["x".repeat(501), null])).toBe(false);
    expect(await answered("setArtistChoice", ["Unoffered Band", { kind: "other" }])).toBe(false);
    expect(told).toEqual([]);
  });

  it("can't choose a release that isn't one", async () => {
    settings = { ...DEFAULT_SETTINGS, ...ON };
    for (const pick of [null, {}, { release: 5 }, { release: "x".repeat(201) }, { none: "yes" }])
      expect(await answered("chooseAlbumRelease", [one.ref, pick])).toEqual({
        ok: false,
        why: "Couldn't keep the choice.",
      });
  });
});
