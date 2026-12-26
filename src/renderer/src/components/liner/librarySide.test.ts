import { describe, expect, it } from "vitest";
import type { ArtistAlbum } from "@shared/model";
import { splitByLibrary } from "./librarySide";

const album = (owned: boolean): ArtistAlbum =>
  ({ copy: owned ? { serverUdn: "nas", id: "a" } : null }) as unknown as ArtistAlbum;

describe("the shelf's All / In library switch", () => {
  it("is there only where the library has some of the albums and not all", () => {
    expect(splitByLibrary([album(true), album(false)])).toBe(true);
    expect(splitByLibrary([album(true), album(true)])).toBe(false);
    expect(splitByLibrary([album(false)])).toBe(false);
    expect(splitByLibrary([])).toBe(false);
  });
});
