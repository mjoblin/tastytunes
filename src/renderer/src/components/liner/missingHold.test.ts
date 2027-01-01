import { describe, expect, it } from "vitest";
import type { ArtistAlbum } from "@shared/model";
import { heldSubject } from "./heldSubject";
import { missingAlbumHold, missingTrackHold } from "./missingHold";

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

describe("a track of that album, opened from its page", () => {
  const MBID = "6b6b6b6b-0000-4000-8000-000000000002";
  const row = { disc: 1, number: "2", title: "Low Tide", seconds: 201 };
  const page = heldSubject(missingAlbumHold(album, "Someone", MBID));

  it("is the song by its names, its album's page still behind its Album tab", () => {
    const hold = missingTrackHold(page, row);
    expect(hold && heldSubject(hold)).toMatchObject({
      held: "track",
      title: "Low Tide",
      artist: "Someone",
      album: "Early Hours",
      duration: 201,
      group: album.id,
      year: "2008",
      artistId: MBID,
      albumArtist: null,
    });
  });

  it("is a guest's own, the album still its artist's, and so is the next one opened from it", () => {
    const guest = missingTrackHold(page, { ...row, artist: "Someone Else" });
    const subject = guest && heldSubject(guest);
    expect(subject).toMatchObject({
      artist: "Someone Else",
      artistId: null,
      albumArtist: { name: "Someone", mbid: MBID },
    });
    const next = subject && missingTrackHold(subject, { ...row, title: "First Light" });
    expect(next && heldSubject(next)).toMatchObject({
      title: "First Light",
      artist: "Someone",
      artistId: MBID,
      albumArtist: null,
    });
  });

  it("opens a compilation's track as its own artist's, and one credited to nobody not at all", () => {
    const various = heldSubject(missingAlbumHold(album, "Various Artists", null));
    expect(missingTrackHold(various, row)).toBeNull();
    const theirs = missingTrackHold(various, { ...row, artist: "Someone" });
    expect(theirs && heldSubject(theirs)).toMatchObject({
      artist: "Someone",
      albumArtist: { name: "Various Artists", mbid: null },
    });
  });

  it("is nothing for an album no release group names", () => {
    expect(missingTrackHold({ ...page, group: null }, row)).toBeNull();
  });
});
