import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AlbumDr, AudioAnalysis, MediaNode } from "@shared/model";

type Read = Pick<AudioAnalysis, "dr" | "loudHist">;
const app = vi.hoisted((): { files: Map<string, unknown>; kept: AlbumDr[] } => ({
  files: new Map(),
  kept: [],
}));
vi.mock("@/api", () => ({
  tt: {
    analyzingAlbums: () => Promise.resolve(),
    mediaBrowse: () =>
      Promise.resolve([...app.files.keys()].map((title) => ({ id: title, title }) as MediaNode)),
    audioAnalysisGet: () => Promise.resolve(null),
    albumDrPut: (_key: string, entry: AlbumDr) => {
      app.kept.push(entry);
      return Promise.resolve();
    },
  },
}));
vi.mock("@/store", () => ({
  useStore: { getState: () => ({ setAnalysisProgress: () => {}, setAlbumDrEntry: () => {} }) },
}));
vi.mock("@/hooks/useIndexPools", () => ({ useAlbumPools: () => null }));
vi.mock("@/components/media/waveformAnalysis", () => ({
  storedIsCurrent: () => Promise.resolve(false),
  analyzeTrack: (_udn: string, id: string) => Promise.resolve(app.files.get(id) ?? null),
}));

import { analyzeAlbum } from "./audioAnalysis";

const sweep = (files: Record<string, Read | null>) => {
  app.files = new Map(Object.entries(files));
  return analyzeAlbum({ id: "al", title: "LP", artist: "Band" } as MediaNode, "uuid:server", []);
};
const hist = [0, 5];

beforeEach(() => {
  app.kept = [];
});

describe("Analyze audio on an album", () => {
  it("records its DR, a silent track's 0 counted", async () => {
    const files = { a: { dr: 12, loudHist: hist }, b: { dr: 0, loudHist: [0, 0] } };
    expect(await sweep(files)).toMatchObject({ tracks: 2, analyzed: 2, dr: 6 });
    expect(app.kept.map((e) => e.dr)).toEqual([6]);
  });
  it("records none when a track's DR was withheld, every track analyzed all the same", async () => {
    const files = { a: { dr: 12, loudHist: hist }, b: { dr: 0, loudHist: null } };
    expect(await sweep(files)).toMatchObject({ tracks: 2, analyzed: 2, dr: null });
    expect(app.kept).toEqual([]);
  });
  it("records none when a track couldn't be read", async () => {
    const files = { a: { dr: 12, loudHist: hist }, b: null };
    expect(await sweep(files)).toMatchObject({ tracks: 2, analyzed: 1, dr: null });
    expect(app.kept).toEqual([]);
  });
});
