import { describe, expect, it } from "vitest";
import {
  type Favorite,
  type MediaIndexPools,
  type PlayStats,
  emptyPlayStats,
  foldPlayEvent,
  heartOf,
  heartPeersFrom,
  peersByPlayKey,
  titleIndexOf,
} from "@shared/model";
import { shelvesFor } from "@shared/rediscover";
import { scaleLibrary, scaleRecord } from "@shared/scaleFixture";
import { talliesOf, viewOf } from "@/lib/playStatsView";
import { genreReader } from "@shared/genreReader";
import { hasGenre } from "@shared/genres";
import { genreOptionsOf } from "./lensShared";
import { lensIndexOf } from "./useLensIndex";

// THE LIBRARY AT 50,000 TRACKS (0.13.0 round 2: nothing proved the app above 5,000 tracks). The
// work each Library surface does on its data, run on the scale fixture at
// 5,000 and at 50,000 tracks. Each is held to growing about as the library does (ten times the
// tracks may cost up to 25 times the time, where a step that compares every track with every
// other costs 100: the first run caught History's Rediscover shelves at 62) and to a time at
// 50,000 about six times what a Mac took (2026-10-24, in ms: the index 43, every album's
// tracks and chip 36, a 20,000-play record 63, every tally and the plays sort 300, the hearts 31,
// the shelves 84), headroom for slower CI machines.

const NOW = Date.UTC(2026, 9, 24);
const small = scaleLibrary(5_000);
const large = scaleLibrary(50_000);
const record = (pools: MediaIndexPools[]): PlayStats => {
  const stats = emptyPlayStats();
  for (const e of scaleRecord(pools, 20_000, NOW)) foldPlayEvent(stats, e);
  return stats;
};

/** The worker's CPU time in ms, or the clock on Windows. CPU time, not the clock: on a busy machine
 *  the clock also counts the time a run waits for a core, which falls harder on a long run than a
 *  short one, so a step that grows about 10x alone measured 26x on a CI runner and up to 40x under
 *  heavy load, and about 10x to 19x in CPU time. Windows counts CPU time in 15.6 ms ticks, coarser
 *  than a small run (a 4 ms run reads 0), so there the clock it is. */
const now =
  process.platform === "win32"
    ? (): number => performance.now()
    : (): number => {
        const { user, system } = process.cpuUsage();
        return (user + system) / 1000;
      };

/** The best of three runs, in ms: one slow run is the machine, not the code. */
function timed(run: () => unknown): number {
  let best = Infinity;
  for (let i = 0; i < 3; i++) {
    const t = now();
    run();
    best = Math.min(best, now() - t);
  }
  return best;
}

/** Holds a step to its time at the large size and to near-linear growth from the small one. A step
 *  over either is timed again, up to three rounds, each size keeping its best: a busy machine is
 *  slow for a round, and a step that compares everything with everything is slow in all of them. */
function grows(small: () => unknown, large: () => unknown, budgetMs: number, sizes: string): void {
  let few = Infinity;
  let many = Infinity;
  for (let round = 0; round < 3; round++) {
    few = Math.min(few, Math.max(timed(small), 1));
    many = Math.min(many, timed(large));
    if (many < budgetMs && many / few < 25) return;
  }
  expect(many, `${many.toFixed(0)} ms at the larger size`).toBeLessThan(budgetMs);
  expect(many / few, `${(many / few).toFixed(1)}x from ${sizes}`).toBeLessThan(25);
}

function scales(step: (pools: MediaIndexPools[]) => unknown, budgetMs: number): void {
  grows(
    () => step(small),
    () => step(large),
    budgetMs,
    "5,000 to 50,000 tracks",
  );
}

// each step runs three times at each size, so a test's wall time is several of its budgets: about
// 4 s on a Windows runner for the tallies, too near the default 5 s. The budgets stay the checks.
describe("the Library at 50,000 tracks", { timeout: 30_000 }, () => {
  it("the fixture is the size it says, with its copies", () => {
    expect(large[0].tracks).toHaveLength(50_000);
    expect(large[0].albums).toHaveLength(5_000);
    const twins = large[0].albums.filter((a) => a.title === "Scale Album 99");
    expect(twins).toHaveLength(2);
  });

  it("builds the lens index: albums, tracks, each album's tracks, artists, formats", () => {
    scales((pools) => {
      const index = lensIndexOf([...pools]);
      void index.artists;
      void index.albumCodecs;
      void index.compilationKeys;
      genreOptionsOf(index.albums.map((a) => a.genre ?? []));
      void index.trackDecades;
    }, 300);
  });

  it("reads every track's genres, MusicBrainz's of its album among them, and counts them", () => {
    scales((pools) => {
      const copies = pools.map((p) => ({
        ...p,
        albums: p.albums.map((x) => ({ ...x, copy: { key: x.id, tracks: 10, secs: null } })),
      }));
      const known = Object.fromEntries(
        pools.flatMap((p) => p.albums.map((x) => [x.id, ["art rock", "dream pop", "pop rock"]])),
      );
      const read = genreReader(copies, known);
      const all = copies.flatMap((p) => p.tracks);
      expect(genreOptionsOf(all.map(read.track))[0].count).toBeGreaterThan(0);
      all.filter((t) => hasGenre(read.track(t), "dreampop"));
    }, 1_000);
  });

  it("finds every album's own tracks and its copy chip", () => {
    const chip = lensIndexOf([...large]).copyBadge(
      large[0].albums.find((a) => a.id === "scl-100") ?? large[0].albums[0],
    );
    expect(chip).toBe("FLAC · 24/96");
    scales((pools) => {
      const index = lensIndexOf([...pools]);
      for (const a of index.albums) {
        index.tracksOf(a);
        index.copyBadge(a);
      }
      // a flat list's first row maps every copy's tracks to its chip
      index.trackCopyBadge(index.tracks[0]);
    }, 300);
  });

  it("finds each copy's tracks on a walked drive holding many copies of one album", () => {
    // 0.14.0: the mock's folder-album drive (6,435 albums, 65 titles) took 40 s to draw the Albums
    // lens, every copy walking every track of its title; a copy's tracks are its own folder's
    const drive = (copies: number): MediaIndexPools[] => {
      const albums: MediaIndexPools["albums"] = [];
      const tracks: MediaIndexPools["tracks"] = [];
      for (let c = 0; c < copies; c++) {
        const titlePath = ["Drive", "Music", `Shelf ${c}`, "Amber Nights"];
        const base = { serverUdn: "usb", serverName: "USB", artUrl: "art", titlePath };
        albums.push({
          ...large[0].albums[0],
          ...base,
          id: `a${c}`,
          title: "Amber Nights",
          artist: "Lead",
        });
        for (let n = 1; n <= 8; n++)
          tracks.push({
            ...large[0].tracks[0],
            ...base,
            id: `t${c}.${n}`,
            title: `Track ${n}`,
            album: "Amber Nights",
            artist: "Lead",
            trackNumber: n,
          });
      }
      return [{ ...large[0], udn: "usb", albums, tracks }];
    };
    const few = drive(300);
    const many = drive(3_000);
    const own = lensIndexOf(many);
    expect(own.albums.every((a) => own.tracksOf(a).length === 8)).toBe(true);
    const run = (pools: MediaIndexPools[]): void => {
      const index = lensIndexOf(pools);
      for (const a of index.albums) index.tracksOf(a);
    };
    grows(
      () => run(few),
      () => run(many),
      300,
      "300 to 3,000 copies",
    );
  });

  it("folds a 20,000-play record into its stats", () => {
    scales((pools) => record(pools), 500);
  });

  it("reads every album's tally and sorts every track by plays, each copy its own", () => {
    const statsSmall = record(small);
    const statsLarge = record(large);
    scales((pools) => {
      const view = viewOf(pools === small ? statsSmall : statsLarge, peersByPlayKey(pools));
      const index = lensIndexOf([...pools]);
      for (const a of index.albums) view.album(index.tracksOf(a));
      const tally = talliesOf(view, index.tracks);
      [...index.tracks].sort((x, y) => (tally.get(y)?.plays ?? 0) - (tally.get(x)?.plays ?? 0));
    }, 2_000);
  });

  it("answers whether each album is hearted against a thousand hearts", () => {
    const heartsOf = (pools: MediaIndexPools[]): Favorite[] =>
      pools[0].albums.slice(0, 1_000).map((a, i) => ({
        kind: "album",
        addedAt: i,
        title: a.title,
        artist: a.artist,
        album: null,
        artUrl: a.artUrl,
        serverUdn: a.serverUdn ?? null,
        serverName: a.serverName ?? null,
        objectId: a.id,
        titlePath: null,
      }));
    const hearts = { small: heartsOf(small), large: heartsOf(large) };
    scales((pools) => {
      const favs = pools === small ? hearts.small : hearts.large;
      const peersOf = heartPeersFrom(pools);
      for (const a of pools[0].albums) {
        const item = { ...a, kind: "album" as const, album: null, serverUdn: a.serverUdn ?? null };
        heartOf(item, favs, peersOf(item));
      }
    }, 300);
  });

  it("builds History's Rediscover shelves and the in-library title index", () => {
    const statsSmall = record(small);
    const statsLarge = record(large);
    scales((pools) => {
      shelvesFor(pools, pools === small ? statsSmall : statsLarge, NOW);
      titleIndexOf(pools);
    }, 600);
  });
});
