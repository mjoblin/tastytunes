// THE KEYS TWO STRINGS ARE COMPARED BY (0.15.0, the hygiene pass: 81 name keys were hand-rolled
// in 42 files, none normalizing Unicode). The lint rule name-key refuses a
// hand-rolled trim().toLowerCase() anywhere else.

/**
 * How two names are found to be the same: an artist's, an album's, a station's, a title, a
 * filter's words. Trimmed, lowercased, then NFC, so a name written with a combining accent (é as
 * e and U+0301, as some taggers and file systems store it) meets its precomposed twin. NFC comes
 * last because lowercasing can itself decompose (İ becomes i and U+0307), and so a key kept before
 * 0.15.0, which was trimmed and lowercased, gives nameKey's answer when passed through it again.
 */
export const nameKey = (s: string | null | undefined): string =>
  (s ?? "").trim().toLowerCase().normalize("NFC");

/** The letters an NFD decomposition leaves whole, as a search reads them. */
const UNMARKED: Record<string, string> = {
  ø: "o",
  æ: "ae",
  œ: "oe",
  ß: "ss",
  ł: "l",
  đ: "d",
  ð: "d",
  þ: "th",
  ı: "i",
};

/**
 * A NAME WITHOUT ITS ACCENTS. Only where a mark is an accent on a letter (Latin, Greek, Cyrillic) or
 * a vowel sign mostly left unwritten (Arabic, Hebrew): in Hindi, Thai or Japanese the marks are the
 * word, and without them different names read as one (0.20.0). Full-width letters and half-width
 * kana, as some Japanese tags have them, become the ordinary ones.
 */
export const withoutAccents = (s: string): string =>
  // most names have nothing to take off, and a library's are gone through at every letter typed
  /^[\x20-\x7e]*$/.test(s)
    ? s
    : s
        .normalize("NFKD")
        .replace(
          /([\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Hebrew}])\p{M}+/gu,
          "$1",
        )
        .normalize("NFC");

/**
 * How a search's words meet a name (0.16.0): nameKey, then the accents off (withoutAccents), the
 * letters that carry none folded (ø, æ, ß), and punctuation and symbols gone. So
 * "motorhead" finds Motörhead, "rufus" RÜFÜS, "acdc" and "ac/dc" AC/DC, "hip hop" Hip-Hop and
 * "dont" Don't. For matching only: a key that is stored, or that says two names are one, stays
 * nameKey's.
 */
export const searchFold = (s: string | null | undefined): string =>
  // a sign first, or ™ would come apart into letters
  withoutAccents(nameKey(s).replace(/\p{S}/gu, ""))
    .replace(/[øæœßłđðþı]/g, (c) => UNMARKED[c])
    .replace(/[\p{P}\p{S}]/gu, "");

/** Whether what is typed is too little to search by: a lone letter or figure matches most of a
 *  library, but one character can be the whole of a name elsewhere ("嵐"). */
export const tooShort = (query: string): boolean => /^[\x20-\x7e]?$/.test(query.trim());

/** A query's words, each folded, and as typed for a word that is all punctuation ("!!!" names a
 *  band, and folds to nothing). */
export interface QueryWord {
  folded: string;
  typed: string;
}
export const queryWords = (query: string): QueryWord[] =>
  nameKey(query)
    .split(/\s+/)
    .filter(Boolean)
    .map((typed) => ({ typed, folded: searchFold(typed) }));

/**
 * THE ONE TEXT MATCH (0.16.0): every word of a query somewhere in the joined fields, each side
 * folded, so "maiden beast" matches across artist and title. The in-app filters (the renderer's
 * matchesFilter), the Library's search and the agents' search (main's searchIndex) all ask it;
 * before, each had its own and neither folded accents.
 */
export function matchesWords(
  words: readonly QueryWord[],
  fields: ReadonlyArray<string | null | undefined>,
  folded: string = foldFields(fields),
): boolean {
  let typed: string | null = null;
  // a sign standing alone is a word of the name only when nothing else is typed ("+/-"): between
  // words ("florence + the machine") it says no more than "and" would
  const worded = words.some((w) => w.folded !== "");
  return words.every((w) =>
    w.folded !== "" || worded
      ? folded.includes(w.folded)
      : (typed ??= nameKey(fields.filter(Boolean).join(" "))).includes(w.typed),
  );
}

/** A record's search text folded (searchFold), as matchesWords reads it: a caller that searches
 *  the same records many times folds each once and passes it in (mediaIndex). */
export const foldFields = (fields: ReadonlyArray<string | null | undefined>): string =>
  searchFold(fields.filter(Boolean).join(" "));

export const matchesQuery = (
  query: string,
  fields: ReadonlyArray<string | null | undefined>,
): boolean => matchesWords(queryWords(query), fields);

/** A Content-Type's media type, lowercased: "image/jpeg" from "Image/JPEG; charset=binary". */
export const mediaType = (header: string | null | undefined): string =>
  (header ?? "").split(";")[0].trim().toLowerCase();

/** A track's names as one key: its artist, its album and its title. */
export const trackNames = (t: {
  title: string | null;
  artist: string | null;
  album: string | null;
}): string => [t.artist, t.album, t.title].map((n) => nameKey(n)).join("|");
