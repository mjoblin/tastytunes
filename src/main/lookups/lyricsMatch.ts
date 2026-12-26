import { creditNames } from "@shared/credits";
import { nameKey, searchFold } from "@shared/keys";
import { isVersionNote } from "@shared/versionNotes";
import { looseKey } from "./leadCredit";

/**
 * WHETHER A RECORD LRCLIB'S SEARCH FOUND IS THE SONG ASKED FOR (0.20.0). The search matches words, so
 * the list for "Home" can hold the artist's "Coming Home" too, and the nearest in length was taken
 * for the song. A title counts without what a version adds to it ("(Remastered 2009)", " - Live",
 * "feat. ..."), and a credit by any name it shares ("The Beatles", "Beatles"): the words are the
 * same whichever way a file names them.
 *
 * "same" is the song. "perhaps" is one the names can't settle: written in another script, letters
 * masked ("F**k"), a part named on one side alone, a shorter or longer form of the artist's name.
 * Its length has to agree before it stands in. null is another song, whose words are worse than
 * none.
 */
export type SongVerdict = "same" | "perhaps" | null;

/** Brackets and what they hold, wherever they stand: "(I Can't Get No) Satisfaction", "Home [Live]". */
const BRACKETS = /\s*[([【][^)\]】]*[)\]】]\s*/gu;
const FEATURED = /\s+(?:feat\.?|ft\.?|featuring)\s.*$/iu;
const DASH = /\s+[-–—]\s+/u;
/** A part of a piece, or a piece beside the song: "Part 2", "Reprise". */
const PART = /[\s,:–-]*\b(?:part\s+(?:\d+|[ivx]+|one|two|three|four)|reprise|interlude)\b/giu;
const NUMERALS: Record<string, string> = {
  one: "1",
  i: "1",
  two: "2",
  ii: "2",
  three: "3",
  iii: "3",
  four: "4",
  iv: "4",
  v: "5",
};
/** A letter written as a symbol: "P!nk", "Ke$ha", "F**k", "B****". */
const MASKED = /\p{L}[!$@]+\p{L}|\p{L}\*|(?:^|\s)[$@]\p{L}/u;
const LETTER = /\p{L}/u;
const LATIN = /\p{Script=Latin}/u;

/** A name's letters and digits, its accents and a leading "The" off; "&", "+" and "'n'" are "and". */
const key = (s: string): string => {
  const joined = s.normalize("NFKC").replace(/\s+(?:&|\+|['’]?n['’]?)\s+/giu, " and ");
  return looseKey(searchFold(joined.replace(/^\s*the\s+(?=\S)/iu, "")));
};

/** Whether two names that differ can still be one: nothing in one to compare, letters masked, or
 *  one of them in another script. */
const unclear = (a: string, b: string): boolean =>
  !key(a) ||
  !key(b) ||
  MASKED.test(a) ||
  MASKED.test(b) ||
  (LETTER.test(a) && LETTER.test(b) && LATIN.test(a) !== LATIN.test(b));

/** A title as it is compared: whole, the song without what a version or a part adds, the parts it
 *  names, and whether a dash is followed by more than a version's note (a remix's name, or the
 *  rest of the title). */
function readTitle(title: string): { whole: string; song: string; part: string; more: boolean } {
  const plain = title.normalize("NFKC").replace(/\bpt\b\.?/giu, "part");
  const part = (plain.match(PART) ?? [])
    .map((p) => nameKey(p.replace(/[^\p{L}\p{N}]+/gu, " ")))
    .map((p) => p.replace(/^part (.+)$/, (_all, n: string) => `part ${NUMERALS[n] ?? n}`))
    .join(" ");
  const open = plain.replace(BRACKETS, " ").replace(FEATURED, "");
  const [head, ...tail] = open.trim().split(DASH);
  return {
    whole: key(plain),
    song: key(head.replace(PART, "")) || key(open) || key(plain),
    part,
    more: tail.some((t) => !isVersionNote(t)),
  };
}

function titleVerdict(asked: string, found: string): SongVerdict {
  const a = readTitle(asked);
  const f = readTitle(found);
  if (a.whole !== "" && a.whole === f.whole) return "same";
  if (a.song !== "" && a.song === f.song) {
    // two parts of one piece have words of their own; one side that names none can't say
    if (a.part !== "" && f.part !== "" && a.part !== f.part) return null;
    return a.part === f.part && !a.more && !f.more ? "same" : "perhaps";
  }
  return unclear(asked, found) ? "perhaps" : null;
}

/** The credit whole and each name it holds, split at every join. */
const credited = (artist: string): string[] => [
  key(artist),
  ...creditNames(artist, () => true)
    .map(key)
    .filter((n) => n !== "the"),
];
const nameWords = (artist: string): string[] =>
  searchFold(artist)
    .split(/\s+/)
    .filter((w) => w !== "" && w !== "the" && w !== "and");

function artistVerdict(asked: string, found: string): SongVerdict {
  const names = new Set(credited(found).filter(Boolean));
  if (credited(asked).some((n) => names.has(n))) return "same";
  // "Hall & Oates" is "Daryl Hall & John Oates" and "Queen" is not "Queen Latifah": the length says
  const [a, f] = [nameWords(asked), nameWords(found)];
  const [few, many] = a.length < f.length ? [a, f] : [f, a];
  if (few.length > 0 && few.every((w) => many.includes(w))) return "perhaps";
  return unclear(asked, found) ? "perhaps" : null;
}

const surer = (a: SongVerdict, b: SongVerdict): SongVerdict =>
  a === "same" || b === "same" ? "same" : (a ?? b);

/** What a found record is to the song asked for (the note above). */
export function songVerdict(
  asked: { title: string; artist: string },
  found: { title: string | null | undefined; artist: string | null | undefined },
): SongVerdict {
  const artist = artistVerdict(asked.artist, found.artist ?? "");
  const title = found.title ?? "";
  let named = titleVerdict(asked.title, title);
  // an upload can open its title with the artist: "Queen - Bohemian Rhapsody"
  const [head, ...rest] = title.split(DASH);
  if (rest.length > 0 && artistVerdict(asked.artist, head) === "same")
    named = surer(named, titleVerdict(asked.title, rest.join(" - ")));
  if (artist == null || named == null) return null;
  return artist === "same" && named === "same" ? "same" : "perhaps";
}
