import { describe, expect, it } from "vitest";
import {
  blindSourceId,
  blindSourceName,
  cdReleaseId,
  cdToc,
  isInputPlayback,
  isStationLine,
  playKindOf,
  radioTrackTitle,
  selectableSources,
  trackTitle,
  type Source,
  type ZonePlayState,
} from "./smoip";

const TOC = "Tracks: 10 Length: 37:39";
const ART =
  "http://coverartarchive.org/release/d53751bc-0595-4a60-8425-d9a19478fb55/33406720128.jpg";

describe("a source playing blind", () => {
  const playing = (id: string | null, name: string | null = null) => ({ source: { id, name } });
  it("is an input or AirPlay at play, and never the queue or a streamer at rest", () => {
    const tv = playing("ARC", "TV");
    expect(blindSourceId({ state: "play" }, null, tv)).toBe("ARC");
    expect(blindSourceId({ state: "buffering" }, { source: "AIRPLAY" }, tv)).toBe("AIRPLAY");
    for (const state of ["pause", "stop", "not_ready", null])
      expect(blindSourceId({ state }, null, tv)).toBeNull();
    expect(blindSourceId({ state: "play" }, null, playing("MEDIA_PLAYER"))).toBeNull();
    expect(blindSourceId(null, null, tv)).toBeNull();
  });

  it("is named by its source, or said to be playing where it has no name", () => {
    expect(blindSourceName({ state: "play" }, null, playing("ARC", "TV"))).toBe("TV");
    expect(blindSourceName({ state: "play" }, null, playing("ARC"))).toBe("Playing");
    expect(blindSourceName({ state: "stop" }, null, playing("ARC", "TV"))).toBeNull();
  });
});

describe("cdToc: a disc's table of contents", () => {
  it("parses the streamer's title for a stopped disc, an hour's disc too", () => {
    expect(cdToc(TOC)).toEqual({ tracks: 10, secs: 2259 });
    expect(cdToc("Tracks: 18 Length: 1:12:30")).toEqual({ tracks: 18, secs: 4350 });
  });

  it("is null for a track's title", () => {
    expect(cdToc("Will of the People")).toBeNull();
  });
});

describe("cdReleaseId", () => {
  it("reads the release from a Cover Art Archive address and from no other picture", () => {
    expect(cdReleaseId(ART)).toBe("d53751bc-0595-4a60-8425-d9a19478fb55");
    expect(cdReleaseId("http://192.168.1.45/art/7.jpg")).toBeNull();
  });
});

describe("trackTitle", () => {
  it("drops a CD's table of contents and keeps every other title", () => {
    expect(trackTitle({ class: "md.track.cd", title: TOC })).toBeNull();
    expect(trackTitle({ class: "md.track.cd", title: "Liberation" })).toBe("Liberation");
    expect(trackTitle({ class: "stream.media.upnp", title: TOC })).toBe(TOC);
  });

  it("drops a wired input's own name", () => {
    expect(trackTitle({ class: "digital.arc", title: "TV ARC" })).toBeNull();
    expect(trackTitle({ class: "analogue.rca", title: "Aux" })).toBeNull();
  });
});

describe("a wired input names itself, never a track", () => {
  it("is the TV's ARC, optical, coax, USB audio and the analog inputs, by either class", () => {
    for (const c of ["digital.arc", "digital.toslink", "digital.coax", "digital.usb"])
      expect(isInputPlayback({ class: c }, null)).toBe(true);
    for (const c of ["analogue.xlr", "analogue.rca", "analogue.phono"])
      expect(isInputPlayback(null, { class: c })).toBe(true);
  });

  it("is the TV's input as the streamer reports it: play_state's md.input, now_playing's digital.arc", () => {
    expect(isInputPlayback({ class: "md.input" }, null)).toBe(true);
    expect(trackTitle({ class: "md.input", title: "TV ARC" })).toBeNull();
  });

  it("is never the CD, Bluetooth, a library, a service or the radio", () => {
    expect(isInputPlayback({ class: "md.track.cd" }, { class: "digital.cd" })).toBe(false);
    expect(isInputPlayback(null, { class: "bluetooth" })).toBe(false);
    expect(isInputPlayback(null, { class: "digital.bluetooth" })).toBe(false);
    expect(isInputPlayback({ class: "md.track.library" }, { class: "stream.media.upnp" })).toBe(
      false,
    );
    expect(isInputPlayback(null, { class: "stream.service.airplay" })).toBe(false);
    expect(isInputPlayback({ class: "stream.radio" }, null)).toBe(false);
    expect(isInputPlayback(null, null)).toBe(false);
  });
});

describe("what a play is, by who drives it", () => {
  const ps = (md: Record<string, unknown> | null, queueId: number | null = null): ZonePlayState =>
    ({ state: "play", queue_id: queueId, metadata: md }) as unknown as ZonePlayState;
  it("is radio, a queue play, or another app's, and unknown without a title", () => {
    expect(playKindOf(ps({ class: "stream.radio", station: "FIP", title: null }))).toBe("radio");
    expect(playKindOf(ps({ class: "md.track", title: "Song" }, 12))).toBe("queue");
    expect(playKindOf(ps({ class: "stream.service.airplay", title: "Song" }))).toBe("external");
    expect(playKindOf(ps({ class: "stream.service.airplay", title: null }))).toBeNull();
    expect(playKindOf(ps(null))).toBeNull();
    expect(playKindOf(null)).toBeNull();
  });
});

describe("a station's own line between songs is no song", () => {
  const TAG = "The Hits Hawkes Bay - All the Hits from the 90s 'til Now";
  it("opens with the station's name before its own ' - ', the last song's artist still beside it", () => {
    expect(isStationLine(TAG, "The Hits", "Post Malone feat. Morgan Wallen")).toBe(true);
    expect(isStationLine("The Hits - Today's Best Mix", "The Hits", "Shaggy")).toBe(true);
    expect(isStationLine("MAGIC radio - Live and Local", "Magic Radio", "Coldplay")).toBe(true);
  });

  it("is never a song: a version's note after the ' - ', no ' - ' at all, another name, or a station packing its artist into the title", () => {
    expect(isStationLine("Magic - Remastered 2009", "Magic", "Coldplay")).toBe(false);
    expect(isStationLine("Magic - Live at Wembley", "Magic", "Coldplay")).toBe(false);
    expect(isStationLine("Magic Carpet Ride - 2003 Remaster", "Magic", "Steppenwolf")).toBe(false);
    expect(isStationLine("Kiss - Radio Edit", "Kiss", "Prince")).toBe(false);
    expect(isStationLine("Magic Carpet Ride", "Magic", "Steppenwolf")).toBe(false);
    expect(isStationLine("The Hitsville Sound - Part One", "The Hits", "Shaggy")).toBe(false);
    expect(isStationLine("Capital Cities - Safe and Sound", "Capital", null)).toBe(false);
    expect(isStationLine(TAG, null, "Shaggy")).toBe(false);
  });

  it("is a station's ad break, its title Advertisement, with the last song's artist beside it or none", () => {
    expect(isStationLine("Advertisement", "The Hits", "Sonia Dada")).toBe(true);
    expect(isStationLine("Advertisement", "The Hits", null)).toBe(true);
    expect(isStationLine(" advertisement ", null, null)).toBe(true);
    expect(
      radioTrackTitle({ title: "Advertisement", station: "The Hits", artist: null }),
    ).toBeNull();
    expect(isStationLine("Advertising Space", "The Hits", "Robbie Williams")).toBe(false);
    expect(isStationLine("Advertisement for Myself", "The Hits", "A Band")).toBe(false);
  });

  it("is no song recorded or matched, like the station's name echoed", () => {
    expect(
      radioTrackTitle({ title: TAG, station: "The Hits", artist: "Red Hot Chili Peppers" }),
    ).toBeNull();
    expect(radioTrackTitle({ title: "The Hits", station: "The Hits", artist: null })).toBeNull();
    expect(
      radioTrackTitle({ title: "Galway Girl", station: "The Hits", artist: "Ed Sheeran" }),
    ).toBe("Galway Girl");
    expect(radioTrackTitle({ title: TAG, station: "The Hits", artist: null })).toBe(TAG);
  });
});

describe("the inputs a person can switch to", () => {
  const input = (id: string, name: string, order: number, shown = true): Source => ({
    id,
    name,
    default_name: name,
    class: "digital.coax",
    nameable: true,
    ui_selectable: shown,
    description: "",
    description_locale: "",
    preferred_order: order,
  });

  it("are the selectable ones, in the streamer's order, a shared name told apart", () => {
    const sources = [
      input("D2", "Turntable", 3),
      input("AIRPLAY", "AirPlay", 1, false),
      input("TV", "TV", 2),
      input("D1", "Turntable", 1),
    ];
    expect(selectableSources({ sources }).map((s) => [s.id, s.twin])).toEqual([
      ["D1", true],
      ["TV", false],
      ["D2", true],
    ]);
    expect(selectableSources(null)).toEqual([]);
  });

  it("a hidden input's name tells nothing apart", () => {
    const sources = [input("D1", "TV", 1), input("D2", "TV", 2, false)];
    expect(selectableSources({ sources }).map((s) => s.twin)).toEqual([false]);
  });
});
