import { describe, expect, it } from "vitest";
import {
  streamingLinkOf,
  streamingPlaces,
  type StreamingLink,
  type StreamingSubject,
} from "./streaming";

const SPOT = "6vQB3ZBxnQPP3jQcGV2qzg";
const album: StreamingSubject = {
  kind: "album",
  artist: "Neon Owls",
  title: "Slow Tide",
  id: null,
};
const link = (over: Partial<StreamingLink>): StreamingLink => ({
  service: "spotify",
  id: SPOT,
  country: null,
  title: "Slow Tide",
  ...over,
});
const placeOf = (
  service: string,
  links: StreamingLink[],
  region: string | null = "US",
  subject = album,
) => streamingPlaces(subject, links, region).find((p) => p.service === service);

describe("a streaming service's link, read", () => {
  it("takes the number from every form a service's address has had", () => {
    const forms: Array<[string, string, string | null]> = [
      [`https://open.spotify.com/album/${SPOT}`, SPOT, null],
      [`https://open.spotify.com/intl-de/album/${SPOT}?si=x`, SPOT, null],
      ["https://tidal.com/album/5162511", "5162511", null],
      ["https://tidal.com/browse/album/5162511", "5162511", null],
      ["https://listen.tidal.com/album/5162511", "5162511", null],
      ["https://open.qobuz.com/album/0060075324568", "0060075324568", null],
      ["https://play.qobuz.com/album/ombcx6uqh5bjc", "ombcx6uqh5bjc", null],
      ["http://www.qobuz.com/gb-en/album/slow-tide/0724384559953", "0724384559953", null],
      ["https://www.qobuz.com/us-en/album/-/0603497941032", "0603497941032", null],
      ["https://music.apple.com/gb/album/1440984569", "1440984569", "gb"],
      ["https://music.apple.com/us/album/slow-tide/1440984569", "1440984569", "us"],
      ["https://itunes.apple.com/MX/album/id323553797", "323553797", "mx"],
    ];
    for (const [url, id, country] of forms)
      expect(streamingLinkOf(url, "album"), url).toMatchObject({ id, country });
    expect(
      streamingLinkOf("https://www.qobuz.com/gb-en/interpreter/neon-owls/36819", "artist"),
    ).toEqual({ service: "qobuz", id: "36819", country: null });
  });

  it("is none for another site, another kind of page, or a number that isn't one", () => {
    for (const url of [
      "https://www.deezer.com/album/1959201",
      "https://open.spotify.com.example.org/album/" + SPOT,
      `https://open.spotify.com/track/${SPOT}`,
      "https://open.spotify.com/album/short",
      "https://tidal.com/album/5162511%2F..%2Fx",
      "https://music.apple.com/gb/album/",
      "javascript:alert(1)",
      "constructor",
      "",
    ])
      expect(streamingLinkOf(url, "album"), url).toBeNull();
  });
});

describe("where the four services have it", () => {
  it("is always the four, by name, a page where a link is known and a search where none is", () => {
    const places = streamingPlaces(album, [link({})], "US");
    expect(places.map((p) => [p.service, p.page])).toEqual([
      ["apple", false],
      ["qobuz", false],
      ["spotify", true],
      ["tidal", false],
    ]);
    expect(places.map((p) => p.url)).toEqual([
      "https://music.apple.com/us/search?term=Neon%20Owls%20Slow%20Tide",
      "https://www.qobuz.com/us-en/search/albums/Neon%20Owls%20Slow%20Tide",
      `https://open.spotify.com/album/${SPOT}`,
      "https://tidal.com/search?q=Neon%20Owls%20Slow%20Tide",
    ]);
  });

  it("opens the album's own title before a deluxe edition's, then the one most releases carry", () => {
    const deluxe = link({ service: "tidal", id: "1", title: "Slow Tide (deluxe)" });
    const once = link({ service: "tidal", id: "2" });
    const twice = link({ service: "tidal", id: "3", title: "slow tide " });
    expect(placeOf("tidal", [deluxe, deluxe, deluxe, once, twice, twice])?.url).toBe(
      "https://tidal.com/album/3",
    );
    expect(placeOf("tidal", [deluxe])?.url).toBe("https://tidal.com/album/1");
  });

  it("opens the edition playing before the album it is one of, and the album's where it has no page", () => {
    const links = [
      { service: "tidal", id: "111", country: null, title: "Harbor Lights" },
      { service: "tidal", id: "111", country: null, title: "Harbor Lights" },
      { service: "tidal", id: "222", country: null, title: "Harbor Lights…One Last Time" },
    ] as const;
    const tidal = (edition: string | null): string | undefined =>
      streamingPlaces(
        { kind: "album", artist: "The Band", title: "Harbor Lights", id: null, edition },
        links,
        "us",
      ).find((p) => p.service === "tidal")?.url;
    expect(tidal("Harbor Lights…One Last Time")).toBe("https://tidal.com/album/222");
    expect(tidal("Harbor Lights (Remastered)")).toBe("https://tidal.com/album/111");
    expect(tidal(null)).toBe("https://tidal.com/album/111");
  });

  it("opens Apple Music's page in the reader's own country alone, and searches there otherwise", () => {
    const gb = link({ service: "apple", id: "1440984569", country: "gb" });
    expect(placeOf("apple", [gb], "GB")).toMatchObject({
      url: "https://music.apple.com/gb/album/1440984569",
      page: true,
    });
    expect(placeOf("apple", [gb], "NZ")).toMatchObject({
      url: "https://music.apple.com/nz/search?term=Neon%20Owls%20Slow%20Tide",
      page: false,
    });
  });

  it("searches Qobuz's store for the country, the US one where it has none", () => {
    expect(placeOf("qobuz", [], "FR")?.url).toContain("qobuz.com/fr-fr/search/albums/");
    expect(placeOf("qobuz", [], "IS")?.url).toContain("qobuz.com/us-en/search/albums/");
    expect(placeOf("qobuz", [], null)?.url).toContain("qobuz.com/us-en/search/albums/");
    expect(placeOf("qobuz", [], "constructor")?.url).toContain("qobuz.com/us-en/");
  });

  it("searches for an artist by name alone and an album of many artists by its title alone", () => {
    const artist: StreamingSubject = { kind: "artist", artist: "AC/DC", title: "", id: null };
    expect(placeOf("spotify", [], "US", artist)?.url).toBe(
      "https://open.spotify.com/search/AC%2FDC/artists",
    );
    const mix: StreamingSubject = { ...album, artist: "Various Artists", title: "Kiwi Mix" };
    expect(placeOf("tidal", [], "US", mix)?.url).toBe("https://tidal.com/search?q=Kiwi%20Mix");
  });

  it("always searches for a track", () => {
    const track: StreamingSubject = { ...album, kind: "track", title: "Harbor" };
    expect(placeOf("spotify", [link({})], "US", track)).toEqual({
      service: "spotify",
      url: "https://open.spotify.com/search/Neon%20Owls%20Harbor/tracks",
      page: false,
    });
  });
});
