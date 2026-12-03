import { describe, expect, it } from "vitest";
import { presetKind } from "./presetKind";

const p = (cls: string | null, type: string | null = null, airable: number | null = null) => ({
  id: 1,
  name: "A preset",
  class: cls,
  type,
  state: "OK",
  is_playing: false,
  art_url: null,
  airable_radio_id: airable,
});

describe("a preset's kind, in a word", () => {
  it("says Radio for a station, however it was saved", () => {
    expect(presetKind(p("stream.radio", "Radio", 3001))).toBe("Radio");
    expect(presetKind(p("stream.radio", "Stream"))).toBe("Radio");
    expect(presetKind(p(null, null, 42))).toBe("Radio");
  });
  it("says Library for an album, a track or a saved queue", () => {
    expect(presetKind(p("stream.media.upnp", "UPnP"))).toBe("Library");
    expect(presetKind(p("stream.media", "MediaQueue"))).toBe("Library");
  });
  it("names a service in its own spelling, and says nothing it can't name", () => {
    expect(presetKind(p("stream.service.tidal"))).toBe("TIDAL");
    expect(presetKind(p("stream.service.unknownthing"))).toBeNull();
    expect(presetKind(p("digital.coax"))).toBeNull();
    expect(presetKind(p(null))).toBeNull();
  });
});
