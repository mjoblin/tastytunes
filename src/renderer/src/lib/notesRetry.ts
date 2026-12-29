/**
 * NOTES ASKED AGAIN WHILE THEY ARE SHOWN (0.18.0). A track's or an album's notes can come in part
 * (main marks them incomplete: a MusicBrainz request went unanswered, busy or away) or not at all
 * (the search itself went unanswered), and main keeps neither. While the view stays on them they
 * are asked again after these waits; then the view says some details are missing, and asks no more
 * until MusicBrainz is heard from (lib/backAgain). A settled none
 * is answered from what main keeps, so asking again then costs MusicBrainz nothing.
 */
export const NOTES_RETRY_MS = [15_000, 45_000] as const;

/** How long to wait before asking again after the `asked`-th answer (0 for the first), or null
 *  when the answer is whole or the asks are spent. */
export function notesRetryIn(info: { incomplete?: boolean } | null, asked: number): number | null {
  if (info != null && !info.incomplete) return null;
  return NOTES_RETRY_MS[asked] ?? null;
}
