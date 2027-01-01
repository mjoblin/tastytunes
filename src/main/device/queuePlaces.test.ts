import { describe, expect, it } from "vitest";
import type { QueueList } from "@shared/smoip";
import { placesBeside } from "./queuePlaces";

const queue = (...ids: Array<number | null>): QueueList =>
  ({ play_id: null, items: ids.map((id) => ({ id })) }) as unknown as QueueList;

describe("a move asked for by its neighbor", () => {
  it("goes below or above it, counted with the track taken out first", () => {
    const at = (id: number, beside: number, below: boolean) =>
      placesBeside(queue(1, 2, 3, 4, 5), id, beside, below);
    expect(at(1, 3, true)).toEqual({ from: 0, to: 2 });
    expect(at(5, 2, true)).toEqual({ from: 4, to: 2 });
    expect(at(4, 1, false)).toEqual({ from: 3, to: 0 });
    expect(at(2, 5, true)).toEqual({ from: 1, to: 4 });
    // already there
    expect(at(3, 2, true)).toEqual({ from: 2, to: 2 });
  });

  it("goes nowhere with either of them gone, or beside itself", () => {
    expect(placesBeside(queue(1, 2, 3), 9, 1, true)).toBeNull();
    expect(placesBeside(queue(1, 2, 3), 1, 9, true)).toBeNull();
    expect(placesBeside(queue(1, 2, 3), 2, 2, true)).toBeNull();
    expect(placesBeside(null, 1, 2, true)).toBeNull();
  });

  it("counts an entry with no id", () => {
    expect(placesBeside(queue(null, 1, 2), 2, 1, false)).toEqual({ from: 2, to: 1 });
  });

  it("follows the last move until another list arrives", () => {
    const first = queue(1, 2, 3, 4);
    expect(placesBeside(first, 1, 4, true)).toEqual({ from: 0, to: 3 });
    // 2, 3, 4, 1 by now, though the streamer hasn't said so
    expect(placesBeside(first, 4, 2, false)).toEqual({ from: 2, to: 0 });
    // somebody else's list is the queue
    expect(placesBeside(queue(1, 2, 3, 4), 4, 2, false)).toEqual({ from: 3, to: 1 });
  });
});
