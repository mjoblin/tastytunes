import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { beforeAll, describe, expect, it } from "vitest";
import { playAlbumKey, playKey } from "@shared/model";
import { COVERS_MAX, THUMBS_MAX, recentAlbumCoverGet, recentCoverGet } from "./recentArt";

const EARLIER = "data:image/jpeg;base64,RUFSTElFUg==";
const LATER = "data:image/jpeg;base64,TEFURVI=";
const LONE = "data:image/jpeg;base64,TE9ORQ==";
const cacheDir = (): string => join(app.getPath("userData"), "cache");

beforeAll(() => {
  mkdirSync(cacheDir(), { recursive: true });
  // the old single file, as a build before kept it
  writeFileSync(
    join(cacheDir(), "recentcover.json"),
    JSON.stringify({
      version: 1,
      entries: [
        [playKey("Opening Song", "Copy Band", "Kept Record"), { v: EARLIER, at: 1 }],
        [playKey("Closing Song", "Copy Band", "Kept Record"), { v: LATER, at: 2 }],
        [playKey("Lone Song", "Copy Band", "Lone Record"), { v: LONE, at: 3 }],
        [playKey("Bad Song", "Copy Band", "Bad Record"), { v: "not a picture", at: 4 }],
      ],
    }),
  );
});

describe("the full-size cover copies", () => {
  it("move from the old single file into a file each on the first read, a picture only", () => {
    expect(recentCoverGet(playKey("Lone Song", "Copy Band", "Lone Record"))).toBe(LONE);
    expect(recentCoverGet(playKey("Bad Song", "Copy Band", "Bad Record"))).toBeNull();
    expect(readdirSync(join(cacheDir(), "recentcover"))).toHaveLength(3);
    // the old file stays where it was, for a build from before
    expect(existsSync(join(cacheDir(), "recentcover.json"))).toBe(true);
  });

  it("are kept for every play the log keeps a thumbnail for, far past the old 48", () => {
    expect(COVERS_MAX).toBe(THUMBS_MAX);
    expect(COVERS_MAX).toBeGreaterThan(48);
  });

  it("answer a play with none its album's, the copy most recently used", () => {
    const album = playAlbumKey(playKey("Middle Song", "Copy Band", "Kept Record"));
    expect(album).not.toBeNull();
    expect(recentAlbumCoverGet(album as string)).toBe(LATER);
    // a use makes the earlier one the most recent
    expect(recentCoverGet(playKey("Opening Song", "Copy Band", "Kept Record"))).toBe(EARLIER);
    expect(recentAlbumCoverGet(album as string)).toBe(EARLIER);
    expect(recentAlbumCoverGet("nobody|no record")).toBeNull();
  });
});
