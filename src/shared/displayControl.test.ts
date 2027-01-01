import { describe, expect, it } from "vitest";
import type { SleepTimer } from "./model";
import type { QueueListItem, ZoneNowPlaying, ZonePlayState } from "./smoip";
import {
  DISPLAY_VERB_RULES,
  DISPLAY_VERBS,
  type DisplayVerb,
  isDisplayVerb,
  isSleepChoice,
  powerLine,
  powerVerb,
  QUEUE_AFTER,
  QUEUE_ALL,
  QUEUE_BEFORE,
  queueWindow,
  screenName,
  type PowerFacts,
} from "./displayControl";

describe("a screen's name and verbs", () => {
  it("names a screen by its device and browser, an iPad's Safari by its touch", () => {
    const mac =
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";
    expect(screenName(mac)).toBe("Mac · Safari");
    expect(screenName(mac, true)).toBe("iPad · Safari");
    expect(
      screenName(
        "Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 DuckDuckGo/7 Safari/605.1.15",
      ),
    ).toBe("iPad · DuckDuckGo");
    expect(
      screenName(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
      ),
    ).toBe("Windows PC · Edge");
    expect(
      screenName(
        "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      ),
    ).toBe("Android tablet · Chrome");
    expect(
      screenName(
        "Mozilla/5.0 (SMART-TV; LINUX; Tizen 8.0) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/7.0 Chrome/120.0.6099.5 TV Safari/537.36",
      ),
    ).toBe("TV · Samsung Internet");
    expect(screenName("")).toBe("Screen");
  });

  it("knows the fixed list of verbs only", () => {
    expect(isDisplayVerb("toggle")).toBe(true);
    expect(isDisplayVerb("volumeUp")).toBe(true);
    expect(isDisplayVerb("seek")).toBe(true);
    expect(isDisplayVerb("standby")).toBe(true);
    expect(isDisplayVerb("sleep")).toBe(true);
    expect(isDisplayVerb("sleepCancel")).toBe(true);
    // mute as two verbs, never a toggle (a screen a moment behind can't flip it the wrong way)
    expect(isDisplayVerb("mute")).toBe(true);
    expect(isDisplayVerb("unmute")).toBe(true);
    expect(isDisplayVerb("toggleMute")).toBe(false);
    expect(isDisplayVerb("power")).toBe(false);
    expect(isDisplayVerb("setSleep")).toBe(false);
    expect(isDisplayVerb("setVolumePercent")).toBe(false);
    expect(isDisplayVerb({})).toBe(false);
  });

  it("sends a queue whole up to QUEUE_ALL, a longer one as a window around the playing track", () => {
    const items: QueueListItem[] = Array.from({ length: 1000 }, (_, i) => ({
      id: 1000 + i,
      position: i,
      metadata: {
        title: `T${i}`,
        artist: "A",
        album: "B",
        duration: 100,
        art_url: null,
        class: null,
        source: null,
        name: null,
        track_number: null,
        genre: null,
      },
    }));
    // a long queue: the window around the playing track
    const rows = queueWindow(items, 1500);
    expect(rows[0].id).toBe(1500 - QUEUE_BEFORE);
    expect(rows).toHaveLength(QUEUE_BEFORE + 1 + QUEUE_AFTER);
    expect(rows.filter((r) => r.playing).map((r) => r.id)).toEqual([1500]);
    expect(queueWindow(items, 1001)[0].id).toBe(1000);
    expect(queueWindow(items, null)).toHaveLength(QUEUE_AFTER + 1);
    // an album's worth, played near its end: all of it, the earlier tracks there to scroll back to
    const album = items.slice(0, 12);
    expect(queueWindow(album, 1011).map((r) => r.id)).toEqual(album.map((i) => i.id));
    // up to QUEUE_ALL, whole wherever it plays
    expect(queueWindow(items.slice(0, QUEUE_ALL), 1290)).toHaveLength(QUEUE_ALL);
    expect(queueWindow(items.slice(0, QUEUE_ALL + 1), 1290)[0].id).toBe(1290 - QUEUE_BEFORE);
  });

  it("marks the queue's row parked, never playing, while another source plays", () => {
    const items = Array.from({ length: 5 }, (_, i) => ({
      id: 2000 + i,
      position: i,
      metadata: { title: `T${i}`, artist: "A", album: "B", duration: 200, art_url: null },
    })) as unknown as Parameters<typeof queueWindow>[0];
    const rows = queueWindow(items, 2002, false);
    expect(rows.filter((r) => r.playing)).toEqual([]);
    expect(rows.filter((r) => r.parked).map((r) => r.id)).toEqual([2002]);
    expect(queueWindow(items, 2002).filter((r) => r.parked)).toEqual([]);
  });
});

const NOW = 1_700_000_000_000;
const track = {
  state: "play",
  queue_id: 41,
  metadata: { title: "Song", artist: "Band", duration: 240, class: "stream.media" },
} as unknown as ZonePlayState;
const station = {
  state: "play",
  metadata: { title: "Song", station: "Radio 3", class: "stream.radio" },
} as unknown as ZonePlayState;
const facts = (over: Partial<PowerFacts> = {}): PowerFacts => ({
  on: true,
  action: "pause",
  playState: track,
  nowPlaying: null as ZoneNowPlaying | null,
  timer: null,
  ...over,
});
const armed: SleepTimer = {
  action: "standby",
  minutes: 30,
  firesAt: NOW + 1_800_000,
  trackKey: null,
};

describe("standby and the sleep timer on a screen", () => {
  it("takes one of the window's lengths, or the end of the track, and nothing else", () => {
    for (const m of [15, 30, 45, 60, 90, 120, "track"]) expect(isSleepChoice(m)).toBe(true);
    for (const m of [0, 20, 30.5, -15, 7200, "30", "end", null, undefined, {}])
      expect(isSleepChoice(m)).toBe(false);
  });

  it("tells a screen of both while the streamer is on, with the timer as it stands", () => {
    expect(powerLine(facts())).toEqual({
      standby: true,
      sleep: { action: "pause", endOfTrack: true, armed: null },
    });
    // armed: when it runs out, or null for the end of the track, and the armed timer's own action
    expect(powerLine(facts({ timer: armed })).sleep).toEqual({
      action: "standby",
      endOfTrack: true,
      armed: { firesAt: NOW + 1_800_000 },
    });
    const eot: SleepTimer = { action: "pause", minutes: null, firesAt: null, trackKey: "q41" };
    expect(powerLine(facts({ timer: eot })).sleep?.armed).toEqual({ firesAt: null });
  });

  it("offers End of track only where the window does: a track with a length, not a station", () => {
    expect(powerLine(facts({ playState: station })).sleep?.endOfTrack).toBe(false);
    const noLength = { ...track, metadata: { ...track.metadata, duration: null } } as ZonePlayState;
    expect(powerLine(facts({ playState: noLength })).sleep?.endOfTrack).toBe(false);
    expect(powerLine(facts({ playState: null })).sleep?.endOfTrack).toBe(false);
  });

  it("says the app's own action, an unset one as standby (the window's guard)", () => {
    expect(powerLine(facts({ action: undefined })).sleep?.action).toBe("standby");
    expect(powerLine(facts({ action: "off" })).sleep?.action).toBe("standby");
  });

  it("offers neither while the streamer isn't on (a sleeping one has Wake instead)", () => {
    expect(powerLine(facts({ on: false }))).toEqual({ standby: false, sleep: null });
    expect(powerLine(facts({ on: false, timer: armed }))).toEqual({ standby: false, sleep: null });
  });

  it("puts a streamer that is on in standby, and does nothing for one already there", () => {
    expect(powerVerb("standby", undefined, facts(), NOW)).toEqual({ standby: true });
    expect(powerVerb("standby", undefined, facts({ on: false }), NOW)).toBeNull();
  });

  it("arms the timer as the window does: the app's own action, from now or to the track's end", () => {
    expect(powerVerb("sleep", 30, facts(), NOW)).toEqual({
      sleep: { action: "pause", minutes: 30, firesAt: NOW + 30 * 60_000, trackKey: null },
    });
    expect(powerVerb("sleep", "track", facts({ action: null }), NOW)).toEqual({
      sleep: { action: "standby", minutes: null, firesAt: null, trackKey: "q41" },
    });
    // armed again over a running timer: the new one replaces it
    expect(powerVerb("sleep", 15, facts({ timer: armed }), NOW)).toEqual({
      sleep: { action: "pause", minutes: 15, firesAt: NOW + 15 * 60_000, trackKey: null },
    });
  });

  it("refuses a timer with the streamer not on, a length it doesn't offer, or a track end on a station", () => {
    expect(powerVerb("sleep", 30, facts({ on: false }), NOW)).toBeNull();
    expect(powerVerb("sleep", undefined, facts(), NOW)).toBeNull();
    expect(powerVerb("sleep", 20, facts(), NOW)).toBeNull();
    expect(powerVerb("sleep", "track", facts({ playState: station }), NOW)).toBeNull();
  });

  it("cancels a timer that is armed, and has nothing to cancel otherwise", () => {
    expect(powerVerb("sleepCancel", undefined, facts({ timer: armed }), NOW)).toEqual({
      sleep: null,
    });
    // whether the streamer is on or not: a timer is let go either way
    expect(powerVerb("sleepCancel", undefined, facts({ on: false, timer: armed }), NOW)).toEqual({
      sleep: null,
    });
    expect(powerVerb("sleepCancel", undefined, facts(), NOW)).toBeNull();
  });
});

describe("each verb's rules", () => {
  // a post with something of every verb's: each takes its own out of it and leaves the rest
  const all = {
    id: 7,
    secs: 12.5,
    minutes: "track",
    album: { server: "s", id: "a", from: 2, extra: 1 },
    favorite: "album:x",
    station: "ab-12",
    source: "TV",
    count: 3,
    heart: { kind: "album", server: "s", id: "a", title: "made up" },
    track: { server: "s", id: "t", title: "made up" },
    playlistName: "Rainy days",
    beside: 9,
    below: true,
    touch: true,
  };
  const taken = {
    seek: { secs: 12.5 },
    volumeUp: { count: 3 },
    volumeDown: { count: 3 },
    favorite: { heart: { kind: "album", server: "s", id: "a" } },
    unfavorite: { heart: { kind: "album", server: "s", id: "a" } },
    playQueue: { id: 7 },
    removeQueue: { id: 7 },
    moveQueue: { id: 7, beside: 9, below: true },
    playPreset: { id: 7 },
    playAlbum: { album: { server: "s", id: "a" } },
    playTrack: { track: { server: "s", id: "t" } },
    queueAlbum: { album: { server: "s", id: "a" } },
    queueTrack: { track: { server: "s", id: "t" } },
    saveQueue: { playlistName: "Rainy days" },
    playFavorite: { favorite: "album:x" },
    playStation: { station: "ab-12" },
    switchSource: { source: "TV" },
    sleep: { minutes: "track" },
  } as Record<string, unknown>;

  const byPlaylist: DisplayVerb[] = ["playPlaylist", "deletePlaylist"];

  it("change nothing by name but the queue's own three and a playlist deleted", () => {
    expect(
      DISPLAY_VERBS.filter((v) =>
        /^(set|remove|move|clear|add|reorder|save|rename|delete)/i.test(v),
      ),
    ).toEqual(["removeQueue", "moveQueue", "saveQueue", "deletePlaylist"]);
  });

  it("take what the verb plays or sets out of a post, and nothing else of it", () => {
    for (const v of DISPLAY_VERBS.filter((x) => !byPlaylist.includes(x)))
      expect(DISPLAY_VERB_RULES[v].takes(all), v).toEqual(taken[v] ?? {});
    for (const v of byPlaylist)
      expect(DISPLAY_VERB_RULES[v].takes({ id: "pl-1" }), v).toEqual({ playlist: "pl-1" });
  });

  it("refuse a post without it, but for a volume step, which is one when not said", () => {
    for (const v of [...Object.keys(taken), ...byPlaylist] as Array<
      keyof typeof DISPLAY_VERB_RULES
    >)
      expect(DISPLAY_VERB_RULES[v].takes({}), v).toEqual(
        v.startsWith("volume") ? { count: 1 } : null,
      );
    for (const count of [0, -1, 1.5, "2", null, 11])
      expect(DISPLAY_VERB_RULES.volumeUp.takes({ count }), String(count)).toBeNull();
    expect(DISPLAY_VERB_RULES.seek.takes({ secs: -1 })).toBeNull();
    expect(DISPLAY_VERB_RULES.playQueue.takes({ id: "7" })).toBeNull();
    for (const move of [
      { id: 7 },
      { id: 7, beside: 9 },
      { id: 7, below: true },
      { id: 7, beside: "9", below: true },
      { id: 7, beside: 9, below: "yes" },
      { id: 7.5, beside: 9, below: true },
    ])
      expect(DISPLAY_VERB_RULES.moveQueue.takes(move), JSON.stringify(move)).toBeNull();
    for (const v of byPlaylist) expect(DISPLAY_VERB_RULES[v].takes({ id: 7 }), v).toBeNull();
    for (const heart of [
      "a",
      null,
      { playing: "" },
      { playing: "a\nb" },
      { kind: "artist", server: "s", id: "a" },
      { kind: "track", server: "s" },
    ])
      expect(DISPLAY_VERB_RULES.favorite.takes({ heart }), JSON.stringify(heart)).toBeNull();
    // what plays, by its key alone
    expect(DISPLAY_VERB_RULES.unfavorite.takes({ heart: { playing: "k", id: "a" } })).toEqual({
      heart: { playing: "k" },
    });
    for (const source of [7, "", "T\nV", "a".repeat(65)])
      expect(DISPLAY_VERB_RULES.switchSource.takes({ source }), String(source)).toBeNull();
  });

  it("keep the volume and what starts music behind their own switches, the volume's steps on a budget of their own", () => {
    const by = (f: (v: DisplayVerb) => boolean): string[] => DISPLAY_VERBS.filter(f);
    expect(by((v) => DISPLAY_VERB_RULES[v].rate === "volume")).toEqual(["volumeUp", "volumeDown"]);
    expect(by((v) => DISPLAY_VERB_RULES[v].needs === "volume")).toEqual([
      "volumeUp",
      "volumeDown",
      "mute",
      "unmute",
    ]);
    expect(by((v) => DISPLAY_VERB_RULES[v].needs == null)).toEqual([
      "ask",
      "toggle",
      "play",
      "pause",
      "next",
      "previous",
      "stop",
      "seek",
      "shuffle",
      "repeat",
      "favorite",
      "unfavorite",
      "playQueue",
      "removeQueue",
      "moveQueue",
    ]);
  });
});
