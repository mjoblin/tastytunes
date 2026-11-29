import { describe, expect, it } from "vitest";
import { pickRecording, sameSongTitle, trackCandidates, type MbRecording } from "./trackInfo";

// MusicBrainz's answer for "Jesus of Suburbia" by Green Day on "American Idiot", trimmed to what
// the choice reads, as it answered (2026-11): the original album recording is titled by its five
// movements, scores 62 and comes twelfth; its 2024 Dolby Atmos mix, titled plainly, tops it.
const AI = [{ title: "American Idiot", date: "2004-09-20" }];
const atmos: MbRecording = {
  id: "atmos",
  title: "Jesus of Suburbia",
  score: 100,
  length: 548976,
  "first-release-date": "2024-09-21",
  releases: [{ title: "American Idiot", date: "2024-09-21" }],
};
const edit: MbRecording = {
  id: "edit",
  title: "Jesus of Suburbia",
  score: 100,
  length: 254293,
  "first-release-date": "2004",
  releases: AI,
};
const demo: MbRecording = {
  id: "demo",
  title: "Jesus of Suburbia (demo)",
  score: 95,
  length: 141573,
  "first-release-date": "2024-10-25",
  releases: [{ title: "American Idiot", date: "2024-10-25" }],
};
const live: MbRecording = {
  id: "live",
  title: "Jesus of Suburbia",
  score: 91,
  length: 562453,
  "first-release-date": "2005-05-25",
  releases: [{ title: "Bullet in a Bible", date: "2005-11-14" }],
};
const suite: MbRecording = {
  id: "suite",
  title:
    "Jesus of Suburbia: I. Jesus of Suburbia / II. City of the Damned / III. I Don’t Care / IV. Dearly Beloved / V. Tales of Another Broken Home",
  score: 62,
  length: 548253,
  "first-release-date": "2004-09-20",
  releases: AI,
};

describe("which recording is the playing track", () => {
  it("knows a suite titled by its movements as the song, and nothing else as it", () => {
    expect(sameSongTitle(suite.title, "Jesus of Suburbia")).toBe(true);
    expect(sameSongTitle("jesus of suburbia", "Jesus of Suburbia")).toBe(true);
    expect(sameSongTitle("Jesus of Suburbia (demo)", "Jesus of Suburbia")).toBe(false);
    expect(sameSongTitle("Jesus of Suburbia Revisited", "Jesus of Suburbia")).toBe(false);
    expect(sameSongTitle("Holiday: Live", "Jesus of Suburbia")).toBe(false);
  });

  it("finds the original past its later mix: the suite is a candidate whatever its score, and the first out wins at the same length", () => {
    const candidates = trackCandidates([atmos, edit, demo, live, suite], "Jesus of Suburbia");
    expect(candidates.map((r) => r.id)).toContain("suite");
    expect(pickRecording(candidates, "American Idiot", 548)?.id).toBe("suite");
  });

  it("takes the original over a later remaster of the same length, and still the nearest length past two seconds", () => {
    const original: MbRecording = {
      ...edit,
      id: "orig",
      length: 241000,
      "first-release-date": "1997-02-10",
    };
    const remaster: MbRecording = {
      ...edit,
      id: "rem",
      length: 241900,
      "first-release-date": "2012-07-30",
    };
    expect(pickRecording([remaster, original], "American Idiot", 241)?.id).toBe("orig");
    // a single edit out first, but 30 s shorter than the file: the album take is the file
    const single: MbRecording = {
      ...edit,
      id: "single",
      length: 211000,
      "first-release-date": "1996-11-01",
    };
    expect(pickRecording([single, remaster], "American Idiot", 241)?.id).toBe("rem");
  });

  it("keeps a weak hit with another title out, as before", () => {
    const other: MbRecording = { ...suite, id: "other", title: "Jesus of Suburbia Revisited" };
    expect(trackCandidates([other], "Jesus of Suburbia")).toEqual([]);
  });
});
