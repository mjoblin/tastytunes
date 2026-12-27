import { describe, expect, it } from "vitest";
import type { MediaNode } from "@shared/model";
import { heartThere, type PageHearts } from "./pageHeart";

const here: PageHearts = {
  playing: { key: "track:song", on: true, album: "nas|al1" },
  library: new Set(["nas|al1"]),
  give: () => Promise.resolve(true),
};
const node = (n: Partial<MediaNode>): MediaNode =>
  ({ serverUdn: "nas", title: "Record", artist: "Band", ...n }) as MediaNode;

describe("which of the app's hearts a second screen's is", () => {
  it("is what plays, by the app's own key for it", () => {
    expect(heartThere(here, "playing")).toEqual({
      key: "track:song",
      on: true,
      ask: { playing: "track:song" },
    });
    expect(heartThere({ ...here, playing: null }, "playing")).toBeNull();
  });

  it("is a copy's by its server and its id, another copy of the same album its own", () => {
    expect(heartThere(here, node({ id: "al1", isContainer: true }))).toMatchObject({
      on: true,
      ask: { kind: "album", server: "nas", id: "al1" },
    });
    expect(heartThere(here, node({ id: "al2", isContainer: true }))?.on).toBe(false);
    expect(heartThere(here, node({ id: "t1", isContainer: false }))?.ask).toEqual({
      kind: "track",
      server: "nas",
      id: "t1",
    });
  });

  it("is none where the page offers none, and for a track with no artist", () => {
    expect(heartThere(null, "playing")).toBeNull();
    expect(heartThere(here, node({ id: "t1", isContainer: false, artist: null }))).toBeNull();
    expect(
      heartThere(here, node({ id: "al1", isContainer: true, serverUdn: undefined })),
    ).toBeNull();
  });
});
