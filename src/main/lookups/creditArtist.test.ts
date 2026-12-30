import { rmSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CreditArtist } from "@shared/model";

// Who a shared credit's artist is (Liner Notes' Artist tab): AirPlay sends a track's artist as a
// credit of several names and never the album's artist. The whole credit first (a band MusicBrainz
// knows by it is the credit), then a featured credit's lead, and any other's lead only when the
// playing album is theirs (lookups/artistInfo creditArtist).

let leadsAlbum: boolean | undefined = true;
const albumAsked: Array<[string, string]> = [];
vi.mock("./albumInfo", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./albumInfo")>()),
  albumIsLeads: (lead: string, album: string) => {
    albumAsked.push([lead, album]);
    return Promise.resolve(leadsAlbum);
  },
}));

let creditArtist: (
  credit: string,
  album: string | null,
) => Promise<CreditArtist | null | undefined>;
let creditParts: (artist: string) => string[];
let asked: string[] = [];
let busy = false;

const searchedName = (url: string): string =>
  /artist:"([^"]*)"/.exec(new URL(url).searchParams.get("query") ?? "")?.[1] ??
  new URL(url).searchParams.get("query") ??
  "";

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
  for (const f of ["artist.json", "wikidataNames.json"])
    rmSync(join(app.getPath("userData"), "cache", f), { force: true });
  asked = [];
  albumAsked.length = 0;
  leadsAlbum = true;
  busy = false;
  vi.stubGlobal("fetch", (url: string | URL) => {
    const u = String(url);
    asked.push(u);
    const json = (status: number, body: unknown): Promise<Response> =>
      Promise.resolve(
        new Response(JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json" },
        }),
      );
    if (u.includes("/ws/2/artist?")) {
      if (busy) return json(503, { error: "busy" });
      // MusicBrainz knows a band by the whole of its joined name, and no one by a credit of several
      return searchedName(u).includes("Simon")
        ? json(200, {
            artists: [{ id: "a1", name: "Simon & Garfunkel", score: 100, type: "Group" }],
          })
        : json(200, { artists: [] });
    }
    return json(404, {});
  });
  vi.resetModules();
  ({ creditArtist } = await import("./artistInfo"));
  ({ creditParts } = await import("@shared/credits"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function who(credit: string, album: string | null): Promise<CreditArtist | null | undefined> {
  const got = creditArtist(credit, album);
  await vi.runAllTimersAsync();
  return got;
}

describe("a credit's names", () => {
  it("are read in the credit's order, however it joins them", () => {
    expect(creditParts("ISOxo, PYRO, ss3bby & Dj Rennessy")).toEqual([
      "ISOxo",
      "PYRO",
      "ss3bby",
      "Dj Rennessy",
    ]);
    expect(creditParts("Dusk Parade feat. June Vale")).toEqual(["Dusk Parade", "June Vale"]);
    expect(creditParts("ISOxo")).toEqual(["ISOxo"]);
  });
});

describe("who a shared credit's artist is", () => {
  it("is the album's artist when MusicBrainz knows no one by the whole credit and the album is the lead's", async () => {
    expect(await who("ISOxo & Brutalismus 3000", "HARDCORE DIVA")).toEqual({
      artist: "ISOxo",
      alongside: ["Brutalismus 3000"],
    });
    expect(albumAsked).toEqual([["ISOxo", "HARDCORE DIVA"]]);
    expect(await who("ISOxo, PYRO, ss3bby & Dj Rennessy", "HARDCORE DIVA")).toEqual({
      artist: "ISOxo",
      alongside: ["PYRO", "ss3bby", "Dj Rennessy"],
    });
  });

  it("is no one when the album isn't the lead's, or there is no album to ask by", async () => {
    leadsAlbum = false;
    expect(await who("ISOxo & Brutalismus 3000", "Someone Else's Album")).toBeNull();
    expect(await who("ISOxo & Brutalismus 3000", null)).toBeNull();
  });

  it("is a featured credit's lead with no album asked, as the tab's notes already read it", async () => {
    expect(await who("Dusk Parade feat. June Vale", null)).toEqual({
      artist: "Dusk Parade",
      alongside: ["June Vale"],
    });
    expect(albumAsked).toEqual([]);
  });

  it("is never split from a band MusicBrainz knows by the whole name, nor from a single name", async () => {
    expect(await who("Simon & Garfunkel", "Bookends")).toBeNull();
    expect(await who("ISOxo", "HARDCORE DIVA")).toBeNull();
    expect(albumAsked).toEqual([]);
    expect(asked.filter((u) => u.includes("/ws/2/artist?"))).toHaveLength(1);
  });

  it("is unknown, never a lead standing in, when MusicBrainz didn't answer", async () => {
    busy = true;
    expect(await who("ISOxo & Brutalismus 3000", "HARDCORE DIVA")).toBeUndefined();
    leadsAlbum = undefined;
    busy = false;
    expect(await who("ISOxo & Brutalismus 3000", "HARDCORE DIVA")).toBeUndefined();
  });
});
