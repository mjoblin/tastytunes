/**
 * THE NAMES A CREDIT PACKS, split in one home. A streaming service, a station and a tag each write
 * several artists as one string ("A feat. B", "A & B, C; D"), and a lookup, the in-library test and
 * the agents' tools each need the names apart. Most joins only ever join names; a few words sit
 * inside a name as often as between two ("Florence and the Machine", "Man with a Mission", "Mike +
 * The Mechanics"), so those split only where the caller says they may (`Joins`).
 *
 * A duo's own name ("Simon & Garfunkel") splits too, so a caller tries the whole credit first.
 */

/** Whether a word that may be part of a name joins two here: the text on either side of it, whole. */
export type Joins = (left: string, right: string, word: string) => boolean;

const JOINED = /\s+(?:feat\.?|ft\.?|featuring|vs\.?)\s+|\s*[&,;]\s*/iu;
const MAY_JOIN = /\s+(and|with|x|\+)\s+/giu;

function splitAt(part: string, joins: Joins): string[] {
  for (const m of part.matchAll(MAY_JOIN)) {
    const left = part.slice(0, m.index).trim();
    const right = part.slice(m.index + m[0].length).trim();
    if (left && right && joins(left, right, m[1].toLowerCase()))
      return [left, ...splitAt(right, joins)];
  }
  return [part];
}

/** A credit's names, in its order. */
export const creditNames = (credit: string, joins: Joins = () => false): string[] =>
  credit
    .split(JOINED)
    .map((s) => s.trim())
    .filter(Boolean)
    .flatMap((part) => splitAt(part, joins));

/** Where the library is at hand: two names only when both are artists in it. */
export const bothInLibrary =
  (isArtist: (name: string) => boolean): Joins =>
  (left, right) =>
    isArtist(left) && isArtist(right);

/** The artists a credit names, in its order: "ISOxo, PYRO, ss3bby & Dj Rennessy" → four,
 *  "Sam Fender feat. Olivia Dean" → two. A lookup may split at a word that can be part of a name
 *  ("with", "x", "+"), all but "and" (a station writes a band's "&" so), since what it finds is held
 *  to the credit MusicBrainz has (main's leadCredit creditsLead); whether a joined name is one band
 *  is MusicBrainz's to say too (artistInfo creditArtist asks the whole credit first). */
export const creditParts = (artist: string): string[] =>
  creditNames(artist, (_left, _right, word) => word !== "and");
