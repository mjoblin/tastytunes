import { describe, expect, it } from "vitest";
import { albumCopyOf, type MediaIndexPools, type MediaNode } from "@shared/model";
import type { AlbumMatch } from "../data/albumMatches";
import { matchOrder, runMatchPass, type MatchPassDeps, type ToMatch } from "./albumMatchPass";

// The quiet pass's order and its stopping rules, the indexes, the network and the clock stood in
// for: which albums it asks about, in what order, and when it stops.
const node = (over: Partial<MediaNode>): MediaNode => ({
  id: "x",
  parentId: null,
  title: "x",
  upnpClass: "object.item.audioItem.musicTrack",
  isContainer: false,
  artUrl: null,
  artist: "Blur",
  album: null,
  year: null,
  trackNumber: null,
  durationSecs: 200,
  serverUdn: "uuid:a",
  ...over,
});
/** An album of three tracks, its copy stamped as the index stamps it. */
function albumOf(artist: string, title: string, udn = "uuid:a", count = 3) {
  const tracks = Array.from({ length: count }, (_, i) =>
    node({ id: `${title}-${i}`, title: `${title} ${i + 1}`, artist, album: title, serverUdn: udn }),
  );
  const a = node({
    id: `al-${title}`,
    title,
    artist,
    upnpClass: "object.container.album.musicAlbum",
    isContainer: true,
    serverUdn: udn,
  });
  return { album: { ...a, copy: albumCopyOf(a, tracks) }, tracks };
}
const poolOf = (udn: string, albums: Array<ReturnType<typeof albumOf>>): MediaIndexPools => ({
  udn,
  serverName: udn,
  albums: albums.map((a) => a.album),
  artists: [],
  tracks: albums.flatMap((a) => a.tracks),
});
const play = (artist: string, album: string) => ({ kind: "play", artist, album });

const blur = albumOf("Blur", "Parklife");
const cure = albumOf("The Cure", "Disintegration");
const pulp = albumOf("Pulp", "Different Class");
const pools = [poolOf("uuid:a", [blur, cure, pulp])];

describe("the albums a pass matches, in its order", () => {
  it("takes the most played first, then the rest in the indexes' order", () => {
    const order = matchOrder(
      [play("Pulp", "Different Class"), play("pulp", "different class"), play("Blur", "Parklife")],
      pools,
      () => false,
    );
    expect(order.map((m) => m.album.title)).toEqual([
      "Different Class",
      "Parklife",
      "Disintegration",
    ]);
  });

  it("leaves out the matched, an album with no tracks of its own, and a second index's same copy", () => {
    const empty = { ...albumOf("Suede", "Suede"), tracks: [] };
    const twin = albumOf("Blur", "Parklife", "uuid:b");
    const order = matchOrder(
      [],
      [poolOf("uuid:a", [blur, cure, empty]), poolOf("uuid:b", [twin])],
      (copy) => copy.key === cure.album.copy.key,
    );
    expect(order.map((m) => `${m.album.serverUdn} ${m.album.title}`)).toEqual(["uuid:a Parklife"]);
  });
});

/** A pass's stand-ins: the albums matched as `answers` says, each match and pause recorded. */
function passDeps(over: Partial<MatchPassDeps> = {}, answers: Array<AlbumMatch | null> = []) {
  const asked: string[] = [];
  const pauses: number[] = [];
  const kept = new Set<string>();
  let i = 0;
  const deps: MatchPassDeps = {
    pools: () => pools,
    events: () => Promise.resolve([]),
    on: () => true,
    host: () => "192.0.2.1",
    room: () => true,
    matched: (copy) => kept.has(copy.key),
    match: (m: ToMatch) => {
      asked.push(m.album.title);
      const got = i < answers.length ? answers[i++] : { release: "r", how: "tags" as const, at: 1 };
      if (got) kept.add(m.key);
      return Promise.resolve(got);
    },
    unread: () => [],
    read: () => Promise.resolve(true),
    sleep: (ms) => {
      pauses.push(ms);
      return Promise.resolve();
    },
    ...over,
  };
  return { deps, asked, pauses, kept };
}
const none: AlbumMatch = { release: null, how: "none", at: 1 };

describe("a pass", () => {
  it("matches every album once, a pause after each, and the next pass asks nothing", async () => {
    const { deps, asked, pauses } = passDeps({}, [null, none]);
    // the first went unanswered, the second matched none, the third a release
    expect(await runMatchPass(deps)).toEqual({
      matched: 1,
      none: 1,
      unfinished: 0,
      read: 0,
      unanswered: 1,
      ended: null,
    });
    expect(asked).toEqual(["Parklife", "Disintegration", "Different Class"]);
    expect(pauses).toEqual([10_000, 2_000, 2_000]);
    asked.length = 0;
    // only the unanswered one is asked again
    expect(await runMatchPass(deps)).toMatchObject({ matched: 1 });
    expect(asked).toEqual(["Parklife"]);
  });

  it("skips an album a look matched while the pass was under way", async () => {
    const looked = new Set<string>();
    const { deps, asked } = passDeps({
      matched: (copy) => looked.has(copy.key),
      match: (m) => {
        asked.push(m.album.title);
        looked.add(cure.album.copy.key);
        return Promise.resolve({ release: "r", how: "tags", at: 1 });
      },
    });
    await runMatchPass(deps);
    expect(asked).toEqual(["Parklife", "Different Class"]);
  });

  it("asks nothing with Liner notes off or no streamer, and stops when either goes or the store fills", async () => {
    expect(await runMatchPass(passDeps({ on: () => false }).deps)).toMatchObject({ ended: "off" });
    expect(await runMatchPass(passDeps({ host: () => null }).deps)).toMatchObject({
      ended: "no streamer",
    });
    let hosts = 2;
    const gone = passDeps({ host: () => (hosts-- > 0 ? "192.0.2.1" : null) });
    expect(await runMatchPass(gone.deps)).toMatchObject({ matched: 1, ended: "no streamer" });
    let room = 2;
    const full = passDeps({ room: () => room-- > 0 });
    expect(await runMatchPass(full.deps)).toMatchObject({ matched: 2, ended: "full" });
  });

  it("slows down for answers missing in a row, doubling to five minutes, and ends after eight", async () => {
    const many = Array.from({ length: 12 }, (_, i) => albumOf("Artist", `Album ${i}`));
    const { deps, pauses, asked } = passDeps(
      { pools: () => [poolOf("uuid:a", many)] },
      Array.from({ length: 12 }, () => null),
    );
    expect(await runMatchPass(deps)).toMatchObject({ unanswered: 8, ended: "unanswered" });
    expect(asked).toHaveLength(8);
    expect(pauses).toEqual([10_000, 20_000, 40_000, 80_000, 160_000, 300_000, 300_000]);
  });

  it("asks last for the releases of albums matched before whose answers aren't kept, by the same rules", async () => {
    const asked: string[] = [];
    const reading = (over: Partial<MatchPassDeps> = {}) =>
      passDeps({
        matched: () => true,
        unread: () => ["r1", "r2", "r3"],
        read: (release) => {
          asked.push(release);
          return Promise.resolve(release !== "r2");
        },
        ...over,
      });
    const all = reading();
    expect(await runMatchPass(all.deps)).toMatchObject({ read: 2, unanswered: 1, ended: null });
    expect(asked).toEqual(["r1", "r2", "r3"]);
    expect(all.asked).toEqual([]);
    expect(all.pauses).toEqual([2_000, 10_000, 2_000]);
    let room = 1;
    const full = reading({ room: () => room-- > 0 });
    expect(await runMatchPass(full.deps)).toMatchObject({ read: 1, ended: "full" });
  });
});
