import { beforeAll, describe, expect, it, vi } from "vitest";
import { Gallery } from "./gallery";
import { NO_FOOT, type SceneFoot, type SceneFrame, type SceneLiner } from "./types";

/**
 * THE GALLERY'S WORDS AND THE DISPLAY'S FOOT: the track's name and the clock stand in full-screen
 * display's bottom corners and the progress strip runs under them, whatever the screen's size, so
 * no moment may write or draw its own foot where they are. Drawn on a stand-in canvas that keeps
 * what was written and drawn, and where.
 */
interface Mark {
  what: string;
  left: number;
  right: number;
  bottom: number;
}

function standInCanvas(): { ctx: CanvasRenderingContext2D; marks: Mark[] } {
  const marks: Mark[] = [];
  const state = { font: "10px x", textAlign: "left", letterSpacing: "0px" };
  const px = (): number => Number(/([\d.]+)px/.exec(state.font)?.[1] ?? 10);
  const width = (t: string): number => t.length * (px() * 0.6 + parseFloat(state.letterSpacing));
  const nothing = (): void => {};
  const ctx = Object.assign(state, {
    fillText(t: string, x: number, y: number) {
      const w = width(t);
      const left =
        state.textAlign === "right" ? x - w : state.textAlign === "center" ? x - w / 2 : x;
      marks.push({ what: t, left, right: left + w, bottom: y });
    },
    measureText: (t: string) => ({ width: width(t) }),
    fillRect: (x: number, y: number, w: number, h: number) =>
      marks.push({ what: "rect", left: x, right: x + w, bottom: y + h }),
    drawImage: (_: unknown, x: number, y: number, w: number, h: number) =>
      marks.push({ what: "picture", left: x, right: x + w, bottom: y + h }),
    // a disc's place: the library mark's on the wall
    arc: (x: number, y: number, r: number) =>
      marks.push({ what: "disc", left: x - r, right: x + r, bottom: y + r }),
    createRadialGradient: () => ({ addColorStop: nothing }),
    createLinearGradient: () => ({ addColorStop: nothing }),
    ...Object.fromEntries(
      "save restore beginPath moveTo lineTo closePath fill stroke setLineDash strokeRect translate rotate"
        .split(" ")
        .map((k) => [k, nothing]),
    ),
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, marks };
}

const picture = (width: number, height: number) =>
  ({ width, height }) as unknown as NonNullable<SceneLiner["cover"]>;
const CREDIT = "Photo by a photographer with a long name, Wikimedia Commons";
const LINER: SceneLiner = {
  key: "a",
  title: "A Song With a Fairly Long Name",
  album: "The Album It Is From",
  artist: "The Mock Artists",
  cover: picture(600, 600),
  playing: true,
  scans: [picture(800, 800), picture(1600, 800)],
  scanNames: ["Front + sticker and shrinkwrap", "Front · gatefold outer"],
  lines: Array.from({ length: 8 }, () => Float32Array.from([0.2, 0.8, 0.4, 0.6])),
  at: 5,
  mark: null,
  about: "Formed 1988 in London · rock, new wave",
  photo: null,
  disc: null,
  wall: Array.from({ length: 50 }, (_, i) => ({
    title: `Album ${i}`,
    year: 1980 + i,
    cover: picture(120, 120),
    owned: true,
    playing: i === 46,
  })),
  step: 0,
};
const PHOTO: SceneLiner = {
  ...LINER,
  photo: { picture: picture(1600, 900), credit: { by: CREDIT, license: "CC BY-SA 4.0" } },
};
const MOMENTS = ["sleeve", "poster", "booklet", "artist", "wall"] as const;

/** What one moment draws, stepped to by hand as the Gallery tab steps, with no fade. */
function drawn(
  moment: (typeof MOMENTS)[number],
  w: number,
  h: number,
  foot: SceneFoot,
  liner = LINER,
) {
  const rgb = [120, 120, 120];
  const frame = (step: number): SceneFrame =>
    ({
      now: 0,
      dt: 0.016,
      w,
      h,
      foot,
      position: 60,
      duration: 300,
      playing: true,
      real: true,
      loudAt: () => 1,
      lyric: { text: "A line" },
      title: liner.title,
      subtitle: liner.artist,
      deck: { album: liner.album, art: null, artKey: null },
      liner: { ...liner, step },
      palette: { light: false, bg: rgb, ink: rgb, dim: rgb, faint: rgb, gold: rgb, accent: [rgb] },
      font: "x",
      reduced: true,
      mini: false,
    }) as unknown as SceneFrame;
  const scene = new Gallery();
  let canvas = standInCanvas();
  scene.draw(canvas.ctx, frame(0));
  for (let k = 1; k <= MOMENTS.indexOf(moment); k++) {
    canvas = standInCanvas();
    scene.draw(canvas.ctx, frame(k));
  }
  // the stage's own fills (its ground, its wash, a photo and its shade) reach the foot by design
  return canvas.marks.filter((m) => !(m.right - m.left >= w && m.bottom >= h));
}

const FOOT: SceneFoot = { strip: 40, corners: 89, clock: 108 };
const SCREENS = [
  [2560, 1440],
  [1728, 1084],
  [1280, 800],
  [1133, 744],
  [1024, 1366],
  [744, 1133],
  [844, 390],
] as const;

describe("the Gallery in full-screen display", () => {
  // the labels' font is read off the page's styles once
  beforeAll(() => {
    vi.stubGlobal("document", { documentElement: {} });
    vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "mono" }));
    return () => vi.unstubAllGlobals();
  });

  it.each(SCREENS)("keeps every moment above the corners' words at %i by %i", (w, h) => {
    for (const m of MOMENTS) {
      const marks = drawn(m, w, h, FOOT);
      expect(marks.length, m).toBeGreaterThan(1);
      for (const k of marks) {
        expect(k.bottom, `${m}: ${k.what}`).toBeLessThanOrEqual(h - FOOT.corners);
        expect(k.right, `${m}: ${k.what}`).toBeLessThanOrEqual(w);
        expect(k.left, `${m}: ${k.what}`).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it.each(SCREENS)("keeps a photo's credit off the strip and the clock at %i by %i", (w, h) => {
    const marks = drawn("artist", w, h, FOOT, PHOTO);
    const credit = marks.find((m) => m.what.endsWith("CC BY-SA 4.0"));
    expect(credit?.bottom).toBeLessThan(h - FOOT.strip);
    expect(credit?.right).toBeLessThan(w - FOOT.clock);
    for (const k of marks)
      if (k !== credit) expect(k.bottom, k.what).toBeLessThanOrEqual(h - FOOT.corners);
  });

  it("draws every album of the wall in full color, the library's marked inside their covers", () => {
    const wall = LINER.wall.slice(0, 12).map((a, i) => ({ ...a, owned: i % 3 === 0 }));
    const marks = drawn("wall", 1728, 1084, NO_FOOT, { ...LINER, wall });
    const covers = marks.filter((m) => m.what === "picture");
    const discs = marks.filter((m) => m.what === "disc");
    expect(covers).toHaveLength(12);
    expect(discs).toHaveLength(4);
    discs.forEach((d, i) => {
      const cover = covers[i * 3];
      expect(d.left).toBeGreaterThan((cover.left + cover.right) / 2);
      expect(d.right).toBeLessThan(cover.right);
      expect(d.bottom).toBeLessThan(cover.bottom);
    });
  });

  it("fades the booklet out at the pages it was showing", () => {
    const pages = ["p1", "p2", "p3", "p4", "p5", "p6"];
    const liner = {
      ...LINER,
      scans: pages.map(() => picture(800, 800)),
      scanNames: pages,
      lines: [],
      about: null,
      wall: [],
    };
    const rgb = [120, 120, 120];
    const scene = new Gallery();
    const shown: string[] = [];
    // the sleeve, the booklet, and the sleeve again
    for (let t = 0; t < 30; t += 0.1) {
      const { ctx, marks } = standInCanvas();
      scene.draw(ctx, {
        now: t * 1000,
        dt: 0.1,
        w: 1180,
        h: 820,
        foot: NO_FOOT,
        position: 60,
        duration: 300,
        playing: true,
        loudAt: () => 1,
        lyric: null,
        title: liner.title,
        subtitle: liner.artist,
        deck: { album: liner.album, art: null, artKey: null },
        liner,
        palette: {
          light: false,
          bg: rgb,
          ink: rgb,
          dim: rgb,
          faint: rgb,
          gold: rgb,
          accent: [rgb],
        },
        font: "x",
        reduced: false,
        mini: false,
      } as unknown as SceneFrame);
      const caption = marks.find((m) => m.what.endsWith("OF 6"))?.what;
      if (caption && caption !== shown.at(-1)) shown.push(caption);
    }
    expect(shown.map((c) => c.slice(-6))).toEqual(["2 OF 6", "4 OF 6", "6 OF 6"]);
  });

  it("has the whole stage with nothing at the foot", () => {
    const caption = drawn("booklet", 1600, 1000, NO_FOOT).find((m) => m.what.includes("2 OF 2"));
    expect(caption?.bottom).toBeCloseTo(940);
    const credit = drawn("artist", 1600, 1000, NO_FOOT, PHOTO).find((m) =>
      m.what.includes("CC BY"),
    );
    expect(credit?.bottom).toBeCloseTo(970);
    expect(credit?.right).toBeCloseTo(1552);
  });
});
