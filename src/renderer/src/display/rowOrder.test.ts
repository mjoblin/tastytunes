import { describe, expect, it } from "vitest";
import {
  EDGE_PX,
  EDGE_SPEED,
  edgeSpeed,
  movedTo,
  moveFor,
  offSide,
  placeOver,
  sameOrder,
  stepsAside,
  withMoves,
} from "./rowOrder";

const rows = (...ids: number[]) => ids.map((id) => ({ id }));
const ids = (list: ReadonlyArray<{ id: number }>) => list.map((r) => r.id);
const all = (list: ReadonlyArray<{ id: number }>) => new Set(ids(list));

describe("a row moved by its grip", () => {
  it("is over the next place once it covers half of it, and never past the ends", () => {
    expect(placeOver(2, 34, 70, 6)).toBe(2);
    expect(placeOver(2, 36, 70, 6)).toBe(3);
    expect(placeOver(2, -106, 70, 6)).toBe(0);
    expect(placeOver(2, -900, 70, 6)).toBe(0);
    expect(placeOver(2, 900, 70, 6)).toBe(5);
  });

  it("has only the rows it passed step aside, into the room it left", () => {
    const aside = (from: number, to: number) => [0, 1, 2, 3, 4].map((i) => stepsAside(i, from, to));
    expect(aside(1, 3)).toEqual([0, 0, -1, -1, 0]);
    expect(aside(3, 1)).toEqual([0, 1, 1, 0, 0]);
    expect(aside(2, 2)).toEqual([0, 0, 0, 0, 0]);
  });

  it("brings the list along near an end, faster the nearer, and only the way it is going", () => {
    const at = (y: number, gone: number) => edgeSpeed(y, 100, 700, gone);
    expect(Math.abs(at(400, -50))).toBe(0);
    expect(at(100 + EDGE_PX / 2, -50)).toBe(-EDGE_SPEED / 4);
    expect(at(100, -50)).toBe(-EDGE_SPEED);
    expect(at(20, -50)).toBe(-EDGE_SPEED);
    expect(at(700, 50)).toBe(EDGE_SPEED);
    // taken up at an end, it stays till the finger goes further into it
    expect(Math.abs(at(690, 0))).toBe(0);
    expect(Math.abs(at(690, -10))).toBe(0);
  });

  it("is put back past the list's side, or at the screen's edge where nothing is beside it", () => {
    const wide = (x: number, was = false) => offSide(x, 180, 1000, 1180, was);
    expect([1000, 1040, 180, 140].map((x) => wide(x))).toEqual([false, false, false, false]);
    expect([1041, 139].map((x) => wide(x))).toEqual([true, true]);
    // out there, it takes coming a little further in
    expect([1030, 150, 1020, 160].map((x) => wide(x, true))).toEqual([true, true, false, false]);
    const phone = (x: number, was = false) => offSide(x, 12, 378, 390, was);
    expect([378, 384, 6].map((x) => phone(x))).toEqual([false, false, false]);
    expect([385, 5].map((x) => phone(x))).toEqual([true, true]);
    expect([369, 368].map((x) => phone(x, true))).toEqual([true, false]);
  });

  it("asks to go beside the row over it, or at the top beside the one under it", () => {
    const list = rows(1, 2, 3, 4);
    expect(ids(movedTo(list, 0, 2))).toEqual([2, 3, 1, 4]);
    expect(moveFor(list, 0, 2, all(list))).toEqual({ id: 1, beside: 3, below: true });
    expect(moveFor(list, 3, 0, all(list))).toEqual({ id: 4, beside: 1, below: false });
    expect(moveFor(list, 1, 1, all(list))).toBeNull();
  });

  it("goes beside the nearest one left when that one went while it was held", () => {
    const list = rows(1, 2, 3, 4);
    expect(moveFor(list, 0, 2, new Set([1, 2, 4]))).toEqual({ id: 1, beside: 2, below: true });
    expect(moveFor(list, 0, 2, new Set([1, 4]))).toEqual({ id: 1, beside: 4, below: false });
    expect(moveFor(list, 0, 2, new Set([1]))).toBeNull();
    // gone itself
    expect(moveFor(list, 0, 2, new Set([2, 3, 4]))).toBeNull();
  });

  it("stands as left until the queue says so, whatever else is in it by then", () => {
    const list = rows(1, 2, 3, 4);
    const first = { id: 1, beside: 3, below: true };
    const second = { id: 4, beside: 2, below: false };
    expect(ids(withMoves(list, [first]))).toEqual([2, 3, 1, 4]);
    expect(ids(withMoves(list, [first, second]))).toEqual([4, 2, 3, 1]);
    // asked again of a queue that has it already, nothing changes
    expect(ids(withMoves(rows(4, 2, 3, 1), [first, second]))).toEqual([4, 2, 3, 1]);
    expect(ids(withMoves(rows(1, 2, 3, 9, 4), [first]))).toEqual([2, 3, 1, 9, 4]);
    // its row or its neighbor gone
    expect(ids(withMoves(rows(2, 3), [first]))).toEqual([2, 3]);
    expect(ids(withMoves(rows(1, 2), [first]))).toEqual([1, 2]);
    expect(sameOrder(list, rows(1, 2, 3, 4))).toBe(true);
    expect(sameOrder(list, rows(1, 3, 2, 4))).toBe(false);
    expect(sameOrder(list, rows(1, 2, 3))).toBe(false);
  });
});
