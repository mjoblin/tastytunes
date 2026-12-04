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

  it("is the first at or after the playing row when it's there twice", () => {
    const twice = [...rows, { id: 14, title: "Hard Headed Woman", album: "Tea for the Tillerman" }];
    expect(queueRowFor(twice, 12, { title: "Hard Headed Woman", album: null })).toBe(14);
    expect(queueRowFor(twice, 10, { title: "Hard Headed Woman", album: null })).toBe(11);
  });

  it("is none when the queue doesn't hold it", () => {
    expect(
      queueRowFor(rows, 10, { title: "Father and Son", album: "Tea for the Tillerman" }),
    ).toBeNull();
  });
});
