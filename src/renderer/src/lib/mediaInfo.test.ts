import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaInfoQuery } from "@shared/model";
import type { QueueListItem, ZonePlayState } from "@shared/smoip";

const app = vi.hoisted((): { asked: unknown[] } => ({ asked: [] }));
vi.mock("@/api", () => ({
  tt: {
    mediaNodeInfo: (q: unknown) => {
      app.asked.push(q);
      return Promise.resolve(null);
    },
  },
}));
vi.mock("@/store", () => ({ useStore: { getState: () => ({}) } }));

import { fromQueueItem } from "@/lib/mediaRef";
import { lookupRefInfo, nowPlayingInfoTarget } from "./mediaInfo";

const metadata = {
  title: "Allegro",
  artist: "The Players",
  album: "Concertos",
  duration: 420,
  art_url: "http://nas.test/art/3.jpg?size=600",
};

beforeEach(() => {
  app.asked = [];
});

describe("which file the library is asked for", () => {
  it("is the copy playing, by its picture, length, rate and depth", () => {
    const playState = {
      state: "play",
      metadata: { ...metadata, sample_rate: 96000, bit_depth: 24, class: "stream.media.upnp" },
    } as unknown as ZonePlayState;
    const q = nowPlayingInfoTarget(playState, null)?.localQuery;
    expect(q?.facts).toEqual({
      art: "http://nas.test/art/3.jpg",
      host: "nas.test",
      secs: 420,
      rate: 96000,
      bits: 24,
    });
    // never as a disc is asked for, whose length a file must have
    expect(q?.durationSecs).toBeUndefined();
  });

  it("is asked for by the source, whatever the media server is named, and never for a service", () => {
    const asks = (source: string, playback_source: string, more = {}) =>
      nowPlayingInfoTarget(
        { state: "play", metadata: { ...metadata, source, playback_source, ...more } } as never,
        { source: { id: source, name: playback_source } } as never,
      )?.localQuery != null;
    expect(asks("MEDIA_PLAYER", "Newcastle NAS")).toBe(true);
    for (const id of ["SPOTIFY", "TIDAL", "QOBUZ", "CAST", "AIRPLAY", "ROON", "QPLAY", "BLUETOOTH"])
      expect(asks(id, "My Phone", { class: "md.track" }), id).toBe(false);
  });

  it("is the queue row's own, by its picture and its length", async () => {
    const ref = fromQueueItem({ id: 7, position: 0, metadata } as unknown as QueueListItem);
    await lookupRefInfo(ref!);
    const q = app.asked[0] as MediaInfoQuery;
    expect(q.artUrl).toBe(metadata.art_url);
    expect(q.facts).toMatchObject({ art: "http://nas.test/art/3.jpg", secs: 420 });
  });
});
