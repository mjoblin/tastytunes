/**
 * The beat grid (trackBeats) on synthetic kick tracks at known tempos.
 *
 * The tracker reads the onset envelope at 100 frames a second, so each beat sits
 * on a 10 ms frame and the period it searches by is a whole number of them; the
 * tempo itself is read from the beats' spacing (shared/model evenBpm), so 90 bpm
 * (66.7 frames) reads 90. Then the octave check on onset patterns, the drop
 * detector (findDrops) on feature strips, and the key's notes at a high rate.
 */
import { describe, expect, it } from "vitest";
import {
  dropClears,
  featureSinks,
  findDrops,
  findUpticks,
  INTRO_SECONDS,
  trackBeats,
  type Beats,
  type DropTrace,
} from "./features";
import { feed } from "./stream/tape";
import type { Strip } from "./featureStrip";
import { analyzeOnsets, ONSET_HOP_MS, type Onsets } from "./onsets";
import { drumTrack } from "./__fixtures__/synthAudio";

const FS = 44_100;
const FRAME = ONSET_HOP_MS / 1000;

/** The beat grid of a synthetic track, which these tracks always have. */
function beatsOf(samples: Float32Array, fs = FS): Beats {
  const { onsets, flux } = analyzeOnsets([samples], fs);
  const beats = trackBeats(flux, onsets);
  if (!beats) throw new Error("expected a beat grid");
  return beats;
}

/** How far each beat is from the nearest point of a grid starting at `t0` every `period`. */
const offGrid = (times: Float32Array, t0: number, period: number): number[] =>
  Array.from(times, (t) => {
    const k = Math.round((t - t0) / period);
    return Math.abs(t - (t0 + k * period));
  });

describe("trackBeats: the tempo", () => {
  it("reads a steady 120 bpm kick exactly, with full confidence", () => {
    const beats = beatsOf(drumTrack(120, 30, FS).samples);
    expect(beats.bpm).toBeCloseTo(120, 3);
    expect(beats.confidence).toBeGreaterThan(0.9);
  });

  it("reads a tempo between the finder's steps from its beats", () => {
    // 90 is 66.7 hundredths a beat, 116 is 51.7 and 123 is 48.8: the finder's own steps read 116
    // as 115.4 or 117.6
    for (const bpm of [90, 100, 116, 123])
      expect(Math.abs(beatsOf(drumTrack(bpm, 30, FS).samples).bpm - bpm)).toBeLessThan(0.15);
  });

  it("reads the same at 48 and 96 kHz", () => {
    for (const fs of [48_000, 96_000])
      expect(beatsOf(drumTrack(120, 30, fs).samples, fs).bpm).toBeCloseTo(120, 3);
  });

  it("gives no grid for a track under eight seconds, or with no onsets", () => {
    const short = analyzeOnsets([drumTrack(120, 6, FS).samples], FS);
    expect(trackBeats(short.flux, short.onsets)).toBeNull();
    const silent = analyzeOnsets([new Float32Array(10 * FS)], FS);
    expect(trackBeats(silent.flux, silent.onsets)).toBeNull();
  });
});

describe("trackBeats: the beat times", () => {
  it("puts every beat on the kicks' grid, within one frame, across the whole track", () => {
    const track = drumTrack(120, 30, FS);
    const beats = beatsOf(track.samples);
    expect(Math.max(...offGrid(beats.times, track.kicks[0], 0.5))).toBeLessThanOrEqual(FRAME);
    // one beat per kick at least (the grid may run on past the last kick)
    expect(beats.times.length).toBeGreaterThanOrEqual(track.kicks.length);
    expect(beats.times[0]).toBeCloseTo(track.kicks[0], 2);
  });

  it("spaces the beats one period apart", () => {
    const beats = beatsOf(drumTrack(100, 30, FS).samples);
    const gaps = Array.from(beats.times.subarray(1), (t, i) => t - beats.times[i]);
    for (const gap of gaps) expect(Math.abs(gap - 0.6)).toBeLessThanOrEqual(FRAME);
  });
});

describe("trackBeats: THE OCTAVE CHECK", () => {
  // Above 130 bpm the autocorrelation cannot tell a beat from its
  // subdivision; what tells them apart is whether anything sits between the
  // grid's beats. 150 bpm is used because its period is a whole number of
  // frames (40), so the check, and not the lag grid, decides.
  it("reads a bare fast pulse, with nothing between the beats, at half", () => {
    const track = drumTrack(150, 30, FS);
    const beats = beatsOf(track.samples);
    expect(beats.bpm).toBeCloseTo(75, 3);
    // every other kick, and still on them
    expect(Math.max(...offGrid(beats.times, track.kicks[0], 0.4))).toBeLessThanOrEqual(FRAME);
    const gaps = Array.from(beats.times.subarray(1), (t, i) => t - beats.times[i]);
    for (const gap of gaps) expect(Math.abs(gap - 0.8)).toBeLessThanOrEqual(FRAME);
  });

  it("keeps a fast pulse whose gaps are filled (hats on the off-beats)", () => {
    expect(beatsOf(drumTrack(150, 30, FS, { hats: true }).samples).bpm).toBeCloseTo(150, 3);
  });

  it("never touches a tempo at or under 130 bpm", () => {
    expect(beatsOf(drumTrack(125, 30, FS).samples).bpm).toBeCloseTo(125, 3);
  });
});

describe("trackBeats: the downbeat", () => {
  it("is the beat phase (mod 4) the loud kicks fall on", () => {
    for (const accent of [0, 2]) {
      const beats = beatsOf(drumTrack(120, 30, FS, { accent }).samples);
      expect(beats.downbeat, `accent on ${accent}`).toBe(accent);
    }
  });

  it("is −1 when every kick is alike and the kicks do not say", () => {
    expect(beatsOf(drumTrack(120, 30, FS).samples).downbeat).toBe(-1);
  });
});

describe("trackBeats: the octave check on onset patterns", () => {
  // two minutes of onsets, every 0.37 s: what sits between the grid's beats
  // decides whether a fast winner is read at half
  type Event = [at: number, strength: number, type: number];
  const synth = (events: Event[]): Onsets => {
    const ev = events.sort((a, b) => a[0] - b[0]);
    return {
      at: Float32Array.from(ev, (e) => e[0]),
      strength: Float32Array.from(ev, (e) => e[1]),
      type: Uint8Array.from(ev, (e) => e[2]),
    };
  };
  const beatsFrom = (events: Event[]): Beats => {
    const beats = trackBeats(new Float32Array(12200), synth(events));
    if (!beats) throw new Error("expected a beat grid");
    return beats;
  };

  it("reads a strummed ballad at the level it is tapped, its grid on the accents", () => {
    // the accents every 0.74 s, nothing between
    const ballad: Event[] = [];
    for (let t = 1, i = 0; t < 120; t += 0.37, i++) ballad.push([t, i % 2 === 0 ? 0.9 : 0.55, 0]);
    const beats = beatsFrom(ballad);
    expect(Math.abs(beats.bpm - 81.1)).toBeLessThan(2);
    expect(beats.times.length).toBeGreaterThan(140);
    expect(beats.times.length).toBeLessThan(180);
  });

  it("keeps the tempo of fast rock with hats between its beats", () => {
    // a kick or a snare every 0.37 s, a hat at every midpoint
    const rock: Event[] = [];
    for (let t = 1, i = 0; t < 120; t += 0.37, i++) {
      rock.push([t, 0.9, i % 2 === 0 ? 0 : 1]);
      rock.push([t + 0.185, 0.5, 2]);
    }
    const beats = beatsFrom(rock);
    expect(Math.abs(beats.bpm - 162.2)).toBeLessThan(3);
    expect(beats.times.length).toBeGreaterThan(300);
  });
});

/** A strip at 10 frames a second from each frame's level and bass (1 is 60 dB above 0). */
function stripOf(frames: [loud: number, bass: number][]): Strip {
  const n = frames.length;
  const loud = new Uint8Array(n);
  const bands = new Uint8Array(n * 6);
  frames.forEach(([l, b], i) => {
    loud[i] = Math.round(l * 255);
    bands[i * 6] = Math.round(b * 255);
    for (let k = 1; k < 6; k++) bands[i * 6 + k] = Math.round(l * 200);
  });
  return { fps: 10, loud, bands };
}

const noOnsets: Onsets = {
  at: new Float32Array(0),
  strength: new Float32Array(0),
  type: new Uint8Array(0),
};

describe("findDrops and dropClears: a riser before the slam", () => {
  // a strip in Forests' shape at 10 frames a second: forty seconds of beat,
  // nine tenths of a second of it reduced (chill, never breath), a second of
  // near silence (the gasp), half a second of riser with the level up and the
  // bass out, then the slam; and the same lull with the gasp filled in
  const strip = (gasp: boolean): Strip => {
    const frames: [loud: number, bass: number][] = [];
    const push = (loud: number, bass: number) => frames.push([loud, bass]);
    for (let i = 0; i < 400; i++) push(0.8, i % 5 === 0 ? 0.92 : 0.45);
    for (let i = 0; i < 9; i++) push(0.7, 0.5);
    for (let i = 0; i < 10; i++) push(gasp ? 0.3 : 0.7, gasp ? 0.1 : 0.5);
    for (let i = 0; i < 5; i++) push(0.74, 0.5);
    for (let i = 0; i < 100; i++) push(0.86, i % 5 === 0 ? 0.95 : 0.88);
    return stripOf(frames);
  };
  /** The one drop's readings, rounded as they are reported, and the tiers it clears. */
  const read = (gasp: boolean) => {
    const d = findDrops(strip(gasp), noOnsets, null);
    expect(d.at).toHaveLength(1);
    return {
      breath: +d.breath[0].toFixed(1),
      cut: +d.cut[0].toFixed(2),
      normal: dropClears(d, 0, "normal"),
      loose: dropClears(d, 0, "loose"),
    };
  };

  it("reads a near silence past the riser, and the drop clears Normal by its breath", () => {
    const d = read(true);
    expect(d.breath).toBeGreaterThanOrEqual(1);
    expect(d.normal).toBe(true);
  });

  it("reads no breath and no cut in the same lull with the gasp filled in, clearing Loose alone", () => {
    const d = read(false);
    expect(d.breath).toBe(0);
    expect(d.cut).toBe(0);
    expect(d.normal).toBe(false);
    expect(d.loose).toBe(true);
  });
});

describe("findDrops and dropClears: a sweep into the lull", () => {
  // forty seconds of beat; five half-second windows of a sweep, the bass's peak falling from
  // 12.6 to 18.6 dB under the return's (each too loud to be chill); a second and a half with the
  // kick gone (24 dB under); the level 5 dB under the return's throughout; then the slam. And
  // the same with the five windows flat at 15 dB under: a verse, not a sweep
  const RETURN_BASS = 0.95;
  const LEVEL = 0.86 - 5 / 60;
  const strip = (falling: boolean): Strip => {
    const frames: [loud: number, bass: number][] = [];
    const push = (loud: number, bass: number) => frames.push([loud, bass]);
    for (let i = 0; i < 400; i++) push(0.8, i % 5 === 0 ? 0.92 : 0.45);
    for (const under of [12.6, 14.1, 15.6, 17.1, 18.6])
      for (let i = 0; i < 5; i++) push(LEVEL, RETURN_BASS - (falling ? under : 15) / 60);
    for (let i = 0; i < 15; i++) push(LEVEL, RETURN_BASS - 24 / 60);
    for (let i = 0; i < 100; i++) push(0.86, i % 5 === 0 ? RETURN_BASS : 0.88);
    return stripOf(frames);
  };

  it("reads the sweep as lull, and the drop at the slam clears Strict", () => {
    const d = findDrops(strip(true), noOnsets, null);
    expect(d.at).toHaveLength(1);
    expect(d.at[0]).toBeCloseTo(44, 1);
    expect(d.chill[0]).toBeGreaterThanOrEqual(4);
    expect(dropClears(d, 0, "strict")).toBe(true);
  });

  it("keeps no drop when the stretch before the beat goes is flat", () => {
    expect(findDrops(strip(false), noOnsets, null).at).toHaveLength(0);
  });

  it("says why in its trace: the falling sweep read and kept, the flat one walked but not taken", () => {
    const steps = (falling: boolean): DropTrace[] => {
      const out: DropTrace[] = [];
      findDrops(strip(falling), noOnsets, null, (t) => {
        if (t.r === 440) out.push(t);
      });
      return out;
    };
    const fell = steps(true);
    expect(fell.map((t) => t.step)).toEqual(["candidate", "kept"]);
    expect(fell[0]).toMatchObject({ chillWindows: 3, sweep: 5, plain: false });
    const flat = steps(false);
    expect(flat.map((t) => t.step)).toEqual(["no tier"]);
    expect(flat[0]).toMatchObject({ chillWindows: 3, sweepWalked: 5, sweep: 0 });
  });
});

describe("findDrops: the band coming in after an intro", () => {
  // a loud opening of so many seconds, four and a half seconds with the beat gone and the level
  // well down, then the band, with a gap a second in and its next hit after it
  const strip = (opening: number): Strip => {
    const frames: [loud: number, bass: number][] = [];
    const push = (loud: number, bass: number) => frames.push([loud, bass]);
    for (let i = 0; i < opening * 10; i++) push(0.8, i % 5 === 0 ? 0.92 : 0.45);
    for (let i = 0; i < 45; i++) push(0.55, 0.3);
    for (let i = 0; i < 100; i++)
      if (i === 10 || i === 11) push(0.5, 0.3);
      else push(0.86, i % 5 === 0 || i === 12 ? 0.95 : 0.88);
    return stripOf(frames);
  };
  /** What became of the first return that cleared a tier, and of the ones after it. */
  const fates = (opening: number) => {
    const out: DropTrace[] = [];
    findDrops(strip(opening), noOnsets, null, (t) => {
      if (["kept", "intro", "displaced"].includes(t.step)) out.push(t);
    });
    const [first, ...after] = out.sort((a, b) => a.r - b.r).map((t) => t.step);
    expect(after.length).toBeGreaterThan(0);
    return { first, after: [...new Set(after)] };
  };

  it("is no drop when the song had been going twelve seconds, nor is its next hit", () => {
    expect(findDrops(strip(12), noOnsets, null).at).toHaveLength(0);
    expect(fates(12)).toEqual({ first: "intro", after: ["displaced"] });
  });

  it("is an uptick then, where the band comes in, and none once the song is under way", () => {
    const u = findUpticks(strip(12), noOnsets, null);
    expect(u.at).toHaveLength(1);
    expect(u.at[0]).toBeCloseTo(12 + 4.5, 1);
    expect(u.strength[0]).toBeGreaterThan(0.3);
    expect(findUpticks(strip(INTRO_SECONDS + 1), noOnsets, null).at).toHaveLength(0);
  });

  it("is a drop when the same lull comes once the song is under way", () => {
    const d = findDrops(strip(INTRO_SECONDS + 1), noOnsets, null);
    expect(d.at).toHaveLength(1);
    expect(d.at[0]).toBeCloseTo(INTRO_SECONDS + 1 + 4.5, 1);
    expect(dropClears(d, 0, "strict")).toBe(true);
    expect(fates(INTRO_SECONDS + 1)).toEqual({ first: "kept", after: ["displaced"] });
  });
});

describe("findDrops: what the return lands with", () => {
  // forty seconds of a band, three seconds of it all but stopped (or only quieter, with the beat
  // gone), then the return: the deep bass held between the kicks as a drop's is, or falling away
  // there as a band's does; at the song's level, or into a quiet passage
  const strip = (o: { held: boolean; stopped?: boolean; level?: number }): Strip => {
    const frames: [loud: number, bass: number][] = [];
    const push = (loud: number, bass: number) => frames.push([loud, bass]);
    const { held, stopped = true, level = 0.86 } = o;
    for (let i = 0; i < 400; i++) push(0.86, i % 5 === 0 ? 0.92 : 0.45);
    for (let i = 0; i < 30; i++) push(level - (stopped ? 0.4 : 0.1), stopped ? 0.1 : 0.5);
    for (let i = 0; i < 100; i++) push(level, level + (i % 5 === 0 ? 0.09 : held ? 0 : -0.3));
    return stripOf(frames);
  };
  /** The drops and upticks found, in whole seconds, and what the return was judged. */
  const read = (o: Parameters<typeof strip>[0]) => {
    const fates: DropTrace["step"][] = [];
    const drops = findDrops(strip(o), noOnsets, null, (t) => {
      if (t.slam !== undefined) fates.push(t.step);
    });
    const upticks = findUpticks(strip(o), noOnsets, null);
    const whole = (at: Float32Array) => Array.from(at, (t) => Math.round(t));
    return { drops: whole(drops.at), upticks: whole(upticks.at), fates };
  };

  it("is a drop when the deep bass holds at the level of the mix", () => {
    expect(read({ held: true })).toEqual({ drops: [43], upticks: [], fates: ["kept"] });
  });

  it("is an uptick when a band comes back in after it all but stopped", () => {
    expect(read({ held: false })).toEqual({ drops: [], upticks: [43], fates: ["uptick"] });
  });

  it("is neither when the band had only thinned out", () => {
    const thinned = read({ held: false, stopped: false });
    expect(thinned).toEqual({ drops: [], upticks: [], fates: ["no slam"] });
  });

  it("is neither when it lands well under the song's full level, whatever its bass", () => {
    for (const held of [true, false])
      expect(read({ held, level: 0.7 })).toEqual({ drops: [], upticks: [], fates: ["no slam"] });
  });

  it("reads the same in a recording made quieter", () => {
    const quieter = (s: Strip): Strip => ({
      ...s,
      loud: s.loud.map((v) => Math.max(0, v - 38)),
      bands: s.bands.map((v) => Math.max(0, v - 38)),
    });
    expect(findDrops(quieter(strip({ held: true })), noOnsets, null).at).toHaveLength(1);
    expect(findDrops(quieter(strip({ held: false })), noOnsets, null).at).toHaveLength(0);
  });
});

describe("the key at a high sample rate", () => {
  it("tells low notes from their neighbors at 192 kHz as at 48", () => {
    // A minor from A3 (220 Hz): a semitone there is thirteen hertz
    const notes = [220, 261.63, 329.63];
    const keyAt = (fs: number) => {
      const chan = Float32Array.from({ length: fs * 6 }, (_, i) =>
        notes.reduce((s, hz) => s + Math.sin((2 * Math.PI * hz * i) / fs) / notes.length, 0),
      );
      const sinks = featureSinks(fs, 1, chan.length, 10);
      feed([sinks.chroma], [chan]);
      const { data } = sinks.chroma.chroma();
      const row = Array.from(data.subarray(60, 72));
      // the three notes of the chord stand over the nine that aren't in it
      const others = row.filter((_, p) => ![9, 0, 4].includes(p));
      return Math.min(row[9], row[0], row[4]) / Math.max(...others);
    };
    expect(keyAt(48_000)).toBeGreaterThan(4);
    expect(keyAt(192_000)).toBeGreaterThan(4);
  });
});
