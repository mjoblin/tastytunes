import { rmSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Fetched } from "./mb";

// Which of a name search's release groups stands for the album: MusicBrainz matches words, so its
// answer holds an artist's longer titles and other artists whose names hold theirs.
interface Group {
  id: string;
  title: string;
  score: number;
  "primary-type": string;
  "secondary-types"?: string[];
  "first-release-date": string;
  "artist-credit": Array<{ name: string; artist: { name: string }; joinphrase?: string }>;
}
let groups: Group[] = [];
vi.mock("./mb", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./mb")>()),
  mbFetch: (url: string): Promise<Fetched> =>
    Promise.resolve({
      kind: "ok",
      body: url.includes("/ws/2/release-group?")
        ? { "release-groups": groups }
        : { relations: [], releases: [] },
    }),
}));

const idOf = (n: number): string => `5d1a2c0e-0000-4000-8000-0000000000${n}`;
let made = 10;
const group = (
  title: string,
  type: string,
  date: string,
  { by = "A Band", score = 90 }: { by?: string; score?: number } = {},
): Group => ({
  id: idOf(made++),
  title,
  score,
  "primary-type": type,
  "first-release-date": date,
  "artist-credit": by.split(" feat. ").map((name, i, all) => ({
    name,
    artist: { name },
    ...(i < all.length - 1 ? { joinphrase: " feat. " } : {}),
  })),
});

let album: typeof import("./albumInfo");
beforeEach(async () => {
  rmSync(join(app.getPath("userData"), "cache"), { recursive: true, force: true });
  vi.resetModules();
  album = await import("./albumInfo");
});
/** The release group the album's notes are read from: its artist, title and year. */
async function taken(artist: string, title: string, ...found: Group[]): Promise<string | null> {
  groups = found;
  const a = await album.fetchAlbumInfo(artist, title, false, true);
  const at = found.find((g) => a?.musicbrainzUrl?.endsWith(g.id));
  if (!at) return null;
  return `${at["artist-credit"][0].name}: ${at.title}, ${at["first-release-date"].slice(0, 4)}`;
}

describe("the album a name search finds", () => {
  it("is the one of its title, before an earlier or a longer one that holds it", async () => {
    expect(
      await taken(
        "A Band",
        "Love",
        group("Love Songs", "Album", "1977-10-21", { score: 100 }),
        group("Love", "Album", "2006-11-17"),
      ),
    ).toBe("A Band: Love, 2006");
    expect(
      await taken(
        "A Band",
        "Faith - Single",
        group("Faith and Fury", "Album", "2022-01-01"),
        group("Faith (The Remixes)", "EP", "2020-07-24", { score: 100 }),
        group("Faith", "Single", "2020-03-04"),
      ),
    ).toBe("A Band: Faith, 2020");
  });

  it("is its own artist's, before another's whose name holds theirs", async () => {
    expect(
      await taken(
        "Queen",
        "Greatest Hits",
        group("Greatest Hits", "Album", "1979", { by: "Queen Latifah" }),
        group("Greatest Hits", "Album", "1981", { by: "Queen" }),
      ),
    ).toBe("Queen: Greatest Hits, 1981");
  });

  it("is still the plain album before the single and the live one of its name", async () => {
    const live = { ...group("Fearless", "Album", "2001"), "secondary-types": ["Live"] };
    expect(
      await taken(
        "A Band",
        "Fearless",
        group("Fearless", "Single", "1999"),
        live,
        group("Fearless", "Album", "2008"),
      ),
    ).toBe("A Band: Fearless, 2008");
  });

  it("is an edition's own record, and one whose artist is credited in another script", async () => {
    expect(
      await taken(
        "A Band",
        "Home (Deluxe Edition)",
        group("Coming Home (Deluxe Edition)", "Album", "1999"),
        group("Home", "Album", "2009"),
      ),
    ).toBe("A Band: Home, 2009");
    expect(
      await taken(
        "Kino",
        "Gruppa Krovi",
        group("Gruppa Krovi Live", "Album", "1987", { by: "Кино" }),
        group("Gruppa Krovi", "Album", "1988", { by: "Кино" }),
      ),
    ).toBe("Кино: Gruppa Krovi, 1988");
  });

  it("is the search's best where none is titled so, never refused", async () => {
    expect(
      await taken("A Band", "Homes", group("The Homes We Had", "Album", "2011", { by: "A. Band" })),
    ).toBe("A. Band: The Homes We Had, 2011");
  });
});
