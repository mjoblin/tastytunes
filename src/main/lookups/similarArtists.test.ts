import { describe, expect, it } from "vitest";
import { similarIn } from "./similarArtists";

// ListenBrainz's labs answer as it comes (checked against the live service: an array of artists,
// each with its MusicBrainz id, name, a comment, a type and a score, most similar first).
describe("who an artist's listeners also play", () => {
  const asked = "a74b1b7f-71a5-4011-9441-d0b5e4122711";
  it("are the answer's artists in its order, each once, never the one asked, an id or name missing skipped", () => {
    const body = [
      { artist_mbid: "5B11F4CE-A62D-471E-81FC-A69A8278C7DA", name: "Nirvana", score: 11156 },
      { artist_mbid: asked, name: "Radiohead", score: 9000 },
      {
        artist_mbid: "8bfac288-ccc5-448d-9573-c33ea2aa5c30",
        name: " Red Hot Chili Peppers ",
        score: 10587,
      },
      { artist_mbid: "5b11f4ce-a62d-471e-81fc-a69a8278c7da", name: "Nirvana", score: 100 },
      { artist_mbid: "not-an-id", name: "Nobody" },
      { artist_mbid: "9c9f1380-2516-4fc9-a3e6-f9f61941d090", name: "" },
    ];
    expect(similarIn(body, asked)).toEqual([
      { name: "Nirvana", mbid: "5b11f4ce-a62d-471e-81fc-a69a8278c7da" },
      { name: "Red Hot Chili Peppers", mbid: "8bfac288-ccc5-448d-9573-c33ea2aa5c30" },
    ]);
    expect(similarIn({ error: "no" }, asked)).toEqual([]);
  });
});
