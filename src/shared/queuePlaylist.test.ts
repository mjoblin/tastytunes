import { describe, expect, it } from "vitest";
import type { QueueListItem } from "./smoip";
import { queueAsPlaylist, queuePlaylistName } from "./queuePlaylist";

describe("the queue as a playlist", () => {
  it("keeps each track by its content, naming no server, and leaves out a row that says nothing", () => {
    expect(
      queueAsPlaylist([
        {
          id: 3,
          position: 0,
          metadata: {
            title: "Low Water",
            artist: "Band",
            album: "Record",
            art_url: "http://nas/1.jpg",
            duration: 201,
          },
        },
        { id: 4, position: 1, metadata: {} },
        { id: 5, position: 2 },
      ] as unknown as QueueListItem[]),
    ).toEqual([
      {
        title: "Low Water",
        artist: "Band",
        album: "Record",
        artUrl: "http://nas/1.jpg",
        serverUdn: null,
        serverName: null,
        objectId: null,
        durationSecs: 201,
      },
      {
        title: "Unknown track",
        artist: null,
        album: null,
        artUrl: null,
        serverUdn: null,
        serverName: null,
        objectId: null,
        durationSecs: null,
      },
    ]);
  });

  it("is named for when it was taken, the time with the date", () => {
    // the space before PM is a narrow one in newer builds of the language data
    const name = queuePlaylistName(new Date(2026, 6, 24, 19, 49), "en-US");
    expect(name.replace(/\s/gu, " ")).toBe("Queue — Jul 24, 7:49 PM");
  });
});
