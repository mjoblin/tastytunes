import { searchFold } from "@shared/keys";

/**
 * WHICH ARTIST A NAME MEANS (0.18.0). MusicBrainz files an artist under their current name and keeps
 * the one they recorded under as an alias, and a search of names alone ranks them by its own lights.
 * A name now means, in turn:
 * - the first hit, in MusicBrainz's own order, known by that name: named so, or with an alias the
 *   same (Johann Sebastian Bach for "Bach", first and known so, over an act named "Bach" fifteenth;
 *   the band Girls, thirteenth, under acts that carry the word but are never known by it);
 * - else the first known by it in a second search, of aliases (Ye for "Kanye West", whom the name
 *   search never returns);
 * - else the best-scored hit that isn't another act named for them, a person's fuller name standing
 *   (Eric Clapton for "Clapton": no alias says the surname, and nobody kept for good was the price).
 * First built to stop the name search taking a tribute band for the artist it was named after.
 */

/** An artist in a MusicBrainz search's answer, the parts read. */
export interface MbArtistHit {
  id: string;
  name: string;
  score?: number;
  /** "Person", "Group", and the rest of MusicBrainz's kinds. */
  type?: string;
  aliases?: Array<{ name?: string }>;
}

/** A name's words as a search reads them, accents off (searchFold), a mark or a symbol between two
 *  words splitting them: "SUPER☆GiRLS" is two words, as "Girls' Generation" is (dropped outright,
 *  the star had made one word of it, and a name of its own rather than an act named for Girls). */
const words = (s: string): string[] =>
  searchFold(s.replace(/[\p{P}\p{S}]/gu, " "))
    .split(/\s+/)
    .filter(Boolean);

/** Whether two names are one, as a search reads them, marks and spaces aside ("AC/DC" is "ACDC";
 *  an empty one is never the same). */
function same(a: string, b: string): boolean {
  const x = words(a).join("");
  return x !== "" && x === words(b).join("");
}

/** Whether a hit carries the asked name as its own (not by an alias). */
export const isNamed = (hit: MbArtistHit, asked: string): boolean => same(hit.name, asked);

/**
 * Whether `candidate` is another act named for `asked`: the asked name's words run whole inside it
 * with words of its own besides ("Kanye West Tribute Band", "Kanye West & Hatsune Miku", "Spice
 * Girls"). Not so for a person whose own words all come before the asked ones, their fuller name
 * ("Eric Clapton" for "Clapton"), nor for a leading "The" alone (The Beatles is who "Beatles" means).
 */
export function namesAnother(candidate: string, asked: string, person = false): boolean {
  const c = words(candidate);
  const a = words(asked);
  if (!a.length || c.length <= a.length) return false;
  for (let i = 0; i + a.length <= c.length; i++) {
    if (a.every((w, j) => c[i + j] === w)) {
      const before = c.slice(0, i);
      const after = c.slice(i + a.length);
      if (after.length === 0 && person) return false;
      return !(after.length === 0 && before.length === 1 && before[0] === "the");
    }
  }
  return false;
}

/** The first hit, in MusicBrainz's order, known by the asked name: so named, or by an alias; null
 *  when none is. */
export const knownAs = (hits: readonly MbArtistHit[], asked: string): MbArtistHit | null =>
  hits.find(
    (h) => same(h.name, asked) || (h.aliases ?? []).some((x) => !!x.name && same(x.name, asked)),
  ) ?? null;

/** The best-scored hit at `min` or over that isn't another act named for the asked name (a
 *  person's fuller name standing). */
export const bestOther = (
  hits: readonly MbArtistHit[],
  asked: string,
  min: number,
): MbArtistHit | null =>
  hits.find((h) => (h.score ?? 0) >= min && !namesAnother(h.name, asked, h.type === "Person")) ??
  null;
