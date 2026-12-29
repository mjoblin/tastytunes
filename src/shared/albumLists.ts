import type { AlbumInfo, AlbumRating, AlbumSeries } from "./model";

/**
 * THE LISTS AND AWARDS AN ALBUM IS ON (0.20.0). MusicBrainz files an album under series of every
 * sort: a magazine's 500 greatest and the Grammys beside one critic's year, a sales certificate, a
 * chart and a tree of genres. The ones said are the awards and publications named here, their lists
 * of albums alone, each worded from the series' own name: which list, whose, and the album's place
 * on it. Pure, shared by the Album tab and the export.
 */
export interface AlbumHonor {
  /** "500 Greatest Albums of All Time", "Best Alternative Music Album". */
  title: string;
  /** Whose it is, and its year or edition: "Rolling Stone, 2023", "Grammy Award, 1998". */
  by: string;
  /** "Won", "Nominated", "Longlisted" or "No. 6"; null on a list with no order. */
  standing: string | null;
}

/** The publications whose lists count, as their series start: "Rolling Stone: ...", "NME's ...". */
const PUBLICATIONS =
  /^(absolute radio|allmusic|apple music|bbc(?: radio \d| 6 music)?|billboard|classic rock|complex|consequence(?: of sound)?|decibel|downbeat|entertainment weekly|fact(?: magazine)?|gramophone|jazzwise|kerrang!?|loudwire|melody maker|metal hammer|mojo|nme|paste|pitchfork|q(?: magazine)?|resident advisor|rolling stone(?: uk| australia)?|rough trade|slant(?: magazine)?|spin|stereogum|the a\.?v\.? club|the guardian|the observer|the quietus|the source|the wire|time|treble|triple j|uncut|vibe)(?:['’]s)?(?=[\s:])[\s:]*(.+)$/i;
/** A list of albums that says they were chosen: never songs, artists or a chart. */
const CHOSEN = /\b(best|greatest|essential)\b/i;
const OF_ALBUMS = /\b(albums|records|lps)\b/i;

/** The awards, by how their series are named: whose it is, and what for where they give several. */
const AWARDS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^grammy awards?: (.+?)(?: nominees| winners)?$/i, "Grammy Award"],
  [/^latin grammy awards?: (.+?)(?: nominees| winners)?$/i, "Latin Grammy Award"],
  [/^brit awards? for (.+?)(?: nominees| winners)?$/i, "Brit Award"],
  [/^juno awards?: (.+?)(?: nominees| winners)?$/i, "Juno Award"],
  [/^academy awards?(?: winners| nominees)? for [“"]?(.+?)[”"]?$/i, "Academy Award"],
  [/^mercury (?:music )?prize\b/i, "Mercury Prize"],
  [/^polaris music prize\b/i, "Polaris Music Prize"],
  [/^welsh music prize\b/i, "Welsh Music Prize"],
  [/^australian music prize\b/i, "Australian Music Prize"],
  [/^choice music prize\b/i, "Choice Music Prize"],
];

/** The book of that name: its numbers are pages, never places. */
const BOOK = /^1001 albums you must hear before you die$/i;

/** Every honor read, with what orders it. */
interface Read extends AlbumHonor {
  /** The list whatever its edition: only the newest of them is said. */
  list: string;
  year: number;
  /** Awards won, lists of all time, nominations, lists of a decade or a style, a year's. */
  rank: number;
  place: number;
}

const yearIn = (s: string | null): number | null => {
  const y = /\b(19|20)\d\d\b/.exec(s ?? "")?.[0];
  return y ? Number(y) : null;
};
const tidy = (s: string): string => s.replace(/^the (?=\d)/i, "").trim();
const saidBy = (who: string, year: number | null): string => (year ? `${who}, ${year}` : who);

function awardOf({ name, number }: AlbumSeries): Read | null {
  for (const [re, who] of AWARDS) {
    const m = re.exec(name);
    if (!m) continue;
    const year = yearIn(number) ?? yearIn(name);
    const won = /\b(winner|gagnant|won)\b/i.test(number ?? "") || /\bwinners\b/i.test(name);
    const long = /\blong ?list/i.test(number ?? "");
    return {
      // a prize for one album a year is named once, by itself
      title: m[1] ? m[1].trim() : who,
      by: m[1] ? saidBy(who, year) : year ? String(year) : "",
      standing: won ? "Won" : long ? "Longlisted" : "Nominated",
      list: `${name}|${year ?? ""}`,
      year: year ?? 0,
      rank: won ? 0 : long ? 3 : 2,
      place: 0,
    };
  }
  return null;
}

function listOf({ name, note, number }: AlbumSeries): Read | null {
  const edition = yearIn(note);
  if (BOOK.test(name))
    return {
      title: name,
      by: saidBy("Book", edition),
      standing: null,
      list: name.toLowerCase(),
      year: edition ?? 0,
      rank: 1,
      place: Number.MAX_SAFE_INTEGER,
    };
  const [, who, rest] = PUBLICATIONS.exec(name) ?? [];
  if (!who || !rest || !CHOSEN.test(rest) || !OF_ALBUMS.test(rest)) return null;
  // "...of All Time: 2023 edition"
  const [, list = rest, ed] = /^(.*?):? \(?(\d{4}) edition\)?$/i.exec(rest) ?? [];
  const title = tidy(list);
  const year = ed ? Number(ed) : edition;
  const size = Number(/^\d+/.exec(title)?.[0] ?? 0);
  const place = /^\d{1,4}$/.test(number ?? "") ? Number(number) : 0;
  const placed = place > 0 && (size === 0 || place <= size);
  const ofYear = /\b(of|from) (19|20)\d\d$/i.test(title) || /\bof the year\b/i.test(title);
  const ofPart = /\b(19|20)?\d0['’]?s\b|\bcentury\b|\bdecade\b/i.test(title);
  const ofStyle = !/^\d* ?(best|greatest|essential) (albums|records|lps)\b/i.test(title);
  return {
    title,
    by: saidBy(who, year),
    standing: placed ? `No. ${place}` : null,
    list: `${who}|${title}`.toLowerCase(),
    year: year ?? 0,
    rank: ofYear ? 5 : ofPart || ofStyle ? 4 : 1,
    place: placed ? place : Number.MAX_SAFE_INTEGER,
  };
}

/** The lists and awards an album is on: awards won, lists of all time, nominations, then lists of a
 *  decade, a style or a year, the best place first in each; a list with several editions by its
 *  newest. */
export function albumHonors(info: Pick<AlbumInfo, "series">): AlbumHonor[] {
  const newest = new Map<string, Read>();
  for (const s of info.series ?? []) {
    const read = awardOf(s) ?? listOf(s);
    const had = read && newest.get(read.list);
    if (read && (!had || read.year > had.year)) newest.set(read.list, read);
  }
  return [...newest.values()]
    .sort((a, b) => a.rank - b.rank || a.place - b.place || b.year - a.year)
    .map(({ title, by, standing }) => ({ title, by, standing }));
}

/** Fewer votes than this say more about who voted than about the album. */
export const RATING_VOTES_MIN = 5;

/** An album's rating, where enough people gave one. */
export const albumRating = (info: Pick<AlbumInfo, "rating">): AlbumRating | null =>
  info.rating && info.rating.votes >= RATING_VOTES_MIN ? info.rating : null;

/** A rating as it is written: "4.5", "4.0". */
export const starsText = (stars: number): string => (Math.round(stars * 10) / 10).toFixed(1);
