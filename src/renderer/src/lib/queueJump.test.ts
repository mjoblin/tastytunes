import { describe, expect, it } from "vitest";
import { queueRowFor } from "./queueJump";

const rows = [
  { id: 10, title: "Where Do the Children Play?", album: "Tea for the Tillerman" },
  { id: 11, title: "Hard Headed Woman", album: "Tea for the Tillerman" },
  { id: 12, title: "Wild World", album: "Tea for the Tillerman" },
  { id: 13, title: "Wild World", album: "Greatest Hits" },
];

describe("a track of the playing album in the queue", () => {
  it("is its row by title and album", () => {
    expect(queueRowFor(rows, 10, { title: "wild world", album: "Tea for the Tillerman" })).toBe(12);
    expect(queueRowFor(rows, 10, { title: "Wild World", album: "Greatest Hits" })).toBe(13);
  });

  it("is never another artist's of the same names, where whose it is is asked", () => {
    const hits = [
      { id: 1, title: "Intro", album: "Greatest Hits", artist: "Someone Else" },
      { id: 2, title: "Intro", album: "Greatest Hits", artist: "Saltmarsh; A Guest" },
    ];
    const intro = { title: "Intro", album: "Greatest Hits" };
    expect(queueRowFor(hits, 1, { ...intro, by: { artist: "Saltmarsh" } })).toBe(2);
    expect(queueRowFor(hits, 1, { ...intro, by: { artist: "Nobody Here" } })).toBeNull();
    expect(queueRowFor(hits, 1, intro)).toBe(1);
  });

  it("is the first at or after the playing row when it's there twice", () => {
    const twice = [...rows, { id: 14, title: "Hard Headed Woman", album: "Tea for the Tillerman" }];
    expect(queueRowFor(twice, 12, { title: "Hard Headed Woman", album: null })).toBe(14);
    expect(queueRowFor(twice, 10, { title: "Hard Headed Woman", album: null })).toBe(11);
  });

  it("is the one of a twin title (an Allegro at 1, 4 and 7) by its place among them", () => {
    const album = [
      { id: 1, title: "Allegro", album: "Sonatas", duration: 300 },
      { id: 2, title: "Adagio", album: "Sonatas", duration: 400 },
      { id: 3, title: "Allegro", album: "Sonatas", duration: 300 },
      { id: 4, title: "Presto", album: "Sonatas", duration: 200 },
      { id: 5, title: "Allegro", album: "Sonatas", duration: 300 },
    ];
    // the third Allegro while the first plays, the second while the Adagio does: never the first
    expect(queueRowFor(album, 1, { title: "Allegro", album: "Sonatas", place: 2, of: 3 })).toBe(5);
    expect(queueRowFor(album, 2, { title: "Allegro", album: "Sonatas", place: 1, of: 3 })).toBe(3);
  });

  it("tells twin titles apart by their length where the queue holds them otherwise", () => {
    const rows = [
      { id: 1, title: "Intro", album: "Live", duration: 60 },
      { id: 2, title: "Song", album: "Live", duration: 250 },
      { id: 3, title: "Intro", album: "Live", duration: 95 },
    ];
    expect(queueRowFor(rows, 1, { title: "Intro", album: "Live", durationSecs: 95 })).toBe(3);
    expect(queueRowFor(rows, 3, { title: "Intro", album: "Live", durationSecs: 60 })).toBe(1);
  });

  it("is a title held once whatever its length, and of several none fitting, as if unknown", () => {
    const rows = [
      { id: 1, title: "Intro", album: "Live", duration: 60 },
      { id: 2, title: "Song", album: "Live", duration: 250 },
      { id: 3, title: "Intro", album: "Live", duration: 95 },
    ];
    // another copy's Song, five seconds longer: still its row
    expect(queueRowFor(rows, 1, { title: "Song", album: "Live", durationSecs: 255 })).toBe(2);
    // an Intro of neither length: the first at or after the playing row
    expect(queueRowFor(rows, 2, { title: "Intro", album: "Live", durationSecs: 70 })).toBe(3);
    expect(queueRowFor(rows, 1, { title: "Intro", album: "Live", durationSecs: 70 })).toBe(1);
  });

  it("is none when the queue doesn't hold it", () => {
    expect(
      queueRowFor(rows, 10, { title: "Father and Son", album: "Tea for the Tillerman" }),
    ).toBeNull();
  });
});
