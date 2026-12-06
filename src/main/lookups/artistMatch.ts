import { searchFold } from "@shared/keys";

/**
 * WHICH ARTIST A NAME MEANS (0.18.0). MusicBrainz files an artist under their current name and keeps
 * the one they recorded under as an alias, which a search of names alone never reads: asked for an
 * artist by the name on their records, the name search found only other acts carrying it (a tribute
 * band, a pairing) and took the first, so the artist's page showed the tribute band and its one
 * album. A name now means, in turn: an artist MusicBrainz names so; else one it knows by that name
 * (an alias, a second search); else the best-scored hit that isn't another act named for them.
 */

/** An artist in a MusicBrainz search's answer, the parts read. */
export interface MbArtistHit {
  id: string;
  name: string;
  score?: number;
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

/**
 * Whether `candidate` is another act named for `asked`: the asked name's words run whole inside it
 * with words of its own besides ("Kanye West Tribute Band", "Kanye West & Hatsune Miku"), a leading
 * "The" alone not counting (The Beatles is who "Beatles" means).
 */
export function namesAnother(candidate: string, asked: string): boolean {
  const c = words(candidate);
  const a = words(asked);
  if (!a.length || c.length <= a.length) return false;
  for (let i = 0; i + a.length <= c.length; i++) {
    if (a.every((w, j) => c[i + j] === w)) {
      const extra = [...c.slice(0, i), ...c.slice(i + a.length)];
      return !(extra.length === 1 && extra[0] === "the");
    }
  }
  return false;
}

/** The hit MusicBrainz names as asked, the best-scored first; null when none is. */
export const namedSo = (hits: readonly MbArtistHit[], asked: string): MbArtistHit | null =>
  hits.find((h) => same(h.name, asked)) ?? null;

/** The hit known by the asked name: so named, or by an alias; null when none is. */
export const knownAs = (hits: readonly MbArtistHit[], asked: string): MbArtistHit | null =>
  hits.find(
    (h) => same(h.name, asked) || (h.aliases ?? []).some((x) => !!x.name && same(x.name, asked)),
  ) ?? null;

/** The best-scored hit at `min` or over that isn't another act named for the asked name. */
export const bestOther = (
  hits: readonly MbArtistHit[],
  asked: string,
  min: number,
): MbArtistHit | null =>
  hits.find((h) => (h.score ?? 0) >= min && !namesAnother(h.name, asked)) ?? null;
