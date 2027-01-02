/**
 * A station's logo where the streamer has none: kept by the station's name when the app starts it,
 * carried by the state passed on where the streamer gave no picture, never over its own.
 */
import { describe, expect, it } from "vitest";
import type { Presets, ZonePlayState } from "@shared/smoip";
import {
  logoFill,
  logoOfFrom,
  playStateWithLogo,
  presetsWithLogos,
  renamedLogo,
  reportedWithLogos,
  withLogo,
} from "./stationLogos";

const LOGO = "https://img.example/the-hits.png";
const radio = (art: string | null, station = "The Hits"): ZonePlayState =>
  ({
    state: "play",
    metadata: { class: "stream.radio", station, title: "It Wasn't Me", art_url: art },
  }) as unknown as ZonePlayState;

describe("a station's logo", () => {
  it("is kept by the station's name, the most recent last, the oldest let go past the cap", () => {
    const one = withLogo({}, "The Hits", LOGO);
    expect(one).toEqual({ "the hits": LOGO });
    // the same again changes nothing; a directory's empty or odd favicon is no picture
    expect(withLogo(one ?? {}, "The Hits", LOGO)).toBeNull();
    expect(withLogo({}, "The Hits", "")).toBeNull();
    expect(withLogo({}, "The Hits", "not a picture")).toBeNull();
    expect(withLogo({}, null, LOGO)).toBeNull();
    const full = { a: "https://x/a.png", b: "https://x/b.png" };
    expect(Object.keys(withLogo(full, "C", "https://x/c.png", 2) ?? {})).toEqual(["b", "c"]);
    // played again, a station moves to the young end
    expect(Object.keys(withLogo(full, "A", "https://x/a.png", 2) ?? {})).toEqual(["b", "a"]);
  });

  it("goes with its preset's new name", () => {
    expect(renamedLogo({ "the hits": LOGO }, "The Hits", "Hits NZ")).toEqual({
      "the hits": LOGO,
      "hits nz": LOGO,
    });
    expect(renamedLogo({}, "The Hits", "Hits NZ")).toBeNull();
  });

  it("is the kept one, else a hearted station's", () => {
    const logoOf = logoOfFrom({ "the hits": LOGO }, [
      { kind: "station", name: "Radio Two", favicon: "https://x/two.png" },
      { kind: "album", name: "Radio Three", favicon: "https://x/three.png" },
    ]);
    expect(logoOf("THE HITS")).toBe(LOGO);
    expect(logoOf("Radio Two")).toBe("https://x/two.png");
    expect(logoOf("Radio Three")).toBeNull();
    expect(logoOf(null)).toBeNull();
  });

  it("fills a playing station's picture where the streamer gave none, never over its own", () => {
    const logoOf = logoOfFrom({ "the hits": LOGO }, []);
    expect(playStateWithLogo(radio(null), null, logoOf)?.metadata?.art_url).toBe(LOGO);
    const own = radio("http://evo/art.jpg");
    expect(playStateWithLogo(own, null, logoOf)).toBe(own);
    // nor over now_playing's picture, nor for a station it has no logo for, nor off the radio
    const bare = radio(null);
    const np = { display: { art_url: "http://evo/np.jpg" } } as never;
    expect(playStateWithLogo(bare, np, logoOf)).toBe(bare);
    const other = radio(null, "Another Station");
    expect(playStateWithLogo(other, null, logoOf)).toBe(other);
    const track = { state: "play", metadata: { class: "md.track", title: "The Hits" } } as never;
    expect(playStateWithLogo(track, null, logoOf)).toBe(track);
  });

  it("names the logo a playing station is passed on with, and none while now_playing has a picture", () => {
    const logoOf = logoOfFrom({ "the hits": LOGO }, []);
    expect(logoFill(radio(null), null, logoOf)).toBe(LOGO);
    // the last album's picture still in now_playing a moment after the station starts: none yet,
    // and the logo once it clears (DeviceManager passes the station on again then)
    const stale = { display: { art_url: "http://evo/last-album.jpg" } } as never;
    expect(logoFill(radio(null), stale, logoOf)).toBeNull();
    expect(logoFill(radio("http://evo/art.jpg"), null, logoOf)).toBeNull();
    expect(logoFill(null, null, logoOf)).toBeNull();
  });

  it("fills a preset's picture where it has none", () => {
    const logoOf = logoOfFrom({ "the hits": LOGO }, []);
    const presets = {
      presets: [
        { id: 2, name: "The Hits", art_url: null },
        { id: 3, name: "Some Album", art_url: "http://evo/album.jpg" },
        { id: 4, name: "Unknown FM", art_url: null },
      ],
    } as unknown as Presets;
    const out = presetsWithLogos(presets, logoOf);
    expect(out?.presets?.map((p) => p.art_url)).toEqual([LOGO, "http://evo/album.jpg", null]);
    const none = { presets: [{ id: 4, name: "Unknown FM", art_url: null }] } as unknown as Presets;
    expect(presetsWithLogos(none, logoOf)).toBe(none);
  });

  it("is in both the playing station and the presets of what is read outside, the rest as said", () => {
    const logoOf = logoOfFrom({ "the hits": LOGO }, []);
    const presets = { presets: [{ id: 2, name: "The Hits", art_url: null }] } as unknown as Presets;
    const said = { playState: radio(null), nowPlaying: null, presets, zoneState: { mute: true } };
    const read = reportedWithLogos(said, logoOf);
    expect(read.playState?.metadata?.art_url).toBe(LOGO);
    expect(read.presets?.presets?.[0]?.art_url).toBe(LOGO);
    expect(read.zoneState).toBe(said.zoneState);
    // what the streamer said is left as it was, and nothing said stays nothing
    expect(said.playState.metadata?.art_url).toBeNull();
    expect(said.presets.presets?.[0]?.art_url).toBeNull();
    const nothing = reportedWithLogos({ playState: null, nowPlaying: null, presets: null }, logoOf);
    expect({ ...nothing }).toEqual({ playState: null, nowPlaying: null, presets: null });
  });
});
