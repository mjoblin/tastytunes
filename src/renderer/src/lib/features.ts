import {
  FEATURES_VERSION,
  TEMPO_CONFIDENCE_FLOOR,
  beatGaps,
  evenBpm,
  keyOfChroma,
} from "@shared/model";
import { Fft, type Strip } from "./featureStrip";
import type {
  Beats,
  Chroma,
  Drops,
  Features,
  Sections,
  Stereo,
  Timbre,
  Upticks,
} from "@shared/analysisCodec";
// the packed format and the decoded shapes live in shared/analysisCodec (main reads them too)
export type {
  Beats,
  Chroma,
  Drops,
  Features,
  Key,
  Sections,
  Stereo,
  Timbre,
  Upticks,
} from "@shared/analysisCodec";
export { featuresFromStored, featuresToStored } from "@shared/analysisCodec";
import { feed, type Sink, type Tape } from "./stream/tape";
import { ONSET_HOP_MS, type Onsets } from "./onsets";

/**
 * MUSIC FEATURES (0.8.0, display mode). Everything else the one decode can
 * say about a track, cheaply and honestly, so the scenes can lock to what is
 * heard: the BEAT GRID (tempo and beat times, from the onset flux; a
 * confidence gates it, since rubato defeats it), SECTIONS (novelty in the
 * strip and the chroma; the most repeated loud kind is chorus-like), CHROMA
 * and KEY (twelve pitch classes twice a second; the Krumhansl-Kessler profiles
 * correlated for the key, shared/model's keyOfChroma), CHORD CHANGES (chroma
 * novelty), the STEREO IMAGE (pan and width per strip frame), TIMBRE
 * (brightness and noisiness per strip frame), SILENCES, DROPS (a sudden
 * return after three seconds of chill or one second of near silence), and
 * UPTICKS (the same return where it ends the song's opening).
 * Stored packed beside the analysis under one version: bump FEATURES_VERSION
 * (shared/model, since main reads it too) and every cached track measures again once, on its
 * next play.
 */
export { FEATURES_VERSION };

const CHROMA_FPS = 2;

export function computeFeatures(
  chans: readonly Float32Array[],
  sampleRate: number,
  strip: Strip,
  onsets: Onsets,
  flux: Float32Array,
): Features {
  const sinks = featureSinks(sampleRate, chans.length, chans[0].length, strip.fps);
  feed([sinks.chroma, sinks.stereo, sinks.timbre], chans);
  return featuresFrom(sinks, chans[0].length / sampleRate, strip, onsets, flux);
}

/** The windowed features' sinks: chroma, stereo and timbre, read from the tape as it fills. */
export function featureSinks(
  sampleRate: number,
  channels: number,
  frames: number,
  fps: number,
): { chroma: ChromaSink; stereo: StereoSink; timbre: TimbreSink } {
  return {
    chroma: new ChromaSink(sampleRate, channels, frames),
    stereo: new StereoSink(sampleRate, channels, frames, fps),
    timbre: new TimbreSink(sampleRate, channels, frames, fps),
  };
}

/** The features, once the windowed sinks have read the whole track. */
export function featuresFrom(
  sinks: { chroma: ChromaSink; stereo: StereoSink; timbre: TimbreSink },
  seconds: number,
  strip: Strip,
  onsets: Onsets,
  flux: Float32Array,
): Features {
  const beats = trackBeats(flux, onsets);
  const chroma = sinks.chroma.chroma();
  // the one estimator (shared/model), which a stored key of an older version is read again by
  const key = keyOfChroma(chroma.data);
  const changes = chordChanges(chroma);
  const stereo = sinks.stereo.stereo();
  const timbre = sinks.timbre.timbre();
  const silences = findSilences(strip);
  const { drops, upticks, arrivals } = findArrivals(strip, onsets, beats);
  const sections = findSections(strip, chroma, seconds, arrivals);
  return { beats, sections, chroma, key, changes, stereo, timbre, silences, drops, upticks };
}

// ---------------------------------------------------------------- beats

/** Ellis (2007): a tempo from the autocorrelation of an onset envelope under a log-normal
 *  prior, then beat times by dynamic programming that rewards the envelope and penalizes
 *  leaving the period; the downbeat is the beat phase (mod 4) the kicks favour. The
 *  envelope is built from the TYPED onsets (a kick 1, a snare 0.8, a hat 0.3, each a
 *  short bump), not the raw flux: hats are broadband and out-flux the kicks, and a grid
 *  locked to the hats sits half a beat off everything the listener taps. */
export function trackBeats(flux: Float32Array, onsets: Onsets): Beats | null {
  const fps = 1000 / ONSET_HOP_MS;
  const n = flux.length;
  if (n < fps * 8 || onsets.at.length < 8) return null;
  const env = new Float32Array(n);
  const weight = [1, 0.8, 0.3];
  for (let i = 0; i < onsets.at.length; i++) {
    const c = Math.round(onsets.at[i] * fps);
    const w = onsets.strength[i] * (weight[onsets.type[i]] ?? 0.5);
    for (let k = -2; k <= 2; k++) {
      const t = c + k;
      if (t >= 0 && t < n) env[t] += w * (k === 0 ? 1 : Math.abs(k) === 1 ? 0.6 : 0.2);
    }
  }
  let mean = 0;
  for (let i = 0; i < n; i++) mean += env[i];
  mean /= n;
  let varSum = 0;
  for (let i = 0; i < n; i++) varSum += (env[i] - mean) ** 2;
  const std = Math.sqrt(varSum / n) || 1;
  for (let i = 0; i < n; i++) env[i] /= std;
  // autocorrelation over 30–240 BPM, weighted toward 120
  const minLag = Math.round(fps * 0.25);
  const maxLag = Math.round(fps * 2);
  const acf = new Float32Array(maxLag + 1);
  let best = minLag;
  let bestW = -Infinity;
  const weighted = new Float32Array(maxLag + 1);
  for (let lag = minLag; lag <= maxLag; lag++) {
    let s = 0;
    for (let i = 0; i + lag < n; i++) s += env[i] * env[i + lag];
    acf[lag] = s / (n - lag);
    const bpm = 60 / (lag / fps);
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 120) / 1.0) ** 2);
    weighted[lag] = acf[lag] * prior;
    if (weighted[lag] > bestW) {
      bestW = weighted[lag];
      best = lag;
    }
  }
  if (bestW <= 0) return null;
  const sortedW = Float32Array.from(weighted.subarray(minLag)).sort();
  const median = sortedW[Math.floor(sortedW.length / 2)];
  const confidence = Math.max(0, Math.min(1, 1 - median / bestW));
  const period = best;
  const bpm = 60 / (period / fps);
  // dynamic programming for the beat times
  const tightness = 100;
  const score = new Float32Array(n);
  const back = new Int32Array(n).fill(-1);
  const lo = Math.round(period / 2);
  const hi = Math.round(period * 2);
  for (let t = 0; t < n; t++) {
    let bestScore = 0;
    let bestFrom = -1;
    for (let tau = lo; tau <= hi; tau++) {
      const from = t - tau;
      if (from < 0) break;
      const s = score[from] - tightness * Math.log(tau / period) ** 2;
      if (s > bestScore) {
        bestScore = s;
        bestFrom = from;
      }
    }
    score[t] = env[t] + bestScore;
    back[t] = bestFrom;
  }
  // start from the best score in the last period, walk back
  let end = n - 1;
  for (let t = Math.max(0, n - period); t < n; t++) if (score[t] > score[end]) end = t;
  const beatsRev: number[] = [];
  for (let t = end; t >= 0; t = back[t]) {
    beatsRev.push(t);
    if (back[t] < 0) break;
  }
  const fast = Float32Array.from(beatsRev.reverse(), (t) => t / fps);
  // THE OCTAVE CHECK (2026-09-17: a strummed ballad read 162 where its listener taps 81).
  // The autocorrelation cannot tell a beat from its subdivision, a steady pulse repeats as
  // well at twice its period as at once (the ratio sat near 1.0 across a whole library),
  // and the prior leans fast. What tells them apart is what sits BETWEEN the grid's beats:
  // under a real fast beat the hats and strums fill the gaps (0.65 to 0.95 of the on-beat
  // onset strength across that library's fast tracks), and when the grid is itself the
  // subdivision almost nothing does (0.29 to 0.43 on its ballads). So a fast winner with
  // empty gaps, or with nearly empty gaps and a strong-weak alternation along the grid,
  // is read at half, on the phase that carries the accents.
  let times = fast;
  let tempo = bpm;
  if (bpm > OCTAVE_FAST_BPM && fast.length >= 16) {
    const ev = gridEvidence(fast, onsets, env, fps, period / fps);
    if (
      ev.between < OCTAVE_EMPTY ||
      (ev.between < OCTAVE_NEARLY_EMPTY && ev.alternation >= OCTAVE_ALTERNATION)
    ) {
      times = fast.filter((_, i) => i % 2 === ev.strongPhase);
      tempo = bpm / 2;
    }
  }
  // the downbeat: which phase mod 4 the kicks favour
  const phaseStrength = [0, 0, 0, 0];
  let k = 0;
  for (let b = 0; b < times.length; b++) {
    while (k < onsets.at.length && onsets.at[k] < times[b] - 0.06) k++;
    for (let j = k; j < onsets.at.length && onsets.at[j] <= times[b] + 0.06; j++)
      if (onsets.type[j] === 0) phaseStrength[b % 4] += onsets.strength[j];
  }
  let downbeat = -1;
  let top = 0;
  for (let p = 0; p < 4; p++) if (phaseStrength[p] > phaseStrength[top]) top = p;
  const others = (phaseStrength.reduce((a, b) => a + b, 0) - phaseStrength[top]) / 3;
  if (phaseStrength[top] > 0 && phaseStrength[top] >= 1.25 * others) downbeat = top;
  return { bpm: evenBpm(tempo, beatGaps(times)), confidence, downbeat, times };
}

// the octave check's measures (see trackBeats), calibrated on a 106-track library
const OCTAVE_FAST_BPM = 130;
const OCTAVE_EMPTY = 0.45;
const OCTAVE_NEARLY_EMPTY = 0.55;
const OCTAVE_ALTERNATION = 1.3;

/** What a beat grid's gaps and accents say about its metrical level: `between` is the onset
 *  strength (untyped, a hat counts as a hat) at the midpoints between beats over the strength
 *  on them; `alternation` is the stronger of the even and odd beats' envelope over the weaker,
 *  and `strongPhase` says which. */
function gridEvidence(
  times: Float32Array,
  onsets: Onsets,
  env: Float32Array,
  fps: number,
  periodSecs: number,
): { between: number; alternation: number; strongPhase: 0 | 1 } {
  const tol = Math.min(0.05, periodSecs * 0.2);
  let on = 0;
  let mid = 0;
  let b = 0;
  for (let i = 0; i < onsets.at.length; i++) {
    const a = onsets.at[i];
    while (b + 1 < times.length && times[b + 1] <= a) b++;
    const prev = times[b];
    const next = b + 1 < times.length ? times[b + 1] : Infinity;
    if (Math.min(Math.abs(a - prev), Math.abs(next - a)) <= tol) on += onsets.strength[i];
    else if (next !== Infinity && a > prev && Math.abs(a - (prev + next) / 2) <= tol)
      mid += onsets.strength[i];
  }
  const near = (t: number): number => {
    const c = Math.round(t * fps);
    let sum = 0;
    for (let k = -4; k <= 4; k++) {
      const x = c + k;
      if (x >= 0 && x < env.length) sum += env[x];
    }
    return sum;
  };
  let even = 0;
  let odd = 0;
  for (let i = 0; i < times.length; i++) {
    if (i % 2 === 0) even += near(times[i]);
    else odd += near(times[i]);
  }
  even /= Math.ceil(times.length / 2);
  odd /= Math.max(1, Math.floor(times.length / 2));
  const weaker = Math.min(even, odd);
  return {
    between: on > 0 ? mid / on : 1,
    alternation: weaker > 0 ? Math.max(even, odd) / weaker : 1,
    strongPhase: even >= odd ? 0 : 1,
  };
}

// ---------------------------------------------------------------- chroma and key

/**
 * CHROMA IN PIECES (0.14.0, analysis with no size limit): each frame's window read from the tape
 * (lib/stream/tape) once its samples have arrived, the mix and the arithmetic as before.
 */
export class ChromaSink implements Sink {
  private readonly hop: number;
  private readonly count: number;
  private readonly n: number;
  private readonly fft: Fft;
  private readonly window: Float32Array;
  private readonly re: Float64Array;
  private readonly im: Float64Array;
  private readonly inv: number;
  private readonly binClass: Int8Array;
  private readonly data: Float32Array;
  private f = 0;
  constructor(sampleRate: number, channels: number, frames: number) {
    this.hop = Math.round(sampleRate / CHROMA_FPS);
    this.count = Math.max(1, Math.floor(frames / this.hop));
    // the window long enough at every rate to tell the low notes apart (55 Hz and up): at 176.4 and
    // 192 kHz the shorter one read two or three of the lowest semitones as one
    const n = (this.n = sampleRate > 120_000 ? 32768 : sampleRate > 60_000 ? 16384 : 8192);
    this.fft = new Fft(n);
    this.window = new Float32Array(n);
    for (let i = 0; i < n; i++) this.window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    this.re = new Float64Array(n);
    this.im = new Float64Array(n);
    this.inv = 1 / channels;
    // bin → pitch class, 55 Hz to 4 kHz
    this.binClass = new Int8Array(n / 2).fill(-1);
    for (let k = 1; k < n / 2; k++) {
      const hz = (k * sampleRate) / n;
      if (hz < 55 || hz > 4000) continue;
      this.binClass[k] = ((Math.round(12 * Math.log2(hz / 440)) % 12) + 12 + 9) % 12; // A = 9
    }
    this.data = new Float32Array(this.count * 12);
  }
  private startOf(f: number): number {
    return f * this.hop + Math.round(this.hop / 2) - this.n / 2;
  }
  get needs(): number {
    return this.f < this.count ? Math.max(0, this.startOf(this.f)) : Infinity;
  }
  take(tape: Tape): void {
    const { n, re, im, window, inv, fft, binClass, data } = this;
    for (; this.f < this.count; this.f++) {
      const f = this.f;
      const start = this.startOf(f);
      if (start + n > tape.end && !tape.done) return;
      for (let i = 0; i < n; i++) {
        re[i] = tape.mixAt(start + i) * inv * window[i];
        im[i] = 0;
      }
      fft.transform(re, im);
      const row = f * 12;
      for (let k = 1; k < n / 2; k++) {
        const pc = binClass[k];
        if (pc >= 0) data[row + pc] += re[k] * re[k] + im[k] * im[k];
      }
      let max = 0;
      for (let p = 0; p < 12; p++) {
        data[row + p] = Math.sqrt(data[row + p]);
        if (data[row + p] > max) max = data[row + p];
      }
      if (max > 0) for (let p = 0; p < 12; p++) data[row + p] /= max;
    }
  }
  chroma(): Chroma {
    return { fps: CHROMA_FPS, data: this.data };
  }
}

/** Chord changes: peaks of the cosine distance between the second before a frame and the
 *  second from it (no smoothing across the change itself), at least 1.5 s apart. */
function chordChanges(chroma: Chroma): Float32Array {
  const frames = chroma.data.length / 12;
  const span = chroma.fps; // one second of frames
  const out: number[] = [];
  const meanOf = (a: number, b: number, p: number): number => {
    let s = 0;
    let m = 0;
    for (let k = Math.max(0, a); k < Math.min(frames, b); k++) {
      s += chroma.data[k * 12 + p];
      m++;
    }
    return m ? s / m : 0;
  };
  const dist = new Float32Array(frames);
  for (let f = 1; f < frames; f++) {
    let dot = 0;
    let a = 0;
    let b = 0;
    for (let p = 0; p < 12; p++) {
      const x = meanOf(f - span, f, p);
      const y = meanOf(f, f + span, p);
      dot += x * y;
      a += x * x;
      b += y * y;
    }
    dist[f] = a > 0 && b > 0 ? 1 - dot / Math.sqrt(a * b) : 0;
  }
  let last = -Infinity;
  for (let f = 1; f < frames; f++) {
    if (dist[f] < 0.12 || f - last < chroma.fps * 1.5) continue;
    if (dist[f] >= (dist[f - 1] ?? 0) && dist[f] >= (dist[f + 1] ?? 0)) {
      out.push(f / chroma.fps);
      last = f;
    }
  }
  return Float32Array.from(out);
}

// ---------------------------------------------------------------- stereo and timbre

/** STEREO IN PIECES (0.14.0): each frame's left and right read from the tape once they arrive. */
export class StereoSink implements Sink {
  private readonly two: boolean;
  private readonly hop: number;
  private readonly count: number;
  private readonly frames: number;
  private readonly pan: Float32Array;
  private readonly width: Float32Array;
  private anyWidth = 0;
  private f = 0;
  constructor(sampleRate: number, channels: number, frames: number, fps: number) {
    this.two = channels >= 2;
    this.hop = Math.max(1, Math.round(sampleRate / fps));
    this.count = Math.max(1, Math.floor(frames / this.hop));
    this.frames = frames;
    this.fps = fps;
    this.pan = new Float32Array(this.two ? this.count : 0);
    this.width = new Float32Array(this.two ? this.count : 0);
  }
  private readonly fps: number;
  get needs(): number {
    return this.two && this.f < this.count ? this.f * this.hop : Infinity;
  }
  take(tape: Tape): void {
    if (!this.two) return;
    const { hop, frames } = this;
    const L = tape.chan[0];
    const R = tape.chan[1];
    for (; this.f < this.count; this.f++) {
      const f = this.f;
      const start = f * hop;
      const stop = Math.min(start + hop, frames);
      if (stop > tape.end) return;
      let l = 0;
      let r = 0;
      let m = 0;
      let s = 0;
      for (let i = start; i < stop; i++) {
        const li = L[i - tape.base];
        const ri = R[i - tape.base];
        l += li * li;
        r += ri * ri;
        const mid = (li + ri) / 2;
        const side = (li - ri) / 2;
        m += mid * mid;
        s += side * side;
      }
      const lr = Math.sqrt(l) + Math.sqrt(r);
      this.pan[f] = lr > 1e-9 ? (Math.sqrt(r) - Math.sqrt(l)) / lr : 0;
      const ms = Math.sqrt(m) + Math.sqrt(s);
      this.width[f] = ms > 1e-9 ? Math.min(1, (2 * Math.sqrt(s)) / ms) : 0;
      this.anyWidth = Math.max(this.anyWidth, this.width[f]);
    }
  }
  stereo(): Stereo | null {
    // identical channels are mono in a stereo coat
    if (!this.two || this.anyWidth < 0.02) return null;
    return { fps: this.fps, pan: this.pan, width: this.width };
  }
}

/** TIMBRE IN PIECES (0.14.0): each frame's window read from the tape once its samples arrive. */
export class TimbreSink implements Sink {
  private readonly hop: number;
  private readonly count: number;
  private readonly n: number;
  private readonly fft: Fft;
  private readonly window: Float32Array;
  private readonly re: Float64Array;
  private readonly im: Float64Array;
  private readonly inv: number;
  private readonly kLo: number;
  private readonly kHi: number;
  private readonly sampleRate: number;
  private readonly fps: number;
  private readonly brightness: Float32Array;
  private readonly noisiness: Float32Array;
  private f = 0;
  constructor(sampleRate: number, channels: number, frames: number, fps: number) {
    this.sampleRate = sampleRate;
    this.fps = fps;
    this.hop = Math.max(1, Math.round(sampleRate / fps));
    this.count = Math.max(1, Math.floor(frames / this.hop));
    const n = (this.n = sampleRate > 60_000 ? 4096 : 2048);
    this.fft = new Fft(n);
    this.window = new Float32Array(n);
    for (let i = 0; i < n; i++) this.window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    this.re = new Float64Array(n);
    this.im = new Float64Array(n);
    this.inv = 1 / channels;
    this.kLo = Math.max(1, Math.round((100 / sampleRate) * n));
    this.kHi = Math.min(n / 2 - 1, Math.round((8000 / sampleRate) * n));
    this.brightness = new Float32Array(this.count);
    this.noisiness = new Float32Array(this.count);
  }
  private startOf(f: number): number {
    return f * this.hop + Math.round(this.hop / 2) - this.n / 2;
  }
  get needs(): number {
    return this.f < this.count ? Math.max(0, this.startOf(this.f)) : Infinity;
  }
  take(tape: Tape): void {
    const { n, re, im, window, inv, fft, kLo, kHi, sampleRate } = this;
    for (; this.f < this.count; this.f++) {
      const f = this.f;
      const start = this.startOf(f);
      if (start + n > tape.end && !tape.done) return;
      for (let i = 0; i < n; i++) {
        re[i] = tape.mixAt(start + i) * inv * window[i];
        im[i] = 0;
      }
      fft.transform(re, im);
      let sum = 0;
      let weighted = 0;
      let logSum = 0;
      let m = 0;
      for (let k = kLo; k <= kHi; k++) {
        const p = re[k] * re[k] + im[k] * im[k] + 1e-12;
        sum += p;
        weighted += p * ((k * sampleRate) / n);
        logSum += Math.log(p);
        m++;
      }
      const centroid = sum > 0 ? weighted / sum : 100;
      this.brightness[f] = Math.max(0, Math.min(1, Math.log2(centroid / 100) / Math.log2(100)));
      const flatness = Math.exp(logSum / m) / (sum / m);
      this.noisiness[f] = Math.max(0, Math.min(1, 1 + Math.log10(Math.max(1e-4, flatness)) / 2));
    }
  }
  timbre(): Timbre {
    return { fps: this.fps, brightness: this.brightness, noisiness: this.noisiness };
  }
}

// ---------------------------------------------------------------- silences, sections, drops

/** Runs under −50 dBFS for half a second or more. */
function findSilences(strip: Strip): Float32Array {
  const floor = Math.round(((-50 + 60) / 60) * 255);
  const minFrames = Math.round(strip.fps * 0.5);
  const out: number[] = [];
  let start = -1;
  for (let i = 0; i <= strip.loud.length; i++) {
    const quiet = i < strip.loud.length && strip.loud[i] < floor;
    if (quiet && start < 0) start = i;
    if (!quiet && start >= 0) {
      if (i - start >= minFrames) out.push(start / strip.fps, i / strip.fps);
      start = -1;
    }
  }
  return Float32Array.from(out);
}

/** Foote's novelty over a self-similarity matrix of one-second features (six bands, the
 *  loudness and the chroma), peaks at least eight seconds apart; sections are grouped by
 *  similarity and the most repeated loud group is chorus-like. */
function findSections(
  strip: Strip,
  chroma: Chroma,
  seconds: number,
  arrivals: Float32Array,
): Sections | null {
  const secs = Math.floor(seconds);
  if (secs < 30) return null;
  const { feats, energy, novelty, K, DIMS } = sectionNovelty(strip, chroma, seconds);
  return assembleSections(secs, feats, energy, novelty, K, DIMS, arrivals);
}

/** One-second features (six bands, the loudness, twelve chroma), standardized and unit
 *  length, and Foote's novelty over their self-similarity; exported so a proof can see it. */
export function sectionNovelty(
  strip: Strip,
  chroma: Chroma,
  seconds: number,
): { feats: Float32Array; energy: Float32Array; novelty: Float32Array; K: number; DIMS: number } {
  const secs = Math.floor(seconds);
  const DIMS = 19;
  const feats = new Float32Array(secs * DIMS);
  const energy = new Float32Array(secs);
  for (let s = 0; s < secs; s++) {
    const a = s * strip.fps;
    const b = Math.min(strip.loud.length, a + strip.fps);
    for (let i = a; i < b; i++) {
      for (let band = 0; band < 6; band++)
        feats[s * DIMS + band] += strip.bands[i * 6 + band] / 255;
      feats[s * DIMS + 6] += strip.loud[i] / 255;
    }
    const m = Math.max(1, b - a);
    for (let d = 0; d < 7; d++) feats[s * DIMS + d] /= m;
    energy[s] = feats[s * DIMS + 6];
    const ca = s * chroma.fps;
    const cb = Math.min(chroma.data.length / 12, ca + chroma.fps);
    for (let f = ca; f < cb; f++)
      for (let p = 0; p < 12; p++) feats[s * DIMS + 7 + p] += chroma.data[f * 12 + p];
    const cm = Math.max(1, cb - ca);
    for (let p = 0; p < 12; p++) feats[s * DIMS + 7 + p] /= cm * 2;
  }
  // standardize each dimension, then unit vectors
  for (let d = 0; d < DIMS; d++) {
    let mean = 0;
    for (let s = 0; s < secs; s++) mean += feats[s * DIMS + d];
    mean /= secs;
    let v = 0;
    for (let s = 0; s < secs; s++) v += (feats[s * DIMS + d] - mean) ** 2;
    const std = Math.sqrt(v / secs) || 1;
    for (let s = 0; s < secs; s++) feats[s * DIMS + d] = (feats[s * DIMS + d] - mean) / std;
  }
  for (let s = 0; s < secs; s++) {
    let len = 0;
    for (let d = 0; d < DIMS; d++) len += feats[s * DIMS + d] ** 2;
    len = Math.sqrt(len) || 1;
    for (let d = 0; d < DIMS; d++) feats[s * DIMS + d] /= len;
  }
  const sim = (i: number, j: number): number => {
    let dot = 0;
    for (let d = 0; d < DIMS; d++) dot += feats[i * DIMS + d] * feats[j * DIMS + d];
    return dot;
  };
  // novelty with a Gaussian-tapered checkerboard kernel, half-width 10 s
  const K = Math.min(10, Math.floor(secs / 4));
  const novelty = new Float32Array(secs);
  for (let t = K; t < secs - K; t++) {
    let nov = 0;
    for (let i = -K; i < K; i++)
      for (let j = -K; j < K; j++) {
        const sign = i < 0 === j < 0 ? 1 : -1;
        const w = Math.exp(-((i + 0.5) ** 2 + (j + 0.5) ** 2) / (2 * (K / 2) ** 2));
        nov += sign * w * sim(t + i, t + j);
      }
    novelty[t] = Math.max(0, nov);
  }
  return { feats, energy, novelty, K, DIMS };
}

function assembleSections(
  secs: number,
  feats: Float32Array,
  energy: Float32Array,
  novelty: Float32Array,
  K: number,
  DIMS: number,
  arrivals: Float32Array,
): Sections {
  let max = 0;
  for (let t = 0; t < secs; t++) if (novelty[t] > max) max = novelty[t];
  // peaks (local maxima over ±4 s, at least 0.3 of the tallest), taken tallest first and
  // never within ten seconds of one already taken: phrase-level ripples inside a section
  // no longer shadow the real boundary next to them
  const peaks: { t: number; v: number }[] = [];
  if (max > 0)
    for (let t = K; t < secs - K; t++) {
      if (novelty[t] < 0.3 * max) continue;
      let isMax = true;
      for (let k = Math.max(0, t - 4); k <= Math.min(secs - 1, t + 4); k++)
        if (novelty[k] > novelty[t]) {
          isMax = false;
          break;
        }
      if (isMax) peaks.push({ t, v: novelty[t] });
    }
  peaks.sort((a, b) => b.v - a.v);
  const bounds: number[] = [];
  for (const pk of peaks) if (bounds.every((b) => Math.abs(b - pk.t) >= 10)) bounds.push(pk.t);
  bounds.sort((a, b) => a - b);
  // a drop is a boundary whatever the novelty said, and so is the band coming in after an intro
  for (const at of arrivals) {
    const t = Math.round(at);
    if (t < 4 || t > secs - 4) continue;
    const near = bounds.findIndex((b) => Math.abs(b - t) < 8);
    if (near >= 0) bounds[near] = t;
    else bounds.push(t);
  }
  bounds.sort((a, b) => a - b);
  // sections, their mean feature and energy, grouped by similarity
  const starts = [0, ...bounds];
  const ends = [...bounds, secs];
  const count = starts.length;
  const meanFeat = new Float32Array(count * DIMS);
  const secEnergy = new Float32Array(count);
  for (let s = 0; s < count; s++) {
    for (let t = starts[s]; t < ends[s]; t++) {
      for (let d = 0; d < DIMS; d++) meanFeat[s * DIMS + d] += feats[t * DIMS + d];
      secEnergy[s] += energy[t];
    }
    const len = Math.max(1, ends[s] - starts[s]);
    for (let d = 0; d < DIMS; d++) meanFeat[s * DIMS + d] /= len;
    secEnergy[s] /= len;
  }
  const group = new Int32Array(count).fill(-1);
  let groups = 0;
  for (let s = 0; s < count; s++) {
    if (group[s] >= 0) continue;
    group[s] = groups;
    for (let o = s + 1; o < count; o++) {
      if (group[o] >= 0) continue;
      // grouped by what they are made of (bands and chroma), not how loud they are
      let dot = 0;
      let a = 0;
      let b = 0;
      for (let d = 0; d < DIMS; d++) {
        if (d === 6) continue;
        dot += meanFeat[s * DIMS + d] * meanFeat[o * DIMS + d];
        a += meanFeat[s * DIMS + d] ** 2;
        b += meanFeat[o * DIMS + d] ** 2;
      }
      if (a > 0 && b > 0 && dot / Math.sqrt(a * b) > 0.6) group[o] = groups;
    }
    groups++;
  }
  // chorus-like: the group with the most members (at least two) and the highest energy
  let chorus = -1;
  let chorusScore = 0;
  for (let g = 0; g < groups; g++) {
    let members = 0;
    let e = 0;
    for (let s = 0; s < count; s++)
      if (group[s] === g) {
        members++;
        e += secEnergy[s];
      }
    if (members < 2) continue;
    const score = members * (e / members);
    if (score > chorusScore) {
      chorusScore = score;
      chorus = g;
    }
  }
  // two neighbours of the same group split by a modest boundary are one section
  const keepBound: boolean[] = bounds.map(
    (b, i) =>
      group[i] !== group[i + 1] ||
      novelty[b] >= 0.7 * max ||
      arrivals.some((d) => Math.abs(d - b) < 2),
  );
  const outBounds: number[] = [];
  const outKinds: number[] = [];
  const outEnergy: number[] = [];
  let runStart = 0;
  let eMax = 0;
  for (let s = 0; s < count; s++) eMax = Math.max(eMax, secEnergy[s]);
  for (let s = 0; s < count; s++) {
    const last = s === count - 1 || keepBound[s];
    if (!last) continue;
    let e = 0;
    for (let k = runStart; k <= s; k++) e += secEnergy[k] * (ends[k] - starts[k]);
    outKinds.push(group[s] === chorus ? 1 : 0);
    outEnergy.push(eMax > 0 ? e / Math.max(1, ends[s] - starts[runStart]) / eMax : 0);
    if (s < count - 1) outBounds.push(bounds[s]);
    runStart = s + 1;
  }
  return {
    bounds: Float32Array.from(outBounds),
    kinds: Uint8Array.from(outKinds),
    energy: Float32Array.from(outEnergy),
  };
}

/** HOW LONG A SONG HAS TO HAVE BEEN GOING BEFORE IT CAN FALL AWAY (0.19.0): a lull that began
 *  sooner than this is the opening's own, and what comes in after it (the band, the guitars) is
 *  the song starting, not a drop. Asking for eight seconds of music before the lull let intros
 *  through: a loud opening flourish, a few quiet bars, then the first verse read as music, a
 *  breakdown and a slam. Their shape doesn't tell them apart (a full band, eight seconds of near
 *  silence and the band again is how an opening goes as well as a breakdown); when they come
 *  does. Across a library, returns whose lull began 8 to 12 seconds in came three times as thick
 *  as later in a song, and thinned to the usual rate by 24. */
export const INTRO_SECONDS = 30;

/** WHAT A DROP LANDS WITH: DEEP BASS (0.20.0). A lull and a sudden return is what a band stopping
 *  for a bar and coming back in does as well, and neither the lull's length nor how much louder the
 *  return is tells the two apart. What follows does. Over the eight seconds after a drop the lowest
 *  band holds at the level of the whole mix or above it; after a band's return it sits well under,
 *  a bass guitar and a kick drum leaving gaps there. So the median of the lowest band has to come
 *  within a decibel of the mean level, both of the same seconds, which asks nothing of how loud
 *  the recording was made. */
const SLAM_SECONDS = 8;
const SLAM_BASS_UNDER = 1 / 60;
/** And it lands at the song's full level, or within seven decibels of it (its 95th percentile): a
 *  return into a quiet passage or a last note is neither a drop nor an uptick. */
const FULL_LEVEL_UNDER = 7 / 60;
/** A return without the bass is an UPTICK when the music had all but stopped for this long. */
const UPTICK_BREATH = 1;

/** A DROP, as a listener means it: THREE OR MORE SECONDS OF
 *  NOTABLE REDUCTION (chill: the beat gone or the level well down) OR ONE OR MORE SECONDS OF
 *  DEFINITE REDUCTION (a breath: near silence) OR A BRIEF TOTAL CUT after a second and a
 *  half of reduced beat, each followed by a SUDDEN return, with the music present before
 *  the lull (a quiet intro then the beat is not a drop), the song well under way by then
 *  (INTRO_SECONDS) and deep bass in what follows (SLAM_BASS_UNDER). Everything is read at FRAME
 *  resolution (a tenth of a second) around the return, in half-second windows behind it:
 *  a return that lands mid-block was lost when the block's mean was judged instead
 *  (Reconnect, 3:21.1, the cut and the slam in one block). A window is chill when its
 *  loudest bass frame sits ~21 dB under the return's (the beat gone, not softer) (the strip sees a kick only in the
 *  frames that hold it, so a window's maximum is the honest "is the beat here") or its
 *  level does (a verse a few dB under its chorus is not chill); a breath when its level is
 *  ~12 dB under, or its bass ~30 dB under with a 2 dB dip in level (the beat gone outright
 *  while the pads play on). The bytes are dB-linear: differences, never ratios. Every drop
 *  clearing the loosest tier is kept with its chill, breath and cut, and the display picks
 *  the tier (settings.displayDrops): how much lull a drop needs is taste and genre. */
export function findDrops(
  strip: Strip,
  onsets: Onsets,
  beats: Beats | null,
  /** Each return frame's reading as findDrops judges it (dev/drop-why.mjs asks why a moment is
   *  or is not a drop); nothing is read for it unless given. */
  trace?: (t: DropTrace) => void,
): Drops {
  return findArrivals(strip, onsets, beats, trace).drops;
}

/** The UPTICKS of a strip: see Upticks (shared/analysisCodec). */
export function findUpticks(strip: Strip, onsets: Onsets, beats: Beats | null): Upticks {
  return findArrivals(strip, onsets, beats).upticks;
}

/** The value a share `q` of the way up `values` in order; 0 when there are none. */
const quantile = (values: Float32Array, q: number): number =>
  values.length
    ? values.slice().sort()[Math.min(values.length - 1, Math.floor(q * values.length))]
    : 0;

/** The drops, the UPTICKS (the returns that ended the song's opening, and the band back in after
 *  it all but stopped, which are no drops), and every ARRIVAL, the instants of both: where a section starts (findSections). */
function findArrivals(
  strip: Strip,
  onsets: Onsets,
  beats: Beats | null,
  trace?: (t: DropTrace) => void,
): { drops: Drops; upticks: Upticks; arrivals: Float32Array } {
  const fps = strip.fps;
  const n = strip.loud.length;
  const loud = new Float32Array(n);
  const bass = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    loud[i] = strip.loud[i] / 255;
    bass[i] = strip.bands[i * 6] / 255;
  }
  const W = Math.max(1, Math.round(fps / 2)); // a half-second window, in frames
  const meanLoud = (a: number, z: number): number => {
    let s = 0;
    let m = 0;
    for (let f = Math.max(0, a); f < Math.min(n, z); f++) {
      s += loud[f];
      m++;
    }
    return m ? s / m : 0;
  };
  const maxBass = (a: number, z: number): number => {
    let mx = 0;
    for (let f = Math.max(0, a); f < Math.min(n, z); f++) mx = Math.max(mx, bass[f]);
    return mx;
  };
  /** The mean of the window maxima of the bass over [a, z): "how present is the beat". */
  const beatLevel = (a: number, z: number): number => {
    let s = 0;
    let m = 0;
    for (let w = a; w + W <= z; w += W) {
      s += maxBass(w, w + W);
      m++;
    }
    return m ? s / m : maxBass(a, z);
  };
  const cands: {
    r: number;
    score: number;
    buildFrom: number;
    chill: number;
    breath: number;
    cut: number;
    /** It clears a tier without a sweep (below): never displaced by one that needs it. */
    plain: boolean;
    /** Where its lull began, in seconds: inside the opening (INTRO_SECONDS), it is no drop. */
    lullFrom: number;
  }[] = [];
  for (let r = fps * 2; r + fps * 4.5 <= n; r++) {
    const afterLoud = meanLoud(r, r + fps * 1.5);
    const afterBass = beatLevel(r, r + fps * 3);
    if (afterLoud < 0.3) {
      // the return has to have energy
      trace?.({ r, step: "quiet", afterLoud, afterBass });
      continue;
    }
    // r is the first frame of the return: the level on, the bass back in this frame, the half
    // second after it on on average (a sparse beat dips between kicks, so frame by frame would
    // miss it) with the beat present through it, and the frame before it off
    const onLevel = (f: number): boolean => loud[f] >= afterLoud - 0.05;
    const on = (f: number): boolean => onLevel(f) && bass[f] >= afterBass - 0.3;
    if (!on(r) || on(r - 1) || meanLoud(r, r + W) < afterLoud - 0.05) {
      trace?.({ r, step: "not a return", afterLoud, afterBass });
      continue;
    }
    if (maxBass(r, r + W) < afterBass - 0.15) {
      trace?.({ r, step: "beat not back", afterLoud, afterBass });
      continue;
    }
    // sudden: already at the level of what follows, not a fade-in
    if (afterLoud < meanLoud(r + fps * 1.5, r + fps * 4.5) - 0.06) {
      trace?.({ r, step: "fade-in", afterLoud, afterBass });
      continue;
    }
    // walk back through the lull in half-second windows, two ways: reduced, and near silent.
    // A PICKUP right before the slam is stepped over: up to a second and a half of beat that
    // arrives after the lull and before the return (By My Side, 2:39: a second of bass silence,
    // the bass hits at 2:38.1, a fill gap, the drop lands at 2:39.2). The return itself still
    // needs the frame before it off, so a groove that simply carries on never gets this
    let pickup = 0;
    let chillMax = 0;
    while (r - (pickup + chillMax + 1) * W >= 0 && chillMax < 120) {
      const a = r - (pickup + chillMax + 1) * W;
      // chill by the beat means the beat GONE (~21 dB under the return's), not merely softer:
      // a verse whose kick sits 9 dB under the drop's is a verse (Away, 1:02 to 1:18 read as
      // thirty seconds of chill and lit the drop at 1:18, ten seconds before the real one)
      const chillWindow =
        maxBass(a, a + W) < afterBass - 0.35 || meanLoud(a, a + W) < afterLoud - 0.15;
      if (!chillWindow) {
        if (chillMax === 0 && pickup < 3) {
          pickup++;
          continue;
        }
        break;
      }
      chillMax++;
    }
    if (chillMax === 0) {
      trace?.({ r, step: "no lull", afterLoud, afterBass, pickup, chillWindows: 0 });
      continue;
    }
    // A SWEEP INTO THE LULL (0.18.0): when the beat has been gone at least a second right before
    // the return, the lull runs on back through up to eight more seconds of windows whose bass
    // sits 12 dB or more under the return's, so long as the bass falls toward the return (the
    // sweep's two farthest windows 3 dB or more above its two nearest). A filter sweep or a fade
    // into a breakdown lives between the chill rule's 21 dB and the 12 dB of "the music before"
    // in the lull loop below, so it belonged to neither: five seconds of a sweep's falling bass,
    // a second and a half with the kick gone, then the slam, kept no drop at all. A stretch 12 dB
    // under that is flat, not falling, is a verse and stays one (without the fall, the rule added
    // 166 drops across a library); a walk that reached its cap is not extended (two "drops"
    // appeared after more than a minute of quiet)
    let sweep = 0;
    /** The windows the sweep walked, before its fall was asked. */
    let sweepWalked = 0;
    if (chillMax >= 2 && chillMax < 120) {
      /** The sweep's windows' bass maxima, nearest the return first. */
      const swept: number[] = [];
      while (r - (pickup + chillMax + sweep + 1) * W >= 0 && sweep < 16) {
        const a = r - (pickup + chillMax + sweep + 1) * W;
        const b = maxBass(a, a + W);
        if (!(b < afterBass - 0.2 || meanLoud(a, a + W) < afterLoud - 0.15)) break;
        swept.push(b);
        sweep++;
      }
      const mean = (x: number[]): number => x.reduce((t, v) => t + v, 0) / Math.max(1, x.length);
      sweepWalked = sweep;
      if (sweep < 2 || mean(swept.slice(-2)) - mean(swept.slice(0, 2)) < 0.05) sweep = 0;
    }
    /** Where the lull ends: the return, or the pickup's first frame. */
    const end = r - pickup * W;
    /** Half-second windows of breath (near silence) back from `from`. */
    const breathFrom = (from: number): number => {
      let b = 0;
      while (from - (b + 1) * W >= 0 && b < 120) {
        const a = from - (b + 1) * W;
        const lv = meanLoud(a, a + W);
        if (!(
          lv < afterLoud - 0.2 ||
          (maxBass(a, a + W) < afterBass - 0.5 && lv < afterLoud - 0.03)
        ))
          break;
        b++;
      }
      return b;
    };
    /** Frames of near-total silence back from `from`, stepping over up to three frames whose
     *  level is already up (the slam's first frame can carry the level a tenth before the
     *  bass reads). */
    const cutFrom = (from: number): number => {
      let f0 = from;
      let stepped = 0;
      while (f0 > 0 && stepped < 3 && onLevel(f0)) {
        f0--;
        stepped++;
      }
      let c = 0;
      while (f0 - c >= 0 && loud[f0 - c] < afterLoud - 0.35 && c < fps * 3) c++;
      return c;
    };
    // A RISER between the gasp and the slam is read past: up to eight tenths right before the
    // return where the level is already up (a sweep, a snare roll, a vocal) but the bass is
    // still out, WITH A GASP FRAME RIGHT BEHIND IT (the level 12 dB under the return's). The
    // breath and the cut are then read from the gasp's last frame as well as from the return,
    // and the better reading stands, so no drop reads less than it did. Forests, 1:21: six
    // tenths of near silence, half a second with the level up and the bass gone, the slam at
    // 1:21.7; read from the slam alone the breath was nil and the drop cleared Loose only.
    // The riser's
    // bass may sit 15 dB under the drop's rather than the chill rule's 21: a sweep has some
    // low content. Without the gasp behind it a level-up stretch is the tail of an ordinary
    // lull and is left alone (a first cut read past any such stretch and re-binned every
    // candidate's windows, and eight marginal drops vanished across the corpus)
    let riser = 0;
    while (
      riser < 8 &&
      end - riser - 1 >= 0 &&
      bass[end - riser - 1] < afterBass - 0.25 &&
      loud[end - riser - 1] >= afterLoud - 0.2
    )
      riser++;
    if (riser > 0 && !(end - riser - 1 >= 0 && loud[end - riser - 1] < afterLoud - 0.2)) riser = 0;
    const gaspEnd = end - riser;
    const breathMax = Math.max(breathFrom(end), riser > 0 ? breathFrom(gaspEnd) : 0);
    // the lull is the longest reduced stretch whose music BEFORE it was louder than it or
    // carried the beat: a passage reduced against a loud drop with nothing before it is an
    // intro, and the shortest such stretch (the last breath) would hide the real breakdown
    const lullOf = (span: number): number => {
      for (let k = Math.min(span, Math.floor(end / W) - 16); k >= 1; k--) {
        const a = end - k * W;
        const lullLoud = meanLoud(a, end);
        const priorLoud = meanLoud(a - 16 * W, a);
        const priorBass = beatLevel(a - 16 * W, a);
        if (priorLoud >= lullLoud + 0.06 || priorBass >= afterBass - 0.2) return k;
      }
      return 0;
    };
    // read with the sweep, and without it, to know whether the return stands on its own
    const plainLull = lullOf(chillMax);
    const lull = sweep > 0 ? Math.max(plainLull, lullOf(chillMax + sweep)) : plainLull;
    const walk = {
      afterLoud,
      afterBass,
      pickup,
      chillWindows: chillMax,
      sweepWalked,
      sweep,
      riser,
      lull,
      plainLull,
    };
    if (!lull) {
      trace?.({ r, step: "no music before", ...walk });
      continue;
    }
    const chill = (lull * W) / fps;
    const breath = (Math.min(breathMax, lull) * W) / fps;
    const cutFrames = Math.max(cutFrom(r - 1), riser > 0 ? cutFrom(gaspEnd - 1) : 0);
    const cut = cutFrames / fps;
    if (!clearsAny(chill, breath, cut)) {
      trace?.({ r, step: "no tier", ...walk, chill, breath, cut });
      continue;
    }
    const plain =
      plainLull > 0 &&
      clearsAny((plainLull * W) / fps, (Math.min(breathMax, plainLull) * W) / fps, cut);
    trace?.({ r, step: "candidate", ...walk, chill, breath, cut, plain });
    // how hard it hits: the level's return, or the bass's (a break where only the beat left
    // is a small step in level and a huge one in bass)
    const scoreOf = (k: number): number => {
      const from = end - k * W;
      const contrast = Math.max(
        afterLoud - meanLoud(from, end),
        0.7 * (afterBass - beatLevel(from, end)),
      );
      return Math.max(0.35, 0.5 * Math.min(1, contrast * 4) + 0.5 * Math.min(1, (k * W) / fps / 8));
    };
    const lullStart = end - lull * W;
    // a sweep's windows are louder than the lull they lead into, so read across them a return
    // can seem to hit less hard: one that stood without the sweep keeps the stronger reading
    const score =
      plain && lull > plainLull ? Math.max(scoreOf(lull), scoreOf(plainLull)) : scoreOf(lull);
    // the build the scenes ramp through is the lull's last sixteen seconds at most: a quiet
    // verse can be the lull, and a lean-in over forty seconds would read as nothing
    cands.push({
      r,
      score,
      buildFrom: Math.max(lullStart / fps, r / fps - 16),
      chill,
      breath,
      cut,
      plain,
      lullFrom: lullStart / fps,
    });
  }
  // within six seconds the EARLIEST return is the drop: later candidates are re-entries inside
  // it (a sparse beat re-detected at its next kick scored higher for its longer "chill", which
  // was the silence plus the gap between two kicks); then the sixteen strongest. The returns
  // that clear without a sweep are chosen first, as they were before it, and one that needs the
  // sweep only where none of theirs stands within six seconds: an earlier, weaker return that
  // the sweep lifted would otherwise move a drop that was there before it (the riser rule's
  // promise, that no drop reads less than it did)
  cands.sort((a, c) => a.r - c.r);
  const earliest = (from: typeof cands, taken: typeof cands): typeof cands => {
    const out: typeof cands = [];
    for (const c of from) {
      if (out.length && c.r - out[out.length - 1].r < fps * 6) continue;
      if (taken.some((k) => Math.abs(c.r - k.r) < fps * 6)) continue;
      out.push(c);
    }
    return out;
  };
  const plainKept = earliest(
    cands.filter((c) => c.plain),
    [],
  );
  let kept = [
    ...plainKept,
    ...earliest(
      cands.filter((c) => !c.plain),
      plainKept,
    ),
  ].sort((a, c) => a.r - c.r);
  if (kept.length > 16)
    kept = kept
      .sort((a, c) => Number(c.plain) - Number(a.plain) || c.score - a.score)
      .slice(0, 16)
      .sort((a, c) => a.r - c.r);
  if (trace)
    for (const c of cands) {
      if (kept.includes(c)) continue;
      const by = kept.find((k) => Math.abs(c.r - k.r) < fps * 6);
      trace(by ? { r: c.r, step: "displaced", by: by.r } : { r: c.r, step: "capped" });
    }
  // THE INSTANT: the return frame, placed on the moment the listener calls the drop. A
  // pickup bar often precedes the drop proper (the bass slams, gaps for a fill for a few tenths,
  // and the drop lands on the next downbeat): when the beat grid
  // is confident and knows its downbeat, the first downbeat within a bar and a half that is
  // SLAMMED (a strong non-hat onset within a tenth and the bass up after it) AND preceded by a
  // bass gap is the drop; else the first beat at or just after the return (a slammed one if
  // any); else the nearest kick or snare onset.
  const instant = (c: (typeof kept)[number]): number => {
    const t = c.r / fps;
    const afterBass = beatLevel(c.r, c.r + fps * 3);
    const slammed = (m: number): boolean => {
      let hit = false;
      for (let i = 0; i < onsets.at.length; i++) {
        if (onsets.at[i] < m - 0.1) continue;
        if (onsets.at[i] > m + 0.1) break;
        if (onsets.type[i] !== 2 && onsets.strength[i] >= 0.6) hit = true;
      }
      if (!hit) return false;
      const f0 = Math.round(m * fps);
      return meanOfBass(f0, f0 + 3) >= afterBass - 0.15;
    };
    const meanOfBass = (a: number, z: number): number => {
      let s = 0;
      let m = 0;
      for (let f = Math.max(0, a); f < Math.min(n, z); f++) {
        s += bass[f];
        m++;
      }
      return m ? s / m : 0;
    };
    const grid =
      beats && beats.confidence >= TEMPO_CONFIDENCE_FLOOR && beats.times.length > 4 ? beats : null;
    if (grid && grid.downbeat >= 0) {
      for (let k = 0; k < grid.times.length; k++) {
        const d = grid.times[k];
        if (d < t - 0.15) continue;
        if (d > t + 1.6) break;
        if ((k - grid.downbeat) % 4 !== 0 || !slammed(d)) continue;
        const gap = Math.min(
          1,
          maxBassMin(Math.round((t + 0.2) * fps), Math.round((d - 0.05) * fps)),
        );
        if (d - t < 0.2 || gap < afterBass - 0.3) return d;
      }
    }
    if (grid) {
      let first: number | null = null;
      for (let k = 0; k < grid.times.length; k++) {
        const bt = grid.times[k];
        if (bt < t - 0.1) continue;
        if (bt > t + 0.6) break;
        if (slammed(bt)) return bt;
        if (first == null) first = bt;
      }
      if (first != null) return first;
    }
    let best: number | null = null;
    for (let i = 0; i < onsets.at.length; i++) {
      if (onsets.type[i] === 2) continue;
      const d = Math.abs(onsets.at[i] - t);
      if (d <= 0.2 && (best == null || d < Math.abs(onsets.at[best] - t))) best = i;
    }
    return best != null ? onsets.at[best] : t;
  };
  /** The lowest bass frame in [a, z), 1 when empty. */
  const maxBassMin = (a: number, z: number): number => {
    let mn = 1;
    for (let f = Math.max(0, a); f < Math.min(n, z); f++) mn = Math.min(mn, bass[f]);
    return mn;
  };
  const arrived = kept.map((c) => ({ ...c, at: instant(c) }));
  // the opening's own returns and the ones without the bass are set aside last, so each still
  // holds its six seconds: the band's next hit, a moment after it comes in, is no more a drop
  // than the first
  const fullLevel = quantile(loud, 0.95);
  const judged = arrived.map((c) => {
    const a = Math.round(c.at * fps);
    const z = Math.min(n, a + SLAM_SECONDS * fps);
    const level = meanLoud(a, z);
    /** How far the deep bass sits over (under, below zero) the level it lands with. */
    const slam = quantile(bass.subarray(a, z), 0.5) - level;
    const under = fullLevel - level;
    const full = under <= FULL_LEVEL_UNDER;
    const fate =
      c.lullFrom < INTRO_SECONDS
        ? ("intro" as const)
        : full && slam >= -SLAM_BASS_UNDER
          ? ("kept" as const)
          : full && c.breath >= UPTICK_BREATH - 0.01
            ? ("uptick" as const)
            : ("no slam" as const);
    return { ...c, slam, under, fate };
  });
  const drops = judged.filter((c) => c.fate === "kept");
  const upticks = judged.filter((c) => c.fate === "intro" || c.fate === "uptick");
  if (trace)
    for (const { r, fate: step, at, lullFrom, slam, under } of judged)
      trace({ r, step, at, lullFrom, slam, under });
  return {
    drops: {
      buildFrom: Float32Array.from(drops, (c) => c.buildFrom),
      at: Float32Array.from(drops, (c) => c.at),
      strength: Float32Array.from(drops, (c) => c.score),
      chill: Float32Array.from(drops, (c) => c.chill),
      breath: Float32Array.from(drops, (c) => c.breath),
      cut: Float32Array.from(drops, (c) => c.cut),
    },
    upticks: {
      at: Float32Array.from(upticks, (c) => c.at),
      strength: Float32Array.from(upticks, (c) => c.score),
    },
    arrivals: Float32Array.from(arrived, (c) => c.at),
  };
}

/** A return frame's reading in findDrops, for dev/drop-why.mjs: the step it stopped at (or, for
 *  a candidate, what became of it), with what it had read by then. Levels are the strip's 0 to 1
 *  (60 dB); window counts are half-seconds; chill, breath and cut are seconds. */
export interface DropTrace {
  /** The return's frame. */
  r: number;
  step:
    | "quiet"
    | "not a return"
    | "beat not back"
    | "fade-in"
    | "no lull"
    | "no music before"
    | "no tier"
    | "candidate"
    | "kept"
    | "intro"
    | "uptick"
    | "no slam"
    | "displaced"
    | "capped";
  afterLoud?: number;
  afterBass?: number;
  pickup?: number;
  chillWindows?: number;
  sweepWalked?: number;
  sweep?: number;
  riser?: number;
  lull?: number;
  plainLull?: number;
  chill?: number;
  breath?: number;
  cut?: number;
  plain?: boolean;
  /** Kept, or set aside (the intro's, an uptick, no slam): the instant, in seconds. */
  at?: number;
  /** Then too: where its lull began, in seconds. */
  lullFrom?: number;
  /** Then too: the deep bass after it over the level (SLAM_BASS_UNDER), and how far that level is
   *  under the song's full one (FULL_LEVEL_UNDER). */
  slam?: number;
  under?: number;
  /** Displaced: the kept return's frame within six seconds. */
  by?: number;
}

/** How much lull a drop needs, by the display's taste: seconds of chill, OR seconds of
 *  breath, OR a brief total CUT right before the slam after at least `cutChill` seconds of
 *  reduced beat (the gasp: two tenths of silence after two seconds without the bass, then the
 *  kick on the one). */
export const DROP_TIERS = {
  loose: { chill: 2, breath: 1, cut: 0.1, cutChill: 1 },
  normal: { chill: 3, breath: 1, cut: 0.15, cutChill: 1.5 },
  strict: { chill: 4, breath: 1.5, cut: 0.2, cutChill: 2 },
} as const;
/** A tier, or off: no drop clears (the scenes draw none). */
export type DropTier = keyof typeof DROP_TIERS | "off";
function clearsAny(chill: number, breath: number, cut: number): boolean {
  const t = DROP_TIERS.loose;
  return (
    chill >= t.chill - 0.01 ||
    breath >= t.breath - 0.01 ||
    (cut >= t.cut - 0.01 && chill >= t.cutChill - 0.01)
  );
}
export function dropClears(d: Drops, i: number, tier: DropTier): boolean {
  if (tier === "off") return false;
  const t = DROP_TIERS[tier] ?? DROP_TIERS.normal;
  const chill = d.chill[i] ?? 0;
  return (
    chill >= t.chill - 0.01 ||
    (d.breath[i] ?? 0) >= t.breath - 0.01 ||
    ((d.cut[i] ?? 0) >= t.cut - 0.01 && chill >= t.cutChill - 0.01)
  );
}
