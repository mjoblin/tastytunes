import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CardGrid } from "./CardGrid";
import { cardRows } from "./cardRows";
import type { CardGridLayout } from "./useCardGrid";

/** A grid of `count` cards, four to a row, and which of its rows are drawn when it is windowed. */
function layout(
  count: number,
  breakAt: number | null,
  rows?: { first: number; last: number; padTop: number; padBottom: number },
  width = 700,
): CardGridLayout {
  return {
    width,
    cols: 4,
    drawn: {
      count,
      breakAt,
      windowed: rows != null,
      win: { firstVisible: 0, offsetOf: () => 0, ...(rows ?? { first: 0, last: 0 }) },
      wholeRef: { current: null },
      gap: 20,
      gridColumns: (n: number | "auto-fill") => `repeat(${n}, minmax(150px, 1fr))`,
      grid: cardRows(count, 4, breakAt),
    },
  } as unknown as CardGridLayout;
}

/** What is drawn, as words: each row's cards, the headings, the spacers' heights. */
function drawn(l: CardGridLayout, heading?: { of: "albums" | "artists"; words?: string }): string {
  const html = renderToStaticMarkup(
    createElement(CardGrid, {
      layout: l,
      heading,
      item: (i: number) => createElement("i", { key: i }, `${i} `),
    }),
  );
  return html
    .replace(/<div style="height:(\d+)px"><\/div>/g, "[$1px]")
    .replace(/<div data-card-row="true"[^>]*>/g, "/")
    .replace(/<div data-sort-break="(\w+)"[^>]*>([^<]*)<\/div>/g, "($1: $2) ")
    .replace(/<[^>]*>/g, "")
    .trim();
}

describe("a card grid drawn", () => {
  it("is every card in one grid below the threshold, the heading where the rest starts", () => {
    expect(drawn(layout(6, null))).toBe("0 1 2 3 4 5");
    expect(drawn(layout(6, 2), { of: "artists" })).toBe("0 1 (artists: Earlier, by name) 2 3 4 5");
    // nothing known, or everything: no card for the heading to sit over, or none left
    expect(drawn(layout(3, 3), { of: "artists" })).toBe("0 1 2");
    // a grid whose orders have no such part
    expect(drawn(layout(3, 1))).toBe("0 1 2");
  });

  it("is only the rows near the view past it, between spacers for the rest", () => {
    const rows = { first: 1, last: 2, padTop: 240, padBottom: 960 };
    expect(drawn(layout(400, null, rows))).toBe("[240px]/4 5 6 7 /8 9 10 11 [960px]");
  });

  it("puts the heading over the row the rest starts on", () => {
    const rows = { first: 0, last: 2, padTop: 0, padBottom: 0 };
    expect(drawn(layout(12, 5, rows), { of: "albums", words: "Not measured" })).toBe(
      "/0 1 2 3 /4 /(albums: Not measured) 5 6 7 8",
    );
  });

  it("draws none of a long grid until its width is measured", () => {
    const rows = { first: 0, last: 2, padTop: 0, padBottom: 0 };
    expect(drawn(layout(400, null, rows, 0))).toBe("");
  });
});
