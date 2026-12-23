import {
  albumCopyOf,
  albumsWithOwnTracks,
  audioAnalysisKey,
  type AlbumCopy,
  type AlbumSound,
  type MediaIndexPools,
  type MediaNode,
  type SoundsLike,
} from "@shared/model";
import { nameKey } from "@shared/keys";
import { titleCore } from "./releaseMatch";

/**
 * SOUNDS LIKE, IN YOUR LIBRARY (0.18.0, the Album tab, from the architecture calls): the library's
 * albums closest to one in their measured sound, from the analysis store's per-track summaries
 * alone (nothing opened, nothing asked): an album's sound is the means of its measured tracks'
 * dynamic range, loudness, loudness range, tonal balance and stereo width, an album counted once
 * most of its tracks are measured. Close is near in all five at once, each measure scaled by how
 * much it varies across the library, the tonal balance weighted as the other four together. An
 * album is named once however many copies of it the library holds.
 *
 * MUSIC FIRST, THEN SOUND (0.18.0): the measures alone found albums mastered alike (a 2004 pop-rock
 * record beside a heavy-metal one and a dance-pop one), so where the albums' genres are given
 * (lookups/groupGenres: MusicBrainz's curated genres of each album's release group, else its
 * artist's) an album is named only beside albums sharing a genre with it, those sharing half or
 * more of their genres first, each tier in order of sound. An album whose genres aren't known yet
 * names none.
 */

/** A track's sound as the store's summary holds it; null when not measured with its strip. */
export type TrackSound = (key: string) => {
  dr: number;
  lufs: number | null;
  lra: number | null;
  tone: number[];
  width: number | null;
} | null;

/** The share of an album's tracks that must be measured for it to have a sound. */
const MEASURED_SHARE = 0.6;
/** The albums named. */
const NEAR_MAX = 6;
/** What a figure missing on one side costs: the expected squared difference of two albums'
 *  standardized figures. */
const MISSING_TERM = 2;

const mean = (xs: readonly number[]): number | null =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;

/** An album's sound from its tracks; null with too few measured. */
export function albumSound(tracks: readonly MediaNode[], soundOf: TrackSound): AlbumSound | null {
  const got = tracks.map((t) => soundOf(audioAnalysisKey(t))).filter((s) => s != null);
  if (got.length === 0 || got.length < tracks.length * MEASURED_SHARE) return null;
  const bands = got[0].tone.length;
  const tone = Array.from({ length: bands }, (_, b) => mean(got.map((s) => s.tone[b] ?? 0)) ?? 0);
  return {
    dr: Math.round(mean(got.map((s) => s.dr)) ?? 0),
    lufs: mean(got.flatMap((s) => (s.lufs != null ? [s.lufs] : []))),
    lra: mean(got.flatMap((s) => (s.lra != null ? [s.lra] : []))),
    tone,
    width: mean(got.flatMap((s) => (s.width != null ? [s.width] : []))),
  };
}

/** The library's albums with a sound, each copy once. */
function soundsOf(
  pools: readonly MediaIndexPools[],
  soundOf: TrackSound,
): Array<{ album: MediaNode; key: string; copy: AlbumCopy; sound: AlbumSound }> {
  const out: Array<{ album: MediaNode; key: string; copy: AlbumCopy; sound: AlbumSound }> = [];
  const seen = new Set<string>();
  for (const pool of pools)
    for (const { album, own } of albumsWithOwnTracks(pool)) {
      if (own.length === 0 || !album.serverUdn) continue;
      const copy = album.copy ?? albumCopyOf(album, own);
      if (seen.has(copy.key)) continue;
      seen.add(copy.key);
      const sound = albumSound(own, soundOf);
      if (sound) out.push({ album, key: copy.key, copy, sound });
    }
  return out;
}

/** The share of their genres two albums have in common (shared over all named, 0 to 1). */
export function genreShare(a: readonly string[], b: readonly string[]): number {
  const x = new Set(a.map((g) => nameKey(g)));
  const y = new Set(b.map((g) => nameKey(g)));
  const shared = [...x].filter((g) => y.has(g)).length;
  const all = new Set([...x, ...y]).size;
  return all === 0 ? 0 : shared / all;
}

/** A share at or over which two albums' genres are close: their first tier. */
const CLOSE_SHARE = 0.5;

/** The spread of a measure across the albums (at least a small floor, so one that hardly varies
 *  doesn't swamp the rest). */
function spread(xs: readonly number[], floor: number): number {
  const m = mean(xs) ?? 0;
  const sd = Math.sqrt(mean(xs.map((x) => (x - m) ** 2)) ?? 0);
  return Math.max(sd, floor);
}

/** The albums closest in sound to the copy keyed `key`; null when it has no sound of its own. */
export function soundsLike(
  key: string,
  pools: readonly MediaIndexPools[],
  soundOf: TrackSound,
  /** An album's genres, where they are given: null while not known (none named then), [] for none
   *  curated (named beside none). Without it, the sound alone. */
  genresOf?: (copy: AlbumCopy) => string[] | null,
): SoundsLike | null {
  const all = soundsOf(pools, soundOf);
  const self = all.find((a) => a.key === key);
  if (!self) return null;
  const selfGenres = genresOf ? genresOf(self.copy) : null;
  if (genresOf && !selfGenres?.length) return null;
  // the album itself, in any edition (its other copies, "Rumours (Deluxe Edition)" for
  // "Rumours"), by its artist and its title without what an edition adds; another artist's album
  // of the same title ("Greatest Hits") is another album
  const same = (a: (typeof all)[number]): boolean =>
    nameKey(a.album.artist) === nameKey(self.album.artist) &&
    titleCore(a.album.title) === titleCore(self.album.title);
  // where genres are given, only an album sharing one (its share kept for the tiers)
  const shareOf = new Map<string, number>();
  const others = all.filter((a) => {
    if (a.key === key || same(a)) return false;
    if (!genresOf || !selfGenres) return true;
    const share = genreShare(selfGenres, genresOf(a.copy) ?? []);
    shareOf.set(a.key, share);
    return share > 0;
  });
  if (others.length === 0) return { self: self.sound, near: [] };
  const sDr = spread(
    all.map((a) => a.sound.dr),
    1,
  );
  const sLufs = spread(
    all.flatMap((a) => (a.sound.lufs != null ? [a.sound.lufs] : [])),
    0.5,
  );
  const sLra = spread(
    all.flatMap((a) => (a.sound.lra != null ? [a.sound.lra] : [])),
    0.5,
  );
  const sWidth = spread(
    all.flatMap((a) => (a.sound.width != null ? [a.sound.width] : [])),
    0.02,
  );
  // a figure missing on either side costs what two albums drawn at random differ by on average
  // (2, in units of the spread), so a half-measured album is neither nearer nor farther for it
  const term = (a: number | null, b: number | null, s: number): number =>
    a != null && b != null ? ((a - b) / s) ** 2 : MISSING_TERM;
  const distance = (x: AlbumSound): number => {
    const t = self.sound.tone.reduce((sum, v, i) => sum + (v - (x.tone[i] ?? 0)) ** 2, 0);
    return (
      ((x.dr - self.sound.dr) / sDr) ** 2 +
      term(x.lufs, self.sound.lufs, sLufs) +
      term(x.lra, self.sound.lra, sLra) +
      term(x.width, self.sound.width, sWidth) +
      // the balance as much as the other four together: what "sounds like" is most about
      t * 40
    );
  };
  // an album named once: its copies (two servers, two editions) are one album to the reader, the
  // nearest copy kept, its picture taken from a twin when it has none
  const near: Array<{ a: (typeof all)[number]; artUrl: string | null }> = [];
  const at = new Map<string, number>();
  // the close genres' tier first (where genres are given), each tier in order of sound
  const tier = (a: (typeof all)[number]): number =>
    genresOf && (shareOf.get(a.key) ?? 0) < CLOSE_SHARE ? 1 : 0;
  for (const { a } of others
    .map((a) => ({ a, t: tier(a), d: distance(a.sound) }))
    .sort((p, q) => p.t - q.t || p.d - q.d)) {
    const name = `${nameKey(a.album.artist)}|${nameKey(a.album.title)}`;
    const was = at.get(name);
    if (was != null) {
      near[was].artUrl ??= a.album.artUrl ?? null;
      continue;
    }
    if (near.length === NEAR_MAX) continue;
    at.set(name, near.length);
    near.push({ a, artUrl: a.album.artUrl ?? null });
  }
  return {
    self: self.sound,
    near: near.map(({ a, artUrl }) => ({
      copy: {
        serverUdn: a.album.serverUdn as string,
        id: a.album.id,
        title: a.album.title,
        artist: a.album.artist ?? null,
        artUrl,
      },
      sound: a.sound,
    })),
  };
}
