import type { ZonePlayState } from "@shared/smoip";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  bareTitle,
  creditedBy,
  dayRange,
  decadeStart,
  genreKey,
  nearestNames,
  inDecade,
  localDayStart,
  localTime,
  itemReached,
  localToday,
  nearestTitles,
  nowState,
  ok,
  queueGrew,
  settle,
  silenced,
  status,
  strictInput,
  streamerHostOf,
  titleMatcher,
  trackMoved,
  tunedTo,
  type Target,
  type Titled,
  type ToolContext,
} from "./toolkit";

describe("the history tools' days, read once", () => {
  it("reads a local day to its first millisecond", () => {
    expect(localDayStart("2026-11-14")).toBe(new Date(2026, 10, 14).getTime());
    expect(localDayStart(" 2026-01-01 ")).toBe(new Date(2026, 0, 1).getTime());
  });

  it("refuses what isn't a day, a day past the month's end included", () => {
    for (const v of ["last week", "2026-11", "14/11/2026", "2026-02-30", "2026-13-01", ""])
      expect(localDayStart(v)).toBeNull();
  });

  it("takes from and to inclusive, through the last millisecond of to's day", () => {
    const r = dayRange({ from: "2026-11-01", to: "2026-11-07" });
    expect(r).toEqual({
      from: new Date(2026, 10, 1).getTime(),
      to: new Date(2026, 10, 8).getTime() - 1,
    });
    expect(dayRange({})).toEqual({ from: null, to: null });
  });

  it("answers a bad day with the form and today's date, never an empty result", () => {
    const r = dayRange({ from: "last week" });
    expect(r).toEqual({
      error: `"last week" isn't a day: from takes a local date, YYYY-MM-DD (today is ${localToday()}).`,
    });
    expect("error" in dayRange({ to: "yesterday" })).toBe(true);
    expect(dayRange({ from: "2026-11-08", to: "2026-11-01" })).toEqual({
      error: "from (2026-11-08) is after to (2026-11-01).",
    });
  });

  it("reads a named period in local days", () => {
    const now = new Date();
    const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()];
    const day = (dd: number, mm = m, yy = y): number => new Date(yy, mm, dd).getTime();
    expect(dayRange({ period: "today" })).toEqual({ from: day(d), to: day(d + 1) - 1 });
    expect(dayRange({ period: "yesterday" })).toEqual({ from: day(d - 1), to: day(d) - 1 });
    expect(dayRange({ period: "last_7_days" })).toEqual({ from: day(d - 6), to: day(d + 1) - 1 });
    expect(dayRange({ period: "this_month" })).toEqual({ from: day(1), to: day(d + 1) - 1 });
    expect(dayRange({ period: "this_year" })).toEqual({ from: day(1, 0), to: day(d + 1) - 1 });
    expect(dayRange({ period: "today", from: "2026-01-01" })).toEqual({
      error: "Give period, or from and to, not both.",
    });
  });

  it("writes today as the tools take a day", () => {
    expect(localToday(new Date(2026, 0, 5))).toBe("2026-01-05");
  });
});

describe("a decade as an agent writes it", () => {
  it("reads the ways a decade is written, and a year inside one", () => {
    for (const v of ["1990s", "1990", "90s", "'90s", "’90s", "90", "1995", " 1990S "])
      expect(decadeStart(v)).toBe(1990);
    expect(decadeStart("00s")).toBe(2000);
    expect(decadeStart("20s")).toBe(2020);
    expect(decadeStart("60s")).toBe(1960);
  });

  it("names none for anything else", () => {
    for (const v of ["nineties", "95", "199", "1990s-2000s", ""]) expect(decadeStart(v)).toBeNull();
  });

  it("places a tag's year, a full date's too", () => {
    expect(inDecade("1994", 1990)).toBe(true);
    expect(inDecade("1994-05-01", 1990)).toBe(true);
    expect(inDecade("2000", 1990)).toBe(false);
    expect(inDecade(null, 1990)).toBe(false);
    expect(inDecade("unknown", 1990)).toBe(false);
  });
});

describe("one time format, local with its offset", () => {
  const at = Date.UTC(2026, 10, 15, 5, 55, 3);
  it("says a moment in the offset it was recorded at", () => {
    expect(localTime(at, 480)).toBe("2026-11-14T21:55:03-08:00");
    expect(localTime(at, -780)).toBe("2026-11-15T18:55:03+13:00");
    expect(localTime(at, -330)).toBe("2026-11-15T11:25:03+05:30");
    expect(localTime(at, 0)).toBe("2026-11-15T05:55:03+00:00");
  });

  it("uses this machine's offset when none was kept", () => {
    expect(localTime(at)).toBe(localTime(at, new Date(at).getTimezoneOffset()));
  });
});

describe("strict arguments", () => {
  const input = strictInput("list_tracks", {
    artist: z.string().optional(),
    limit: z.number().optional(),
  });
  it("refuses an argument the tool does not take, naming the ones it does", () => {
    const r = input.safeParse({ query: "love" });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].message).toBe(
      "list_tracks doesn't take 'query'. It takes artist, limit.",
    );
  });

  it("takes the arguments it names, and a tool with none takes none", () => {
    expect(input.safeParse({ artist: "Keane", limit: 3 }).success).toBe(true);
    const none = strictInput("get_status").safeParse({ verbose: true });
    expect(none.error?.issues[0].message).toBe(
      "get_status doesn't take 'verbose'. It takes no arguments.",
    );
  });
});

describe("answers", () => {
  it("are compact JSON, and a sentence stays a sentence", () => {
    expect(ok({ a: 1, b: [2] }).content[0]).toEqual({ type: "text", text: '{"a":1,"b":[2]}' });
    expect(ok("Skipped.").content[0]).toEqual({ type: "text", text: "Skipped." });
  });
});

describe("the library's shape for an agent", () => {
  it("joins a genre's spellings", () => {
    expect(genreKey("Hip-Hop")).toBe(genreKey("Hip Hop"));
    expect(genreKey("hiphop")).toBe(genreKey("HIP HOP"));
    expect(genreKey("Électronique")).toBe("electronique");
    expect(genreKey("Rock")).not.toBe(genreKey("Rock & Roll"));
  });

  it("offers the names closest to a miss, closest first", () => {
    const artists = ["The Beatles", "Beat Happening", "Massive Attack", "Motörhead", "Keane"];
    // the closer first: one edit to "Beatles", two to "Beat"
    expect(nearestNames("beatls", artists)).toEqual(["The Beatles", "Beat Happening"]);
    expect(nearestNames("massiv atack", artists)).toEqual(["Massive Attack"]);
    expect(nearestNames("motorhed", artists)).toEqual(["Motörhead"]);
    expect(nearestNames("keane", artists)).toEqual(["Keane"]);
    expect(nearestNames("zzzz", artists)).toEqual([]);
    expect(nearestNames("", artists)).toEqual([]);
  });

  it("puts a genre that contains the word first", () => {
    expect(nearestNames("electro", ["Electronic", "Electro Swing", "Rock", "Metal"])).toEqual([
      "Electro Swing",
      "Electronic",
    ]);
  });
});

describe("one title match for an agent's reference", () => {
  const library: Titled[] = [
    { title: "Don't Look Back", credits: ["The Night Ferries"] },
    { title: "Harbour Lights (feat. June Vale)", credits: ["Dusk Parade", "June Vale"] },
    { title: "Paper Moons [Demo]", credits: ["Glass Orchard"] },
    { title: "Paper Moons [Live Demo]", credits: ["Glass Orchard"] },
    { title: "Ace of Spades", credits: ["Motörhead"] },
    { title: "Intro", credits: [] },
  ];
  const read = (t: Titled): Titled => t;
  const find = titleMatcher(library, read);
  const titles = (ref: { title: string; artist?: string }): string[] =>
    find(ref).map((t) => t.title ?? "");

  it("folds the title as search does", () => {
    expect(titles({ title: "dont look back" })).toEqual(["Don't Look Back"]);
    expect(titles({ title: "DON'T  LOOK BACK", artist: "night ferries" })).toEqual([
      "Don't Look Back",
    ]);
    expect(titles({ title: "ace of spades", artist: "motorhead" })).toEqual(["Ace of Spades"]);
  });

  it("sets a trailing part aside only with an artist named", () => {
    expect(titles({ title: "Harbour Lights", artist: "Dusk Parade" })).toEqual([
      "Harbour Lights (feat. June Vale)",
    ]);
    expect(titles({ title: "Harbour Lights" })).toEqual([]);
    // two songs once their parts are set aside: both, for the caller to offer
    expect(titles({ title: "Paper Moons", artist: "Glass Orchard" })).toEqual([
      "Paper Moons [Demo]",
      "Paper Moons [Live Demo]",
    ]);
  });

  it("holds a named artist to the credits, but not against an item crediting no one", () => {
    expect(titles({ title: "dont look back", artist: "Glass Orchard" })).toEqual([]);
    expect(titles({ title: "Harbour Lights", artist: "The Night Ferries" })).toEqual([]);
    expect(titles({ title: "intro", artist: "Anyone" })).toEqual(["Intro"]);
  });

  it("takes an artist written as one credit, as a history row writes it", () => {
    expect(titles({ title: "Harbour Lights", artist: "Dusk Parade feat. June Vale" })).toEqual([
      "Harbour Lights (feat. June Vale)",
    ]);
    expect(creditedBy("Dusk Parade feat. June Vale", ["Dusk Parade"])).toBe(true);
    expect(creditedBy("Simon and Garfunkel", ["Simon & Garfunkel"])).toBe(true);
    expect(creditedBy("Dusk Parade feat. June Vale", ["Glass Orchard"])).toBe(false);
    expect(creditedBy("Glass Orchard", [null, ""])).toBe(true);
  });

  it("sets aside every trailing part, and keeps a title that is only one", () => {
    expect(bareTitle("Song (feat. X) [Remastered 2011]")).toBe("Song");
    expect(bareTitle("Harbour Lights (feat. June Vale)")).toBe("Harbour Lights");
    expect(bareTitle("(Untitled)")).toBe("(Untitled)");
    expect(bareTitle("Song (Part 1) Reprise")).toBe("Song (Part 1) Reprise");
  });

  it("offers the nearest titles for a miss, the named artist's first", () => {
    expect(nearestTitles({ title: "ace of spadez", artist: "Motorhead" }, library, read)).toEqual([
      "Ace of Spades",
    ]);
    // a wrong artist still finds the title among them all
    expect(
      nearestTitles({ title: "dont look bak", artist: "Glass Orchard" }, library, read),
    ).toEqual(["Don't Look Back"]);
    expect(nearestTitles({ title: "zzzz qqqq" }, library, read)).toEqual([]);
  });

  it("offers no one- or two-letter title for a miss, and nothing for a short query", () => {
    const short = ["N", "NO", "Paper Moons [Demo]", "4048 X"];
    expect(nearestNames("zzz not a song", short)).toEqual([]);
    expect(nearestNames("paper moons demi", short)).toEqual(["Paper Moons [Demo]"]);
    expect(nearestNames("x1", short)).toEqual([]);
    // a name inside the query still comes first when it is whole words of it
    expect(nearestNames("paper moons demo live", ["Paper Moons Demo", "Moon"])).toEqual([
      "Paper Moons Demo",
    ]);
  });
});

describe("the streamer an agent names, on this network only", () => {
  const devices = [{ friendlyName: "Living Room", udn: "uuid:evo-1", host: "10.0.0.20" }];
  it("finds a known streamer by its name, udn or host, saying which it is unless it was given a host", () => {
    for (const arg of ["living room", "uuid:evo-1"])
      expect(streamerHostOf(arg, devices)).toEqual({ host: "10.0.0.20", udn: "uuid:evo-1" });
    expect(streamerHostOf("10.0.0.20", devices)).toEqual({ host: "10.0.0.20" });
  });
  it("takes an address only the local network has, port and all", () => {
    for (const arg of ["192.168.1.40", "10.0.0.31:80", "169.254.3.4", "evo.local"])
      expect(streamerHostOf(arg, devices)).toEqual({ host: arg });
  });
  it("refuses a host on the internet, and says why", () => {
    for (const arg of ["anything.example.com", "8.8.8.8", "evil.example:8080"]) {
      const out = streamerHostOf(arg, devices);
      expect("error" in out && out.error).toMatch(/isn't on this network/);
    }
    expect(streamerHostOf("Kitchen", devices)).toEqual({
      error: "No streamer called 'Kitchen'. Use list_devices for their names.",
    });
  });
  it("says when two streamers share the name, and takes one seen twice as one", () => {
    const twins = [
      ...devices,
      { friendlyName: "Living Room", udn: "uuid:evo-2", host: "10.0.0.21" },
    ];
    const out = streamerHostOf("Living Room", twins);
    expect("error" in out && out.error).toBe(
      "More than one streamer is called 'Living Room' (at 10.0.0.20 and 10.0.0.21). Pass the host instead.",
    );
    expect(streamerHostOf("10.0.0.21", twins)).toEqual({ host: "10.0.0.21" });
    // the device book and the network sweep both list the same streamer
    expect(streamerHostOf("Living Room", [...devices, ...devices])).toEqual({
      host: "10.0.0.20",
      udn: "uuid:evo-1",
    });
  });
});

// A change of track as the streamer says it: the new queue place under the old title, then the new
// title without its artist, then playing. An answer given at the first named the song before.
describe("an answer that waits for the track to change", () => {
  type Said = { state: ZonePlayState["state"]; index?: number | null; id?: number } & Partial<
    Record<"title" | "artist" | "station", string | null>
  >;
  const said = ({ state, index = null, id, ...metadata }: Said): ReturnType<Target["snapshot"]> =>
    ({
      playState: { state, queue_index: index, queue_id: id, metadata },
      // the list's own pointer moves with the place, before the title does
      queue: { play_id: id },
    }) as unknown as ReturnType<Target["snapshot"]>;
  const old: Said = { state: "play", index: 2, title: "Old Song", artist: "Someone" };
  const next: Said = { state: "play", index: 3, title: "New Song", artist: "Someone Else" };

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** What an agent is told, and after how long, by a streamer that says each of these at its time. */
  const answered = async (
    steps: [number, Said][],
    settled = trackMoved,
  ): Promise<{ done: string; confirmed?: boolean; now: Record<string, unknown>; ms: number }> => {
    const t0 = Date.now();
    const snapshot = (): ReturnType<Target["snapshot"]> =>
      said(steps.filter(([at]) => Date.now() - t0 >= at).at(-1)?.[1] ?? old);
    let ms = 0;
    const answer = settle(
      { window: true, name: "Evo", snapshot } as unknown as Target,
      said(old),
      "Playing.",
      settled,
    ).then((r) => {
      ms = Date.now() - t0;
      return r;
    });
    await vi.advanceTimersByTimeAsync(10_000);
    const [content] = (await answer).content;
    const told = JSON.parse(content?.type === "text" ? content.text : "{}") as {
      done: string;
      confirmed?: boolean;
      now: Record<string, unknown>;
    };
    return { ...told, ms };
  };

  it("names the new song, never the one before under the new queue place, nor the new one half said", async () => {
    const { now, ms } = await answered([
      [100, { ...old, state: "buffering", index: 3 }],
      [300, { state: "buffering", index: 3, title: "New Song", artist: null }],
      [900, next],
    ]);
    expect(now).toMatchObject({ state: "play", title: "New Song", artist: "Someone Else" });
    expect(ms).toBeLessThan(1100);
  });

  it("holds on for a slow start that is under way, and no longer than three seconds", async () => {
    const slow = await answered([
      [100, { ...old, state: "buffering", index: 3 }],
      [2200, next],
    ]);
    expect(slow.now).toMatchObject({ title: "New Song" });
    const never = await answered([[100, { ...old, state: "buffering", index: 3 }]]);
    expect(never.now).toMatchObject({ state: "buffering" });
    expect(never.ms).toBeLessThan(3200);
  });

  it("answers a station as soon as it is named, and a track that never moves after a second and a half", async () => {
    const tuning = await answered([[200, { state: "connecting", station: "Harbour FM" }]]);
    expect(tuning.now).toMatchObject({ state: "connecting", station: "Harbour FM" });
    expect(tuning.ms).toBeLessThan(400);
    const still = await answered([]);
    expect(still.now).toMatchObject({ title: "Old Song" });
    expect(still.ms).toBeLessThan(1700);
  });

  it("says a change the streamer hasn't confirmed isn't confirmed, never that it is done or failed", async () => {
    const late = await answered([[4000, next]]);
    expect(late).toMatchObject({
      done: "Playing. The streamer hasn't confirmed that yet: call get_status to check.",
      confirmed: false,
      now: { title: "Old Song" },
    });
    const there = await answered([[300, next]]);
    expect(there.done).toBe("Playing.");
    expect(there).not.toHaveProperty("confirmed");
  });

  it("confirms what was so already: a pause that stops a station, the station playing, a song a new queue starts with", async () => {
    const paused = await answered([[200, { ...old, state: "stop" }]], silenced);
    expect(paused.done).toBe("Playing.");
    const station: Said = { state: "play", station: "Harbour FM" };
    const again = await answered([[0, station]], tunedTo("harbour fm"));
    expect(again.done).toBe("Playing.");
    const requeued = await answered([[300, { ...old, id: 90 }]]);
    expect(requeued.done).toBe("Playing.");
  });

  it("names the queue item asked for once it plays, and answers at once for the one already playing", async () => {
    const { now } = await answered(
      [
        [100, { ...old, state: "buffering", index: 3, id: 8 }],
        [300, { state: "buffering", index: 3, id: 8, title: "New Song", artist: null }],
        [900, { ...next, id: 8 }],
      ],
      itemReached(8),
    );
    expect(now).toMatchObject({ state: "play", title: "New Song", artist: "Someone Else" });
    const same = await answered([[0, { ...old, id: 7 }]], itemReached(7));
    expect(same.now).toMatchObject({ title: "Old Song" });
    expect(same.ms).toBeLessThan(200);
  });
});

describe("a name nearly right", () => {
  it("is found with two letters swapped, and inside a longer name", () => {
    expect(nearestNames("nri", ["Nir", "Rin"])).toEqual(["Nir"]);
    expect(nearestNames("masisve attakc", ["Massive Attack"])).toEqual(["Massive Attack"]);
    expect(nearestNames("cuer", ["The Cure", "Curve"])[0]).toBe("The Cure");
    expect(nearestNames("cure live", ["The Cure Live", "Cure"])).toEqual(["Cure", "The Cure Live"]);
  });
  it("is one of the closest few, a name of one letter never offered for being in it", () => {
    const names = ["Aaaa", "Aaab", "Aaac", "Aaad", "Aaae", "Aaaf", "Aaag"];
    expect(nearestNames("aaaz", names)).toEqual(names.slice(0, 5));
    expect(nearestNames("aaaz", names, 2)).toEqual(names.slice(0, 2));
    expect(nearestNames("song n blue", ["N", "", "  "])).toEqual([]);
  });
});

describe("the state an agent is answered with", () => {
  const ctx = (snapshot: object): ToolContext =>
    ({
      dm: { snapshot: () => snapshot },
      displayModeOn: () => false,
      windowOpen: () => true,
    }) as unknown as ToolContext;
  const connected = { connection: { phase: "connected", host: "10.0.0.9" }, favorites: [] };

  it("with no streamer is how to get one", () => {
    const got = status(ctx({ connection: { phase: "connecting" } })) as Record<string, unknown>;
    expect(got).toMatchObject({ connection: "connecting" });
    expect(got.hint).toContain("connect_device");
    expect(got).not.toHaveProperty("playback");
  });

  it("of one that has said nothing yet is nulls, never a guess", () => {
    const got = status(ctx(connected)) as Record<string, Record<string, unknown>>;
    expect(got).toMatchObject({
      connection: "connected",
      device: { name: null, model: null, host: "10.0.0.9", shown_in_window: true },
      power: null,
      source: null,
      audio: null,
      display: null,
      sleep_timer: null,
    });
    expect(new Set(Object.values(got.playback))).toEqual(new Set([null]));
    expect(nowState(connected as never)).toEqual({
      state: null,
      title: null,
      artist: null,
      position_seconds: null,
      volume_percent: null,
      muted: null,
      queue_position: null,
      queue_length: null,
    });
  });

  it("is what plays, where and how loud, the queue's own count and the live position first", () => {
    const md = { title: "One", artist: "Band", album: "Record", duration: 200, codec: "FLAC" };
    const snapshot = {
      ...connected,
      systemInfo: { name: "Lounge", model: "Evo 150" },
      systemPower: { power: "ON" },
      zoneState: { source: "MEDIA_PLAYER", volume_percent: 0, volume_step: 3, mute: false },
      sources: { sources: [{ id: "MEDIA_PLAYER", name: "Library" }] },
      playState: {
        state: "play",
        metadata: md,
        position: 5,
        queue_index: 0,
        queue_length: 9,
        mode_shuffle: "all",
        mode_repeat: "off",
      },
      position: { position: 12 },
      queue: { total: 10 },
      sleep: { action: "standby", minutes: null, firesAt: null },
      systemDisplay: { brightness: "dim" },
    };
    const got = status(ctx(snapshot)) as Record<string, Record<string, unknown>>;
    expect(got.source).toEqual({ id: "MEDIA_PLAYER", name: "Library" });
    expect(got.playback).toMatchObject({
      state: "play",
      title: "One",
      artist: "Band",
      album: "Record",
      station: null,
      position_seconds: 12,
      duration_seconds: 200,
      queue_index: 0,
      queue_length: 10,
      shuffle: "all",
      repeat: "off",
      favorited: false,
      format: { codec: "FLAC" },
    });
    expect(got.volume).toMatchObject({ percent: 0, step: 3, muted: false });
    expect(got.sleep_timer).toEqual({ action: "standby", fires_at: null, end_of_track: true });
    expect(got.display).toEqual({ brightness: "dim" });
    const { queue: _q, position: _p, ...early } = snapshot;
    const later = status(ctx(early)) as Record<string, Record<string, unknown>>;
    expect(later.playback).toMatchObject({ position_seconds: 5, queue_length: 9 });
    expect(nowState(snapshot as never)).toMatchObject({ queue_position: 0, queue_length: 10 });
    // a station's heart can't be told from what plays
    const radio = { ...snapshot.playState, metadata: { ...md, station: "Paradise" } };
    const tuned = status(ctx({ ...snapshot, playState: radio })) as typeof got;
    expect(tuned.playback).toMatchObject({ favorited: null, station: "Paradise" });
    expect(nowState({ ...snapshot, playState: radio } as never)).toMatchObject({
      station: "Paradise",
    });
  });

  it("says how a queue changed, and nothing of one that didn't", () => {
    const of = (total: number | null) => ({ queue: total == null ? null : { total } }) as never;
    expect([queueGrew(of(2), of(3)), queueGrew(of(2), of(2)), queueGrew(of(null), of(0))]).toEqual([
      true,
      false,
      false,
    ]);
  });
});
