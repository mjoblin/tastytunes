/**
 * THE WORDS FOR A LIBRARY THAT IS AWAY (0.17.0): a media server the streamer doesn't list right
 * now (asleep, restarting, unplugged, or gone for good), its index kept. One home, so Settings ›
 * Libraries' row and the Library say the same thing: the row names the state in its own words,
 * the Library names the library.
 */

const NOT_ON = "not on the network right now";

/** Settings › Libraries' row, under the library's own name. */
export const AWAY_NOW = `${NOT_ON.charAt(0).toUpperCase()}${NOT_ON.slice(1)}.`;
export const INDEX_KEPT = "Its index is kept and used again when it's back.";

/** "A", "A and B", "A, B and C" (no serial comma in a short list: the writing guide). */
export function andList(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

const subject = (names: readonly string[]): string =>
  `${andList(names)} ${names.length === 1 ? "is" : "are"} ${NOT_ON}`;

/** The Library's empty state when no library is listed and an index is kept: the condition,
 *  named, rather than "none found". */
export function awayEmptyState(names: readonly string[]): { title: string; caption: string } {
  return {
    title: subject(names),
    caption:
      names.length === 1 ? INDEX_KEPT : "Their indexes are kept and used again when they're back.",
  };
}

/** The Library's quiet line while an away library's albums are listed from its kept index. */
export function awayLine(names: readonly string[]): { state: string; detail: string } {
  return {
    state: `${subject(names)}.`,
    detail:
      names.length === 1
        ? "Its albums are listed from its kept index and won't play until it's back."
        : "Their albums are listed from their kept indexes and won't play until they're back.",
  };
}

/** The way out for a library gone for good, up to the link to Settings › Libraries, where its
 *  index is removed (LibraryAway's AwayWayOut draws the link and the full stop). */
export function awayWayOut(names: readonly string[]): string {
  return `If ${names.length === 1 ? "it's" : "one is"} gone for good, remove its index in `;
}

/** A Library play verb's answer for an album or track whose library is away: said at once, before
 *  any request goes to a server that isn't there. */
export function awayNothingQueued(names: readonly string[]): string {
  return `${subject(names)}. Nothing was queued.`;
}
