import { MONO_SEP } from "@shared/model";
import type { Scene, SceneFrame, SceneKey, SceneLiner, ScenePicture } from "./types";
import { sceneFont } from "../type";
import { clamp, ellipsize, mix, rgb, rgba, wrap } from "./lib";

/**
 * GALLERY (0.18.0, Liner Notes step 5). The album one moment at a time, each a single picture
 * built from what Liner Notes holds: the sleeve (the cover, the title, the lyric line and the
 * song's own loudness), the poster (every track's loudness as one drawing, the playing one in
 * gold with a dot where it is), the booklet (its scans two at a time, turning by themselves), the
 * artist (their mark and a line of who they are), the wall (their albums, the ones you have lit,
 * the missing ones' covers grey and dim as the Artist tab's shelf shows them, the playing one
 * ringed). Each holds a while and gives way to the next; a moment with nothing to
 * show is skipped; a new track returns to the sleeve. The Liner
 * Notes screen's Gallery tab steps through them by hand. Reduced motion cuts instead of fading.
 */
export const GALLERY_KEY: SceneKey = {
  reads: [
    { shows: "The sleeve", means: "The album art, the track, the lyric line and its loudness." },
    { shows: "The poster", means: "Every track's loudness, the playing one in gold." },
    { shows: "The booklet", means: "The album's booklet, two pages at a time." },
    { shows: "The artist", means: "Their mark, and a line of who they are." },
    { shows: "The wall", means: "Their albums, the ones in your library lit." },
  ],
  honesty: [
    "The poster and the booklet need the album measured and its booklet found; until then they are skipped.",
  ],
};

type Moment = "sleeve" | "poster" | "booklet" | "artist" | "wall";
const MOMENTS: readonly Moment[] = ["sleeve", "poster", "booklet", "artist", "wall"];
/** Seconds a moment holds, a fade between two, and a booklet's page turn. */
const HOLD = 14;
const FADE = 1.2;
const TURN = 5;
/** The breath between a moment's words and what stands at the stage's foot, in pixels: enough for
 *  the glass, whose Fill draws the foot's middle a few pixels lower. */
const FOOT_GAP = 14;
/** A missing album's cover on the wall, as the Artist tab's shelf dims it (ArtistRun's
 *  opacity-[0.38]). */
const WALL_MISSING_ALPHA = 0.38;
/** The booklet's pages drawn in its moment: a spread each turn (its material fetches no more). */
export const BOOKLET_PAGES = Math.ceil(HOLD / TURN) * 2;

/**
 * THE HEIGHT A MOMENT IS LAID OUT IN, for one whose lowest part ends `at` of it: the whole stage in
 * a window, and in full-screen display what stands clear of the corners' words and the strip at
 * the foot. The track's name stood on the moments' own words there, and on a small screen on the
 * song's loudness too. The moment keeps its shape and is only drawn a little shorter.
 */
function heightFor(f: SceneFrame, at: number): number {
  const foot = Math.max(f.foot.strip, f.foot.corners);
  return foot > 0 ? Math.min(f.h, (f.h - foot - FOOT_GAP) / at) : f.h;
}

/** A small label's size: the height's on a wide stage, the width's on an upright one, where a line
 *  sized by the height alone ran past the edge. */
const labelPx = (w: number, h: number): number => Math.max(10, Math.min(h * 0.022, w * 0.016));

/** Whether a moment has anything to show. */
function shows(m: Moment, l: SceneLiner | null): boolean {
  switch (m) {
    case "sleeve":
      return true;
    case "poster":
      return (l?.lines.filter((x) => x != null).length ?? 0) >= 2;
    case "booklet":
      return (l?.scans.length ?? 0) >= 1;
    case "artist":
      return !!(l?.photo || l?.mark || l?.about);
    case "wall":
      return (l?.wall.length ?? 0) >= 3;
  }
}

export class Gallery implements Scene {
  private at = 0;
  private held = 0;
  /** The moment fading out, how long it had held (the booklet stays at its pages), and how far the
   *  fade has got (1: done). */
  private from: number | null = null;
  private fromHeld = 0;
  private fade = 1;
  private title: string | null = null;
  private step: number | null = null;
  /** The mark, inked in the palette's ink, kept while the mark and the ink are the same. */
  private inked: { src: ScenePicture; ink: string; canvas: HTMLCanvasElement } | null = null;
  /** A missing album's cover made grey once, as the shelf's grayscale draws it. */
  private greyed = new WeakMap<ScenePicture, HTMLCanvasElement>();

  /** The next moment with something to show, `by` places on (back with a negative). */
  private next(from: number, by: number, l: SceneLiner | null): number {
    for (let k = 1; k <= MOMENTS.length; k++) {
      const i = (((from + by * k) % MOMENTS.length) + MOMENTS.length) % MOMENTS.length;
      if (shows(MOMENTS[i], l)) return i;
    }
    return 0;
  }

  private go(to: number, f: SceneFrame): void {
    if (to === this.at) return;
    this.from = f.reduced ? null : this.at;
    this.fromHeld = this.held;
    this.fade = f.reduced ? 1 : 0;
    this.at = to;
    this.held = 0;
  }

  draw(ctx: CanvasRenderingContext2D, f: SceneFrame): void {
    const l = f.liner;
    // a new subject returns to the sleeve (a new track, while it follows what plays; a held album
    // stays put whatever plays); the tab's next and previous step by hand
    const title = l ? l.title : f.title;
    if (title !== this.title) {
      this.title = title;
      this.go(0, f);
      this.from = null;
      this.fade = 1;
    }
    const step = l?.step ?? 0;
    if (this.step === null) this.step = step;
    if (step !== this.step) {
      this.go(this.next(this.at, Math.sign(step - this.step), l), f);
      this.step = step;
    }
    if (!f.mini) {
      this.held += f.dt;
      if (this.held >= HOLD || !shows(MOMENTS[this.at], l)) this.go(this.next(this.at, 1, l), f);
    }
    if (this.fade < 1) this.fade = clamp(this.fade + f.dt / FADE);

    const P = f.palette;
    ctx.fillStyle = rgb(P.bg);
    ctx.fillRect(0, 0, f.w, f.h);
    this.wash(ctx, f);
    const moment = f.mini ? "sleeve" : MOMENTS[this.at];
    if (this.from !== null && this.fade < 1) {
      ctx.save();
      ctx.globalAlpha = 1 - this.fade;
      this.paint(ctx, f, MOMENTS[this.from], l, this.fromHeld);
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = this.fade;
      this.paint(ctx, f, moment, l);
      ctx.restore();
    } else this.paint(ctx, f, moment, l);
  }

  /** A soft light from the art's colors, behind every moment. */
  private wash(ctx: CanvasRenderingContext2D, f: SceneFrame): void {
    const P = f.palette;
    const tint = P.tint ?? P.accent[0] ?? P.gold;
    const g = ctx.createRadialGradient(
      f.w * 0.3,
      f.h * 0.35,
      0,
      f.w * 0.3,
      f.h * 0.35,
      Math.max(f.w, f.h) * 0.8,
    );
    g.addColorStop(0, rgba(tint, P.light ? 0.16 : 0.22));
    g.addColorStop(1, rgba(tint, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, f.w, f.h);
  }

  private paint(
    ctx: CanvasRenderingContext2D,
    f: SceneFrame,
    m: Moment,
    l: SceneLiner | null,
    held = this.held,
  ): void {
    switch (m) {
      case "sleeve":
        return this.sleeve(ctx, f, l);
      case "poster":
        return l ? this.poster(ctx, f, l) : undefined;
      case "booklet":
        return l ? this.booklet(ctx, f, l, held) : undefined;
      case "artist":
        return l ? this.artist(ctx, f, l) : undefined;
      case "wall":
        return l ? this.wall(ctx, f, l) : undefined;
    }
  }

  /** A small label in capitals, spaced, as the app's microlabels are. */
  private label(
    ctx: CanvasRenderingContext2D,
    f: SceneFrame,
    text: string,
    x: number,
    y: number,
    color: string,
    size: number,
  ): void {
    sceneFont(ctx, f, size, 500, { mono: true });
    ctx.fillStyle = color;
    ctx.letterSpacing = `${Math.round(size * 0.18)}px`;
    ctx.fillText(text.toUpperCase(), x, y);
    ctx.letterSpacing = "0px";
  }

  private sleeve(ctx: CanvasRenderingContext2D, f: SceneFrame, l: SceneLiner | null): void {
    const P = f.palette;
    const { w } = f;
    const h = heightFor(f, 0.9);
    const S = Math.min(h * 0.6, w * 0.4);
    const x0 = w * 0.08;
    const y0 = (h - S) / 2 - h * 0.04;
    // the subject's own cover; the deck's art only when the subject is what plays
    const live = !l || l.playing;
    const art = l?.cover ?? (live ? f.deck.art : null);
    // its disc half out of the sleeve, turning slowly while it plays (still with reduced motion)
    const disc = l?.disc ?? null;
    if (disc) {
      const r = S * 0.47;
      const cx = x0 + S * 0.5 + S * 0.42;
      const cy = y0 + S / 2;
      const turn = live && f.playing && !f.reduced ? ((f.now / 1000) * Math.PI * 2) / 14 : 0;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(turn);
      ctx.drawImage(disc, -r, -r, r * 2, r * 2);
      ctx.restore();
    }
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = S * 0.08;
    ctx.shadowOffsetY = S * 0.03;
    ctx.fillStyle = rgb(mix(P.bg, P.ink, 0.08));
    ctx.fillRect(x0, y0, S, S);
    ctx.restore();
    if (art) ctx.drawImage(art, x0, y0, S, S);
    // the words past the disc, when it is out
    const tx = x0 + S * (disc ? 1.45 : 1) + w * 0.05;
    const tw = w - tx - w * 0.06;
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    let y = y0 + S * 0.22;
    const titlePx = Math.max(18, Math.min(h * 0.1, tw * 0.12));
    const title = l ? l.title : f.title;
    const album = l ? l.album : f.deck.album;
    // a held album's name is its big line already
    if (album && album !== title) {
      this.label(ctx, f, ellipsize(ctx, album, tw), tx, y, rgb(P.dim), labelPx(w, h));
      // the title's own height below the label, and a breath
      y += titlePx * 1.15;
    }
    let px = sceneFont(ctx, f, titlePx, 700);
    ctx.fillStyle = rgb(P.ink);
    for (const line of wrap(ctx, title ?? "", tw).slice(0, 2)) {
      ctx.fillText(line, tx, y);
      y += px * 1.05;
    }
    px = sceneFont(ctx, f, Math.max(12, h * 0.036), 400);
    ctx.fillStyle = rgb(P.dim);
    ctx.fillText(ellipsize(ctx, (l ? l.artist : f.subtitle) ?? "", tw), tx, y + px * 0.2);
    y += px * 2.2;
    if (live && f.lyric?.text) {
      sceneFont(ctx, f, Math.max(12, h * 0.034), 500);
      ctx.fillStyle = rgb(P.gold);
      for (const line of wrap(ctx, f.lyric.text, tw).slice(0, 2)) {
        ctx.fillText(line, tx, y);
        y += h * 0.045;
      }
    }
    // the song's own loudness along the foot, the part heard in gold
    if (live && f.real && f.duration) {
      const n = 160;
      const bx = x0;
      const bw = w - x0 * 2;
      const by = h * 0.9;
      const bh = h * 0.07;
      const done = f.position / f.duration;
      const step = bw / n;
      for (let i = 0; i < n; i++) {
        const v = clamp(f.loudAt(((i + 0.5) / n) * f.duration));
        const bar = Math.max(1, v * bh);
        ctx.fillStyle = i / n < done ? rgb(P.gold) : rgba(P.ink, 0.22);
        ctx.fillRect(bx + i * step, by - bar, Math.max(1, step * 0.6), bar);
      }
    }
  }

  private poster(ctx: CanvasRenderingContext2D, f: SceneFrame, l: SceneLiner): void {
    const P = f.palette;
    const { w } = f;
    const h = heightFor(f, 0.92);
    const lines = l.lines;
    const n = lines.length;
    const top = h * 0.12;
    const bottom = h * 0.82;
    const row = (bottom - top) / Math.max(n, 1);
    const amp = Math.min(row * 2.6, h * 0.16);
    let lo = Infinity;
    let hi = -Infinity;
    for (const line of lines)
      if (line)
        for (const v of line) {
          lo = Math.min(lo, v);
          hi = Math.max(hi, v);
        }
    const x0 = w * 0.1;
    const x1 = w * 0.9;
    lines.forEach((line, i) => {
      const base = top + (i + 1) * row;
      const on = i === l.at;
      if (!line) {
        ctx.strokeStyle = rgba(P.faint, 0.5);
        ctx.setLineDash([4, 6]);
        ctx.beginPath();
        ctx.moveTo(x0, base);
        ctx.lineTo(x1, base);
        ctx.stroke();
        ctx.setLineDash([]);
        return;
      }
      const at = (j: number): [number, number] => [
        x0 + (j / (line.length - 1)) * (x1 - x0),
        base - Math.max(0, (line[j] - lo) / Math.max(hi - lo, 1e-6)) * amp,
      ];
      ctx.beginPath();
      ctx.moveTo(x0, base);
      for (let j = 0; j < line.length; j++) ctx.lineTo(...at(j));
      ctx.lineTo(x1, base);
      ctx.closePath();
      ctx.fillStyle = rgb(P.bg);
      ctx.fill();
      ctx.beginPath();
      for (let j = 0; j < line.length; j++) {
        const [px, py] = at(j);
        if (j) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      }
      ctx.strokeStyle = on ? rgb(P.gold) : rgba(P.ink, 0.55);
      ctx.lineWidth = on ? 2.2 : 1.1;
      ctx.stroke();
      if (on && f.duration) {
        const j = Math.round(clamp(f.position / f.duration) * (line.length - 1));
        const [dx, dy] = at(j);
        ctx.fillStyle = rgb(P.gold);
        ctx.beginPath();
        ctx.arc(dx, dy, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    });
    const size = labelPx(w, h);
    if (l.album) this.label(ctx, f, l.album, x0, h * 0.92, rgb(P.dim), size);
    if (l.playing && l.at >= 0 && l.title) {
      sceneFont(ctx, f, size, 500, { mono: true });
      const text = `${l.at + 1}${MONO_SEP}${l.title}`.toUpperCase();
      ctx.textAlign = "right";
      this.label(ctx, f, text, x1, h * 0.92, rgb(P.gold), size);
      ctx.textAlign = "left";
    }
  }

  private booklet(ctx: CanvasRenderingContext2D, f: SceneFrame, l: SceneLiner, held: number): void {
    const P = f.palette;
    const { w } = f;
    const h = heightFor(f, 0.94);
    const pairs = Math.max(1, Math.ceil(l.scans.length / 2));
    const pair = Math.floor(held / TURN) % pairs;
    const pages = l.scans.slice(pair * 2, pair * 2 + 2);
    const gap = w * 0.012;
    const maxH = h * 0.76;
    const maxW = (w * 0.84 - gap) / 2;
    const sizes = pages.map((p) => {
      const s = Math.min(maxH / p.height, maxW / p.width);
      return [p.width * s, p.height * s] as const;
    });
    const total = sizes.reduce((a, [pw]) => a + pw, 0) + gap * (pages.length - 1);
    let x = (w - total) / 2;
    pages.forEach((p, i) => {
      const [pw, ph] = sizes[i];
      const y = (h - ph) / 2 - h * 0.03;
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.4)";
      ctx.shadowBlur = 18;
      ctx.drawImage(p, x, y, pw, ph);
      ctx.restore();
      x += pw + gap;
    });
    const names = l.scanNames.slice(pair * 2, pair * 2 + 2).join(MONO_SEP);
    this.label(
      ctx,
      f,
      `${names}${MONO_SEP}${Math.min(pair * 2 + 2, l.scans.length)} of ${l.scans.length}`,
      w * 0.08,
      h * 0.94,
      rgb(P.dim),
      labelPx(w, h),
    );
  }

  private artist(ctx: CanvasRenderingContext2D, f: SceneFrame, l: SceneLiner): void {
    if (l.photo) return this.photo(ctx, f, l, l.photo);
    const P = f.palette;
    const { w, h } = f;
    const ink = rgb(P.ink);
    let y = h * 0.5;
    if (l.mark) {
      const canvas = this.inkedMark(l.mark, ink);
      const maxW = w * 0.62;
      const maxH = h * 0.34;
      // never past three times its kept size: a mark kept small blurs drawn large
      const s = Math.min(maxW / l.mark.width, maxH / l.mark.height, 3);
      const mw = l.mark.width * s;
      const mh = l.mark.height * s;
      ctx.drawImage(canvas, (w - mw) / 2, h * 0.42 - mh / 2, mw, mh);
      y = h * 0.42 + mh / 2 + h * 0.1;
    } else if (l.artist) {
      const px = sceneFont(ctx, f, Math.min(h * 0.14, w * 0.09), 700);
      ctx.fillStyle = ink;
      ctx.textAlign = "center";
      ctx.fillText(ellipsize(ctx, l.artist, w * 0.84), w / 2, h * 0.46);
      y = h * 0.46 + px * 0.9;
    }
    if (l.about) {
      ctx.textAlign = "center";
      this.label(
        ctx,
        f,
        l.about,
        w / 2,
        y,
        rgb(P.dim),
        Math.max(11, Math.min(h * 0.026, w * 0.019)),
      );
    }
    ctx.textAlign = "left";
  }

  /** Their photo filling the moment, a shade at its foot under their mark (or name) and a line of
   *  who they are in white, so the words hold their contrast over any photo, and the photo's
   *  credit small at the corner, as its license asks. */
  private photo(
    ctx: CanvasRenderingContext2D,
    f: SceneFrame,
    l: SceneLiner,
    photo: { picture: ScenePicture; credit: { by: string; license: string | null } },
  ): void {
    const { w, h } = f;
    const p = photo.picture;
    const s = Math.max(w / p.width, h / p.height);
    const pw = p.width * s;
    const ph = p.height * s;
    // a portrait keeps its faces: the top third weighted, not the middle
    ctx.drawImage(p, (w - pw) / 2, Math.min(0, (h - ph) * 0.3), pw, ph);
    const shade = ctx.createLinearGradient(0, h * 0.45, 0, h);
    shade.addColorStop(0, "rgba(0,0,0,0)");
    shade.addColorStop(1, "rgba(0,0,0,0.78)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);
    const white = "rgb(255,255,255)";
    // the words stand clear of the display's foot; the photo fills the whole stage
    const wh = heightFor(f, 0.86);
    let y = wh * 0.82;
    if (l.mark) {
      const canvas = this.inkedMark(l.mark, white);
      const s2 = Math.min((w * 0.4) / l.mark.width, (wh * 0.16) / l.mark.height, 3);
      const mh = l.mark.height * s2;
      ctx.drawImage(canvas, w * 0.07, wh * 0.8 - mh, l.mark.width * s2, mh);
      y = wh * 0.86;
    } else if (l.artist) {
      sceneFont(ctx, f, Math.min(wh * 0.09, w * 0.06), 700);
      ctx.fillStyle = white;
      ctx.fillText(ellipsize(ctx, l.artist, w * 0.8), w * 0.07, wh * 0.8);
      y = wh * 0.86;
    }
    if (l.about) this.label(ctx, f, l.about, w * 0.07, y, "rgba(255,255,255,0.82)", labelPx(w, h));
    sceneFont(ctx, f, Math.max(9, h * 0.016), 400);
    ctx.fillStyle = "rgba(255,255,255,0.7)";
    ctx.textAlign = "right";
    // the license whole; only the author's name gives way to the room
    const license = photo.credit.license ? `, ${photo.credit.license}` : "";
    const room = Math.max(w * 0.4, ctx.measureText(license).width + w * 0.08);
    const by = ellipsize(ctx, photo.credit.by, room - ctx.measureText(license).width);
    // above the strip, whose waveform ran over it, and ending short of the clock: the glass bends
    // this corner inward, and a line that reached under the clock was lifted behind it
    const cx = Math.min(w * 0.97, w - (f.foot.clock && f.foot.clock + FOOT_GAP));
    const cy = f.foot.strip > 0 ? Math.min(h * 0.97, h - f.foot.strip - FOOT_GAP) : h * 0.97;
    ctx.fillText(`${by}${license}`, cx, cy);
    ctx.textAlign = "left";
  }

  /** The mark in the ink: its transparency the shape, as the artist's page draws it. */
  private inkedMark(src: ScenePicture, ink: string): HTMLCanvasElement {
    const kept = this.inked;
    if (kept && kept.src === src && kept.ink === ink) return kept.canvas;
    const canvas = document.createElement("canvas");
    canvas.width = src.width;
    canvas.height = src.height;
    const c = canvas.getContext("2d");
    if (c) {
      c.drawImage(src, 0, 0);
      c.globalCompositeOperation = "source-in";
      c.fillStyle = ink;
      c.fillRect(0, 0, canvas.width, canvas.height);
    }
    this.inked = { src, ink, canvas };
    return canvas;
  }

  /** A cover without its color: its own lightness under no saturation, its shape kept. */
  private grey(src: ScenePicture): HTMLCanvasElement {
    const kept = this.greyed.get(src);
    if (kept) return kept;
    const canvas = document.createElement("canvas");
    canvas.width = src.width;
    canvas.height = src.height;
    const c = canvas.getContext("2d");
    if (c) {
      c.drawImage(src, 0, 0);
      c.globalCompositeOperation = "saturation";
      c.fillStyle = "#808080";
      c.fillRect(0, 0, canvas.width, canvas.height);
      c.globalCompositeOperation = "destination-in";
      c.drawImage(src, 0, 0);
    }
    this.greyed.set(src, canvas);
    return canvas;
  }

  private wall(ctx: CanvasRenderingContext2D, f: SceneFrame, l: SceneLiner): void {
    const P = f.palette;
    const { w } = f;
    const h = heightFor(f, 0.94);
    const n = l.wall.length;
    const areaW = w * 0.84;
    const areaH = h * 0.72;
    const cols = Math.max(1, Math.ceil(Math.sqrt((n * areaW) / areaH)));
    const rows = Math.ceil(n / cols);
    const cell = Math.min(areaW / cols, areaH / rows);
    const gap = cell * 0.08;
    const x0 = (w - cols * cell) / 2;
    const y0 = (h - rows * cell) / 2 - h * 0.03;
    l.wall.forEach((a, i) => {
      const x = x0 + (i % cols) * cell + gap / 2;
      const y = y0 + Math.floor(i / cols) * cell + gap / 2;
      const s = cell - gap;
      if (a.cover && a.owned) ctx.drawImage(a.cover, x, y, s, s);
      else if (a.cover) {
        // a missing one as the shelf shows it: grey, at the shelf's dim
        const was = ctx.globalAlpha;
        ctx.globalAlpha = was * WALL_MISSING_ALPHA;
        ctx.drawImage(this.grey(a.cover), x, y, s, s);
        ctx.globalAlpha = was;
      } else {
        ctx.fillStyle = rgba(P.ink, a.owned ? 0.14 : 0.06);
        ctx.fillRect(x, y, s, s);
        sceneFont(ctx, f, Math.max(9, s * 0.1), a.owned ? 600 : 400);
        ctx.fillStyle = a.owned ? rgb(P.ink) : rgba(P.dim, 0.8);
        let ty = y + s * 0.2;
        for (const line of wrap(ctx, a.title, s * 0.84).slice(0, 3)) {
          ctx.fillText(line, x + s * 0.08, ty);
          ty += s * 0.13;
        }
        if (a.year != null) {
          sceneFont(ctx, f, Math.max(8, s * 0.08), 400, { mono: true });
          ctx.fillStyle = rgba(P.faint, 0.9);
          ctx.fillText(String(a.year), x + s * 0.08, y + s * 0.9);
        }
      }
      if (a.playing) {
        ctx.strokeStyle = rgb(P.gold);
        ctx.lineWidth = Math.max(2, s * 0.025);
        ctx.strokeRect(x - 3, y - 3, s + 6, s + 6);
      }
    });
    const owned = l.wall.filter((a) => a.owned).length;
    const size = labelPx(w, h);
    if (l.artist) this.label(ctx, f, `Around ${l.artist}`, w * 0.08, h * 0.94, rgb(P.dim), size);
    ctx.textAlign = "right";
    this.label(ctx, f, `${owned} of ${n} are yours`, w * 0.92, h * 0.94, rgb(P.gold), size);
    ctx.textAlign = "left";
  }
}
