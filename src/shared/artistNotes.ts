import type { ArtistInfo } from "./model";
import { plainKey } from "./keys";
import { yearOf } from "./dates";

/**
 * AN ARTIST'S FACTS AND THEIR OWN LINKS (0.17.0-rc.5), from two sources: Wikidata where it has
 * the fact, MusicBrainz's own artist answer otherwise (it reaches every artist MusicBrainz
 * matched, Wikidata a few in five fewer). The two can disagree (Wikidata has Blur forming in
 * 1988, MusicBrainz in 1990, the year the band took its name), and the line sits right above the
 * Wikipedia summary, so a year the summary states otherwise is never shown: the next source's is
 * tried, and with none that agrees, the summary's own (0.20.0: Green Day had no year at all, its two
 * sources saying 1982 and 1989 over a summary that says 1987). A place the same (0.18.0): where a
 * group formed or a person was born, when the summary names it, is shown from a source that names
 * the same place (MusicBrainz's begin area can be coarser, or another town), else as the summary
 * has it. Only the year a group ended is never the summary's alone: the one it states may be the
 * first of two ("split up in 1988 and came back in 2004"), so with no source agreeing there is none.
 * A missing fact is simply absent. Pure, shared by the Artist tab, the artist's page and the export.
 */
export interface ArtistNotes {
  kind: "group" | "person" | null;
  /** A group's years and where it began. */
  formed: number | null;
  dissolved: number | null;
  formedIn: string | null;
  /** A group's members, by name. */
  members: string[];
  /** A person's years and birthplace. */
  born: number | null;
  died: number | null;
  birthplace: string | null;
  /** That they are over, a group ended or a person died, and the year where it is known; null where
   *  no source says so (MusicBrainz can say it without a date). */
  ended: { year: number | null } | null;
  /** Their own links: the official website and their Bandcamp page. */
  website: string | null;
  bandcamp: string | null;
}

type Fact = "formed" | "dissolved" | "born" | "died";

const YEAR = String.raw`(1[5-9]\d\d|20\d\d)`;
/** Words a summary states each fact's year with, in the same sentence and close after. */
const STATED: Record<Fact, RegExp> = {
  formed: new RegExp(
    String.raw`\b(?:formed|founded|established|formed in|got together)\b[^.;]{0,60}?\b${YEAR}\b`,
    "i",
  ),
  dissolved: new RegExp(
    String.raw`\b(?:disbanded|split up|broke up|dissolved)\b[^.;]{0,40}?\b${YEAR}\b`,
    "i",
  ),
  born: new RegExp(String.raw`\bborn\b[^.;)]{0,40}?\b${YEAR}\b`, "i"),
  died: new RegExp(String.raw`\b(?:died|death)\b[^.;)]{0,40}?\b${YEAR}\b`, "i"),
};

/** The year a summary states for a fact, if it states one: its words for it, or for a person the
 *  opening parenthesis ("(8 January 1947 – 10 January 2016)"), first year the birth and second
 *  the death. */
export function statedYear(summary: string | null, fact: Fact): number | null {
  if (!summary) return null;
  const said = STATED[fact].exec(summary)?.[1];
  if (said) return Number(said);
  if (fact === "born" || fact === "died") {
    const lead = /^[^.(]{0,120}\(([^)]*)\)/.exec(summary)?.[1] ?? "";
    const years = [...lead.matchAll(new RegExp(String.raw`\b${YEAR}\b`, "g"))].map((m) =>
      Number(m[1]),
    );
    if (years.length >= 2 && /[–-]/.test(lead)) return fact === "born" ? years[0] : years[1];
    if (fact === "born" && years.length === 1 && /\bborn\b/i.test(lead)) return years[0];
  }
  return null;
}

type Place = "formedIn" | "birthplace";
const MONTH =
  "(?:January|February|March|April|May|June|July|August|September|October|November|December)";
/** Words a summary names each place with, and where the name ends (a comma, a stop, a date, the
 *  next clause): "formed in London in 1988", "born in Brixton, London", and at the head of a
 *  sentence "Formed in Leeds in 1977, they", "Born and raised in Cleveland, he". A month is no
 *  place ("formed in June 1994"). At the head, nothing past a comma is read ("Formed in 1992, they
 *  are big in Japan"), nor a title ("Born to Run was made in New York"). */
const PLACE_WORDS: Record<Place, RegExp> = {
  formedIn: new RegExp(
    String.raw`\b(?:(?:formed|founded|established)\b[^.;]{0,40}?|(?:Formed|Founded|Established)\b[^.,;]{0,40}?)\bin (?!${MONTH}\b)([A-Z][^.,;()]*?)(?=,|\.|;|\)| in (?:\d|${MONTH}\b)| by | and |$)`,
  ),
  birthplace: new RegExp(
    String.raw`\b(?:born\b[^.;]{0,60}?\bin|Born(?: and (?:raised|brought up))?(?: [A-Z][^\s.,;]*){0,5}(?: on [^.,;]{1,30}?)? in) (?!${MONTH}\b)([A-Z][^.,;()]*?)(?=,|\.|;|\)| on | to | and |$)`,
  ),
};

/** The place a summary names for a group's start or a person's birth, if it names one. */
export function statedPlace(summary: string | null, place: Place): string | null {
  return summary ? (PLACE_WORDS[place].exec(summary)?.[1]?.trim() ?? null) : null;
}

/** Whether a source's place is the one the summary names: the same name, or one the start of the
 *  other ("New York" and "New York City", "London" and "London, England"). */
function samePlace(a: string, b: string): boolean {
  // "Abingdon-on-Thames" starts with "Abingdon" as "New York City" does with "New York"
  const [x, y] = [a, b].map((n) => plainKey(n).replace(/-/g, " "));
  return x === y || x.startsWith(`${y} `) || y.startsWith(`${x} `);
}

/** The first candidate place the summary doesn't contradict, else the one it names. */
function agreedPlace(
  summary: string | null,
  place: Place,
  ...names: Array<string | null>
): string | null {
  const stated = statedPlace(summary, place);
  return names.find((n) => n != null && (stated == null || samePlace(n, stated))) ?? stated;
}

/** The first candidate year the summary doesn't contradict, else the one it states (never a group's
 *  end). */
function agreed(summary: string | null, fact: Fact, ...years: Array<number | null>): number | null {
  const stated = statedYear(summary, fact);
  const year = years.find((y) => y != null && (stated == null || y === stated));
  return year ?? (fact === "dissolved" ? null : stated);
}

export function artistNotes(info: ArtistInfo): ArtistNotes {
  const wd = info.wikidataFacts ?? null;
  const mb = info.musicbrainzFacts ?? null;
  const s = info.summary;
  const wdMembers = (wd?.members ?? []).flatMap((m) => (m.name ? [m.name] : []));
  // the kind: Wikidata's, else MusicBrainz's, else a person's facts showing it. (No group arm: the
  // reader, lookups/wikidataFacts, already calls an entry a group whenever it has a start, a
  // place it formed or members, so one with no kind has none of them.)
  const kind = wd?.kind ?? mb?.kind ?? (wd?.born || wd?.birthplace ? "person" : null);
  const group = kind === "group";
  const person = kind === "person";
  // MusicBrainz's life-span is a group's start and end, a person's birth and death, so it, and
  // its place, are taken only when it says the artist is the same kind (or says no kind)
  const mbAgrees = mb?.kind == null || mb.kind === kind;
  const mbBegin = mbAgrees ? yearOf(mb?.begin) : null;
  const mbEnd = mbAgrees ? yearOf(mb?.end) : null;
  const mbPlace = mbAgrees ? (mb?.beginArea ?? null) : null;
  const dissolved = group ? agreed(s, "dissolved", wd?.dissolved?.year ?? null, mbEnd) : null;
  const died = person ? agreed(s, "died", wd?.died?.year ?? null, mbEnd) : null;
  // over by any source, though no year of theirs agrees with the summary's
  const over =
    dissolved != null ||
    died != null ||
    (group && wd?.dissolved != null) ||
    (person && wd?.died != null) ||
    (mbAgrees && (mb?.ended === true || mb?.end != null));
  return {
    kind,
    formed: group ? agreed(s, "formed", wd?.formed?.year ?? null, mbBegin) : null,
    dissolved,
    formedIn: group ? agreedPlace(s, "formedIn", wd?.formedIn?.name ?? null, mbPlace) : null,
    // MusicBrainz's current members first (it marks who left; Wikidata's lists rarely do), else
    // Wikidata's, without anyone it marks as having left (the reader leaves them out)
    members: group ? (mbAgrees && mb?.members.length ? mb.members : wdMembers) : [],
    born: person ? agreed(s, "born", wd?.born?.year ?? null, mbBegin) : null,
    died,
    birthplace: person ? agreedPlace(s, "birthplace", wd?.birthplace?.name ?? null, mbPlace) : null,
    ended: over ? { year: dissolved ?? died ?? mbEnd } : null,
    website: mb?.website ?? wd?.website ?? null,
    bandcamp: mb?.bandcamp ?? wd?.bandcamp ?? null,
  };
}
