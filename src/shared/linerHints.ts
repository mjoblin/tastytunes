/**
 * THE LINER NOTES HINTS (0.18.0): a quiet line at the foot of Liner Notes where something it could
 * show is missing: the Liner notes switch off ("notes-off", every tab), no fanart.tv key ("fanart",
 * the Gallery) or no Discogs token ("discogs", an album matched to its exact release). Each can be
 * put away for good with its ×, and comes back when what it asks for is switched on and off again:
 * Liner notes turned off once more, a key or token removed.
 */
export const LINER_HINTS = ["notes-off", "fanart", "discogs"] as const;
export type LinerHintId = (typeof LINER_HINTS)[number];

export const isLinerHint = (v: unknown): v is LinerHintId =>
  typeof v === "string" && (LINER_HINTS as readonly string[]).includes(v);

/** The hints put away, with one brought back. */
export const reopenHint = (
  hidden: readonly LinerHintId[] | undefined,
  id: LinerHintId,
): LinerHintId[] => (hidden ?? []).filter((h) => h !== id);

/** The hints put away, with one more. */
export const hideHint = (
  hidden: readonly LinerHintId[] | undefined,
  id: LinerHintId,
): LinerHintId[] => [...new Set([...(hidden ?? []), id])];
