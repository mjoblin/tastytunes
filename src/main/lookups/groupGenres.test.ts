import { describe, expect, it } from "vitest";
import {
  askGroupGenres,
  genresOfGroup,
  libraryGenres,
  runGenrePass,
  type GenrePassDeps,
  type KeptGenres,
} from "./groupGenres";
import type { Fetched } from "./mb";

// An album's genres for Sounds like: its release group's curated genres, else its first artist's,
// asked once each by a quiet pass, kept.
const none = (): KeptGenres => ({ groups: {}, artists: {} });
const answer = (body: unknown): Fetched => ({ kind: "ok", body });
const genre = (name: string, count: number) => ({ name, count });

describe("a release group's genres", () => {
  it("are its own curated genres, with its first artist kept", async () => {
    const asked: string[] = [];
    const add = await askGroupGenres("g1", none(), (url) => {
      asked.push(url);
      return Promise.resolve(
        answer({
          genres: [genre("rock", 2), genre("pop rock", 5)],
          "artist-credit": [{ artist: { id: "a1" } }],
        }),
      );
    });
    expect(add?.groups.g1).toEqual({ genres: ["pop rock", "rock"], artist: "a1" });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("/ws/2/release-group/g1?inc=genres+artist-credits");
  });

  it("are the artist's when the group has none, asked once", async () => {
    const asked: string[] = [];
    const ask = (url: string): Promise<Fetched> => {
      asked.push(url);
      return Promise.resolve(
        url.includes("/artist/")
          ? answer({ genres: [genre("heavy metal", 9)] })
          : answer({ genres: [], "artist-credit": [{ artist: { id: "a2" } }] }),
      );
    };
    const add = await askGroupGenres("g2", none(), ask);
    expect(add && genresOfGroup("g2", add)).toEqual(["heavy metal"]);
    // the artist already kept: no second ask
    const again = await askGroupGenres("g3", { groups: {}, artists: { a2: ["metal"] } }, ask);
    expect(again?.artists).toEqual({});
    expect(asked.filter((u) => u.includes("/artist/"))).toHaveLength(1);
  });

  it("are unknown until asked, and an unanswered ask is asked again later", async () => {
    expect(genresOfGroup("g9", none())).toBeNull();
    expect(
      await askGroupGenres("g4", none(), () => Promise.resolve({ kind: "error" } as Fetched)),
    ).toBeNull();
  });
});

describe("the library's genres", () => {
  it("are every album's that has any, by its copy's key, whichever library holds it", () => {
    const album = (key: string | null) => ({ copy: key ? { key } : undefined }) as never;
    const of: Record<string, string[] | null> = { a: ["art rock"], b: [], c: null, d: ["jazz"] };
    expect(
      libraryGenres(
        [{ albums: [album("a"), album("b"), album(null)] }, { albums: [album("c"), album("d")] }],
        (copy) => of[copy.key],
      ),
    ).toEqual({ a: ["art rock"], d: ["jazz"] });
  });
});

describe("the genres pass", () => {
  it("asks each group not yet kept, once, and stops when Liner notes is off", async () => {
    let kept = none();
    kept.groups.done = { genres: ["jazz"], artist: null };
    const asked: string[] = [];
    let on = true;
    const deps: GenrePassDeps = {
      groups: () => ["done", "g1", "g2", "g3"],
      kept: () => kept,
      keep: (add) => {
        kept = { groups: { ...kept.groups, ...add.groups }, artists: kept.artists };
      },
      on: () => on,
      ask: (url) => {
        asked.push(url);
        if (url.includes("g2")) on = false;
        return Promise.resolve(answer({ genres: [genre("rock", 1)] }));
      },
      sleep: () => Promise.resolve(),
    };
    const r = await runGenrePass(deps);
    expect(r.asked).toBe(2);
    expect(asked.some((u) => u.includes("/done"))).toBe(false);
    expect(asked.some((u) => u.includes("/g3"))).toBe(false);
  });
});
