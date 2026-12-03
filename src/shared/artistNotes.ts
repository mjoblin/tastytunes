import type { ArtistInfo } from "./model";

/**
 * AN ARTIST'S FACTS AND THEIR OWN LINKS (0.17.0-rc.5), from two sources: Wikidata where it has
 * the fact, MusicBrainz's own artist answer otherwise (it reaches every artist MusicBrainz
 * matched, Wikidata a few in five fewer). The two can disagree (Wikidata has Blur forming in
 * 1988, MusicBrainz in 1990, the year the band took its name), and the line sits right above the
 * Wikipedia summary, so a year the summary states otherwise is never shown: the next source's is
 * tried, and with none that agrees, nothing. A missing fact is simply absent. Pure, shared by the
 * Artist tab, the artist's page and the export.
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
  /** Their own links: the official website and their Bandcamp page. */
  website: string | null;
  bandcamp: string | null;
}

type Fact = "formed" | "dissolved" | "born" | "died";

/** The year a date string starts with, or null. */
const yearOf = (date: string | null | undefined): number | null => {
  const y = /^(\d{4})/.exec(date ?? "")?.[1];
  return y ? Number(y) : null;
};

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

/** The first candidate year the summary doesn't contradict. */
function agreed(summary: string | null, fact: Fact, ...years: Array<number | null>): number | null {
  const stated = statedYear(summary, fact);
  return years.find((y) => y != null && (stated == null || y === stated)) ?? null;
}

export function artistNotes(info: ArtistInfo): ArtistNotes {
  const wd = info.wikidataFacts ?? null;
  const mb = info.musicbrainzFacts ?? null;
  const s = info.summary;
  const wdMembers = (wd?.members ?? []).flatMap((m) => (m.name ? [m.name] : []));
  // the kind: Wikidata's, else MusicBrainz's, else what the facts themselves show
  const kind =
    wd?.kind ??
    mb?.kind ??
    (wd?.formed || wd?.formedIn || wdMembers.length
      ? "group"
      : wd?.born || wd?.birthplace
        ? "person"
        : null);
  const group = kind === "group";
  const person = kind === "person";
  // MusicBrainz's life-span is a group's start and end, a person's birth and death, so it, and
  // its place, are taken only when it says the artist is the same kind (or says no kind)
  const mbAgrees = mb?.kind == null || mb.kind === kind;
  const mbBegin = mbAgrees ? yearOf(mb?.begin) : null;
  const mbEnd = mbAgrees ? yearOf(mb?.end) : null;
  const mbPlace = mbAgrees ? (mb?.beginArea ?? null) : null;
  return {
    kind,
    formed: group ? agreed(s, "formed", wd?.formed?.year ?? null, mbBegin) : null,
    dissolved: group ? agreed(s, "dissolved", wd?.dissolved?.year ?? null, mbEnd) : null,
    formedIn: group ? (wd?.formedIn?.name ?? mbPlace) : null,
    // MusicBrainz's current members first (it marks who left; Wikidata's lists rarely do), else
    // Wikidata's, without anyone it marks as having left (the reader leaves them out)
    members: group ? (mbAgrees && mb?.members.length ? mb.members : wdMembers) : [],
    born: person ? agreed(s, "born", wd?.born?.year ?? null, mbBegin) : null,
    died: person ? agreed(s, "died", wd?.died?.year ?? null, mbEnd) : null,
    birthplace: person ? (wd?.birthplace?.name ?? mbPlace) : null,
    website: mb?.website ?? wd?.website ?? null,
    bandcamp: mb?.bandcamp ?? wd?.bandcamp ?? null,
  };
}
