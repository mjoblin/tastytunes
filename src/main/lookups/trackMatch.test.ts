import { readFileSync } from "node:fs";
import { join } from "node:path";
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
    expect(pickRecording(candidates, "Jesus of Suburbia", "American Idiot", 548)?.id).toBe("suite");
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
    expect(
      pickRecording([remaster, original], "Jesus of Suburbia", "American Idiot", 241)?.id,
    ).toBe("orig");
    // a single edit out first, but 30 s shorter than the file: the album take is the file
    const single: MbRecording = {
      ...edit,
      id: "single",
      length: 211000,
      "first-release-date": "1996-11-01",
    };
    expect(pickRecording([single, remaster], "Jesus of Suburbia", "American Idiot", 241)?.id).toBe(
      "rem",
    );
  });

  it("keeps a weak hit with another title out, as before", () => {
    const other: MbRecording = { ...suite, id: "other", title: "Jesus of Suburbia Revisited" };
    expect(trackCandidates([other], "Jesus of Suburbia")).toEqual([]);
  });
});

// MusicBrainz's real answers to the app's own search (title, artist and album, 100 hits; 2026-11),
// trimmed to what the choice reads. In each, the song's well-known recording, on hundreds of
// releases, scores lowest; a copy on one release scores near 100.
const answer = (name: string): MbRecording[] =>
  (
    JSON.parse(
      readFileSync(join(__dirname, "__fixtures__", "recording-search", `${name}.json`), "utf8"),
    ) as { recordings: MbRecording[] }
  ).recordings;
const choose = (hits: MbRecording[], title: string, album: string, secs: number) =>
  pickRecording(trackCandidates(hits, title), title, album, secs);

describe("the well-known recording, which MusicBrainz scores lowest", () => {
  it("is Song 2 from Blur: the 65 on 242 releases, not the 100 on one", () => {
    const hits = answer("song2");
    const known = hits.find((r) => r.id.startsWith("b39b7227"));
    expect(known?.score).toBe(65);
    expect(hits[0].score).toBe(100);
    const got = choose(hits, "Song 2", "Blur", 121);
    expect(got?.id).toBe(known?.id);
    expect(got?.["first-release-date"]).toBe("1997-01-29");
    expect(got?.releases?.length).toBe(242);
  });

  it("is Billie Jean: a year alone is no earlier than the full date, and the most released wins", () => {
    const got = choose(answer("billiejean"), "Billie Jean", "Thriller", 294);
    expect(got?.id.startsWith("f980fc14")).toBe(true);
    expect(got?.title).toBe("Billie Jean");
    expect(got?.["first-release-date"]).toBe("1982-11-30");
  });

  it("is Wonderwall: the only hit on the album, taken at 51", () => {
    const hits = answer("wonderwall");
    const got = choose(hits, "Wonderwall", "(What's the Story) Morning Glory?", 259);
    expect(got?.score).toBe(51);
    expect(got?.["first-release-date"]).toBe("1995-10-02");
  });

  it("is the same one for a remaster's note in the title or the album, a file's or a service's", () => {
    const hits = answer("song2");
    for (const title of ["Song 2 (2012 Remaster)", "Song 2 - 2012 Remaster"])
      for (const album of ["Blur", "Blur (Remastered)"])
        expect(choose(hits, title, album, 121)?.id.startsWith("b39b7227"), title + album).toBe(
          true,
        );
  });

  it("is a radio edit's own where MusicBrainz lists one, and a live take is never the studio's", () => {
    const at = { score: 90, length: 240000, releases: [{ title: "Album", date: "2013" }] };
    const studio: MbRecording = { ...at, id: "studio", title: "Song" };
    const short: MbRecording = { ...at, id: "short", title: "Song (radio edit)" };
    expect(choose([studio, short], "Song (radio edit)", "Album", 240)?.id).toBe("short");
    expect(sameSongTitle("Song", "Song - Radio Edit")).toBe(true);
    expect(sameSongTitle("Song", "Song - Live at the Hall")).toBe(false);
  });
});
