/**
 * A WAVEFORM DRAWN TO ITS OWN PEAK (0.17.0): a track's drawing is scaled so its own loudest moment
 * reaches full height, where it had been drawn against digital full scale and a quiet, dynamic
 * recording (a vinyl transfer, an older CD, classical) drew as a hairline. One home for the rule,
 * read by every waveform face (media/waveformDraw) and the Library's Tracks door (doorPicks
 * waveBars).
 *
 * One factor for a whole track, taken from the largest value in its whole capture, so every face of
 * one track agrees, and applied to the peak outline and the average fill alike, so the distance
 * between them, what the picture says about dynamics, is unchanged. Drawing only: the stored
 * analysis, its numbers and an export stay absolute.
 *
 * A track that already reaches full scale draws as it did (the factor is never under 1); silence
 * stays a flat line; and the gain stops at OWN_PEAK_MAX_GAIN, so a near-silent capture (a hidden
 * track's hiss, a run-out groove) stays small rather than becoming a wall. The DR measure's own
 * floor (dr14's 2^-24, about -144 dBFS) sits far below any music, so the limit is set by the
 * quietest masters instead: a track peaking at -18 dBFS or louder reaches full height.
 */

/** The most a drawing is raised: 8 times, 18 dB. */
export const OWN_PEAK_MAX_GAIN = 8;

/** The factor that brings a capture's loudest value to `full` (1 for linear amplitude, 1000 for a
 *  quantized envelope), between 1 and OWN_PEAK_MAX_GAIN; 1 for silence. */
export function ownPeakGain(peaks: ArrayLike<number>, full = 1): number {
  let max = 0;
  for (let i = 0; i < peaks.length; i++) if (peaks[i] > max) max = peaks[i];
  if (!(max > 0)) return 1;
  return Math.min(OWN_PEAK_MAX_GAIN, Math.max(1, full / max));
}
