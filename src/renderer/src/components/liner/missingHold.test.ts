import { describe, expect, it } from "vitest";
import type { ArtistAlbum } from "@shared/model";
import { missingAlbumHold } from "./missingHold";

const album: ArtistAlbum = {
  id: "5a5a5a5a-0000-4000-8000-000000000001",
  title: "Early Hours",
  year: 2008,
  kind: "studio",
  note: null,
  cover: null,
  copy: null,
};

describe("the hold for an album the library doesn't have", () => {
  it("carries its release group, and its artist's id where their shelf was asked by it", () => {
    const byId = missingAlbumHold(album, "Someone", "6b6b6b6b-0000-4000-8000-000000000002");
    expect(byId).toMatchObject({
      group: album.id,
      artistMbid: "6b6b6b6b-0000-4000-8000-000000000002",
    });
    expect("album" in byId && byId.album).toMatchObject({
      title: "Early Hours",
      artist: "Someone",
      year: "2008",
    });
  });

  it("carries no id where the shelf was asked by name", () => {
    expect(missingAlbumHold(album, "Someone", null)).not.toHaveProperty("artistMbid");
  });
});
