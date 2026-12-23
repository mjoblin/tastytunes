import { beforeEach, describe, expect, it, vi } from "vitest";
import { NOTES_UNANSWERED, type ArtistInfo, type NotesUnanswered } from "@shared/model";

type Asked = (name: string, force: boolean, mbid?: string | null) => Promise<unknown>;
const fetchArtistInfo = vi.fn<Asked>();
vi.mock("@/api", () => ({
  tt: {
    fetchArtistInfo: (name: string, force: boolean, mbid?: string | null) =>
      fetchArtistInfo(name, force, mbid),
  },
}));
const { artistHad, artistKey, artistUnanswered, askArtist, refreshArtist } =
  await import("./artistAnswers");

const artist = (over: Partial<ArtistInfo> = {}): ArtistInfo => ({
  name: "Band",
  summary: "A band.",
  wikipediaUrl: null,
  musicbrainzUrl: null,
  ...over,
});
const answers = (...given: Array<ArtistInfo | NotesUnanswered | null>): void => {
  for (const a of given) fetchArtistInfo.mockResolvedValueOnce(a);
};

describe("an artist's notes as asked", () => {
  beforeEach(() => fetchArtistInfo.mockReset());

  it("is one ask for every view of them, kept once whole", async () => {
    answers(artist());
    const [a, b] = await Promise.all([askArtist("One"), askArtist("One")]);
    expect(a).toEqual({ info: artist(), unanswered: false, whole: true });
    expect(b).toBe(a);
    await askArtist("One");
    expect(fetchArtistInfo).toHaveBeenCalledTimes(1);
  });

  it("says MusicBrainz never answered, and asks again at the next look", async () => {
    answers(NOTES_UNANSWERED, artist());
    expect(artistUnanswered("Two")).toBe(false);
    expect(await askArtist("Two")).toEqual({ info: null, unanswered: true, whole: false });
    // the next look says so at once, until MusicBrainz answers
    expect(artistUnanswered("Two")).toBe(true);
    expect((await askArtist("Two")).info?.name).toBe("Band");
    expect(artistUnanswered("Two")).toBe(false);
    expect(fetchArtistInfo).toHaveBeenCalledTimes(2);
  });

  it("shows what came in part and never keeps it for the session", async () => {
    answers(artist({ summary: null, incomplete: true }), artist());
    const part = await askArtist("Three");
    expect(part).toMatchObject({ unanswered: false, whole: false });
    expect(part.info?.incomplete).toBe(true);
    expect((await askArtist("Three")).info?.summary).toBe("A band.");
  });

  it("is nothing on record when main says so, a whole answer", async () => {
    answers(null);
    expect(await askArtist("Nobody")).toEqual({ info: null, unanswered: false, whole: true });
  });

  it("keeps an artist asked by their id apart from whoever the name finds", async () => {
    answers(artist({ name: "The one" }), artist({ name: "Another" }));
    await askArtist("Same Name", "id-1");
    await askArtist("Same Name");
    expect(artistHad(artistKey("Same Name", "id-1"))?.name).toBe("The one");
    expect(artistHad(artistKey("Same Name", null))?.name).toBe("Another");
  });

  it("refreshes an artist held by their id by it, never whoever the name finds", async () => {
    answers(artist({ name: "The one" }), artist({ name: "The one", summary: "Newer." }));
    await askArtist("Twin", "id-2");
    await refreshArtist("Twin", "id-2");
    expect(fetchArtistInfo).toHaveBeenLastCalledWith("Twin", true, "id-2");
    expect(artistHad(artistKey("Twin", "id-2"))?.summary).toBe("Newer.");
    expect(artistHad(artistKey("Twin", null))).toBeUndefined();
  });

  it("a refresh never takes away what was held: not for nothing, no answer or less", async () => {
    answers(artist());
    await askArtist("Four");
    for (const worse of [null, NOTES_UNANSWERED, artist({ summary: null, incomplete: true })]) {
      answers(worse);
      expect((await refreshArtist("Four")).info?.summary).toBe("A band.");
    }
    fetchArtistInfo.mockRejectedValueOnce(new Error("gone"));
    expect((await refreshArtist("Four")).info?.summary).toBe("A band.");
    answers(artist({ summary: "Newer." }));
    expect((await refreshArtist("Four")).info?.summary).toBe("Newer.");
    expect((await askArtist("Four")).info?.summary).toBe("Newer.");
  });
});
