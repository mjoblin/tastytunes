import { describe, expect, it } from "vitest";
import type { ArtistAlbum, MediaNode, TrackOnCopy } from "@shared/model";
import type { LinerHold } from "@/store";
import { heldSubject } from "./heldSubject";
import { missingAlbumHold, missingTrackHold } from "./missingHold";
import { gridTrackHold, trackPlace } from "./trackPlace";

const track = (id: string, title: string, more: Partial<MediaNode> = {}): MediaNode =>
  ({ id, title, artist: "Saltmarsh", album: "Tide Tables", serverUdn: "s", ...more }) as MediaNode;
const tracks = [
  track("1", "Low Water", { trackNumber: 1 }),
  track("2", "Slack", { trackNumber: 2 }),
  track("3", "High Water", { trackNumber: 3 }),
];
const album = { id: "a", title: "Tide Tables", artist: "Saltmarsh", serverUdn: "s" } as MediaNode;
const on = (at: number, of = tracks): TrackOnCopy => ({ album, tracks: of, at });
const held = (title: string) => heldSubject({ track: track("x", title) as never });
const titleOf = (h: LinerHold | null | undefined): string | null =>
  h && "track" in h ? h.track.title : null;

describe("the tracks beside the one showing", () => {
  it("are the copy's in running order, each opening the library's track", () => {
    const place = trackPlace(held("Slack"), on(1), null);
    expect(place).toMatchObject({ at: 2, of: 3 });
    expect([place?.before?.number, place?.before?.title]).toEqual(["1", "Low Water"]);
    expect(place?.after?.hold).toMatchObject({ track: { title: "High Water", objectId: "3" } });
  });

  it("are one alone at either end, and none on an album of one or for a track no album has", () => {
    expect(trackPlace(held("Low Water"), on(0), null)?.before).toBeNull();
    expect(trackPlace(held("High Water"), on(2), null)?.after).toBeNull();
    expect(trackPlace(held("Slack"), on(0, [tracks[1]]), null)).toBeNull();
    expect(trackPlace(held("Slack"), on(-1), null)).toBeNull();
    expect(trackPlace(held("Slack"), null, null)).toBeNull();
  });

  it("run on from disc to disc, each named by its number on its own", () => {
    const discs = [
      track("1", "One", { trackNumber: 102, discNumber: 1 }),
      track("2", "Two", { trackNumber: 201, discNumber: 2 }),
    ];
    const place = trackPlace(held("One"), on(0, discs), null);
    expect([place?.at, place?.after?.number]).toEqual([1, "1"]);
  });
});

describe("on an album the library doesn't have", () => {
  const listed: ArtistAlbum = {
    id: "5a5a5a5a-0000-4000-8000-000000000001",
    title: "Early Hours",
    year: 2008,
    kind: "studio",
    note: null,
    cover: null,
    copy: null,
  };
  const row = (number: string, title: string, seconds: number) => ({
    disc: 1,
    number,
    title,
    seconds,
  });
  const missing = {
    tracks: [row("1", "Intro", 60), row("2", "First Light", 200), row("3", "Intro", 90)],
  };
  const page = heldSubject(missingAlbumHold(listed, "Someone", null));
  const at = (i: number) => {
    const hold = missingTrackHold(page, missing.tracks[i]);
    if (!hold) throw new Error("no hold");
    return trackPlace(heldSubject(hold), null, missing);
  };

  it("are those listed, a title it has twice told by its length, the album kept behind them", () => {
    expect(at(1)).toMatchObject({ at: 2, of: 3 });
    expect(at(2)).toMatchObject({ at: 3, after: null });
    expect(at(0)?.after?.hold).toMatchObject({
      track: { title: "First Light", artist: "Someone" },
      from: { group: listed.id },
    });
  });

  it("is what a credits column opens too, when both list the same tracks", () => {
    const grid = { tracks: missing.tracks.map((t) => ({ number: t.number, title: t.title })) };
    expect(titleOf(gridTrackHold(grid, 1, page, null, missing))).toBe("First Light");
    expect(gridTrackHold({ tracks: grid.tracks.slice(1) }, 0, page, null, missing)).toBeNull();
  });
});

describe("a credits column's track on the library's copy", () => {
  const subject = heldSubject({ album });
  const grid = (...titles: string[]) => ({
    tracks: titles.map((title, i) => ({ number: String(i + 1), title })),
  });

  it("is the one in its place, or of its title where the release has others", () => {
    const same = grid("Low Water", "Slack (Remastered)", "High Water");
    expect(titleOf(gridTrackHold(same, 1, subject, on(-1), null))).toBe("Slack");
    const more = grid("Low Water", "Slack", "Flood", "High Water");
    expect(titleOf(gridTrackHold(more, 3, subject, on(-1), null))).toBe("High Water");
    expect(gridTrackHold(more, 2, subject, on(-1), null)).toBeNull();
  });
});
