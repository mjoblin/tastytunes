import type { ArtistInfo, BandMember, MbArtistFacts } from "@shared/model";
import { isRecord } from "@shared/guards";
import { nameKey } from "@shared/keys";
import { mbidOf } from "@shared/mbid";
import { DiskCache } from "./diskCache";
import { WDQS } from "./influences";
import { getJson } from "./mb";

/**
 * THE YEARS A BAND'S LINEUP LACKS (0.20.0, the Liner Notes band chart). MusicBrainz lists many a
 * member without saying when they joined, and now and then leaves one out: Crowded House's singer
 * and bassist have no years there, its keyboardist since 2020 no membership at all, and Duran
 * Duran's singer no years either, so the chart was drawn without them. Wikidata often says. It is
 * asked once a band, by the band's Wikidata id alone, in one small query: who the band's entry
 * lists as members and whose own entry says they were in it, each with the years, their MusicBrainz
 * id, and whether they play (a manager is listed among some bands' members). Kept 30 days.
 *
 * MusicBrainz's years always stand: Wikidata's only fill what it leaves open (fillLineup). The kept
 * artist answer stays as MusicBrainz gave it; the filling is done as the answer is handed out.
 */

/** Years someone was in the band, as Wikidata dates them, written as MusicBrainz writes dates
 *  ("1985", "2020-03"); end null while they're in it, or when it doesn't say. */
interface Years {
  begin: string;
  end: string | null;
}
/** Someone Wikidata says was in the band. */
export interface BandPerson {
  name: string | null;
  /** Their MusicBrainz ids: more than one where MusicBrainz has them twice. */
  mbids: string[];
  /** They play or sing, by the instrument or the occupation their entry names. */
  plays: boolean;
  /** The band's own entry lists them, not theirs alone. */
  listed: boolean;
  /** Their stints with a beginning, in turn; empty when neither entry says. */
  years: Years[];
}

const STAND_MS = 30 * 24 * 60 * 60 * 1000;
/** How long someone looking waits for the years: past it the lineup is shown as MusicBrainz has it,
 *  the answer kept for the next look. */
const WAIT_MS = 2_000;

const cache = new DiskCache<{ people: BandPerson[]; at: number }>("bandYears", 2000);

/** Q639669, musician: an occupation of its kind (a guitarist, a drummer) says someone plays. */
const queryFor = (qid: string): string =>
  `SELECT ?st ?item ?itemLabel ?mbid ?own ?s ?sp ?e ?ep ?plays WHERE { ` +
  `{ wd:${qid} p:P527 ?st . ?st ps:P527 ?item . BIND(false AS ?own) } UNION ` +
  `{ ?item p:P463 ?st . ?st ps:P463 wd:${qid} . BIND(true AS ?own) } ` +
  `MINUS { ?st wikibase:rank wikibase:DeprecatedRank } ` +
  `OPTIONAL { ?st pqv:P580 ?sv . ?sv wikibase:timeValue ?s ; wikibase:timePrecision ?sp } ` +
  `OPTIONAL { ?st pqv:P582 ?ev . ?ev wikibase:timeValue ?e ; wikibase:timePrecision ?ep } ` +
  `OPTIONAL { ?item wdt:P434 ?mbid } ` +
  `BIND(EXISTS { ?item wdt:P1303 ?i } || EXISTS { ?item wdt:P106/wdt:P279* wd:Q639669 } AS ?plays) ` +
  `SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". } }`;

const yearOf = (date: string): number => Number(date.slice(0, 4));

/** A query's date to its precision (11 a day, 10 a month, 9 a year), or null for a coarser one. */
function dateIn(value: string, precision: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T/.exec(value);
  const p = Number(precision);
  if (!m || p < 9) return null;
  return p >= 11 ? `${m[1]}-${m[2]}-${m[3]}` : p === 10 ? `${m[1]}-${m[2]}` : m[1];
}

/** One statement's beginnings and ends as stints. A statement of someone who came back holds both
 *  stints' dates in no order (the rows give every beginning with every end), so each beginning
 *  takes the first end before the next one began. */
function paired(begins: ReadonlySet<string>, ends: ReadonlySet<string>): Years[] {
  const from = [...begins].sort();
  const to = [...ends].sort();
  return from.map((begin, i) => {
    const next = from[i + 1];
    const end = to.find((e) => yearOf(e) >= yearOf(begin) && (!next || yearOf(e) <= yearOf(next)));
    return { begin, end: end ?? null };
  });
}

/** The query's rows as people: the years the band's entry gives, else those their own does. */
export function bandPeopleIn(body: unknown): BandPerson[] {
  const rows =
    isRecord(body) && isRecord(body.results) && Array.isArray(body.results.bindings)
      ? body.results.bindings
      : [];
  interface Said {
    own: boolean;
    begins: Set<string>;
    ends: Set<string>;
  }
  const people = new Map<string, Omit<BandPerson, "years"> & { said: Map<string, Said> }>();
  for (const row of rows) {
    if (!isRecord(row)) continue;
    const text = (k: string): string => {
      const v = row[k];
      return isRecord(v) && typeof v.value === "string" ? v.value : "";
    };
    const id = /\/(Q\d+)$/.exec(text("item"))?.[1];
    if (!id) continue;
    const label = text("itemLabel").trim();
    const p = people.get(id) ?? {
      name: label && label !== id ? label : null,
      mbids: [],
      plays: text("plays") === "true",
      listed: false,
      said: new Map<string, Said>(),
    };
    people.set(id, p);
    const mbid = mbidOf(text("mbid"));
    if (mbid && !p.mbids.includes(mbid)) p.mbids.push(mbid);
    const own = text("own") === "true";
    if (!own) p.listed = true;
    const st = p.said.get(text("st")) ?? { own, begins: new Set(), ends: new Set() };
    p.said.set(text("st"), st);
    const begin = dateIn(text("s"), text("sp"));
    const end = dateIn(text("e"), text("ep"));
    if (begin) st.begins.add(begin);
    if (end) st.ends.add(end);
  }
  return [...people.values()].map(({ said, ...p }) => {
    const years = (own: boolean): Years[] =>
      [...said.values()].flatMap((st) => (st.own === own ? paired(st.begins, st.ends) : []));
    const theirs = years(false);
    return {
      ...p,
      years: (theirs.length ? theirs : years(true)).sort((a, b) => a.begin.localeCompare(b.begin)),
    };
  });
}

/** The band by when they joined (undated last), additional members and touring players after. */
export const byJoining = (a: BandMember, b: BandMember): number =>
  Number(a.additional) - Number(b.additional) ||
  (a.begin ?? "9999").localeCompare(b.begin ?? "9999") ||
  a.name.localeCompare(b.name);

/**
 * A LINEUP WITH ITS OPEN YEARS FILLED. A stint MusicBrainz dates stands as it is. One that ended but
 * has no beginning takes the last beginning before that end; one that began and ended, no one says
 * when, takes the first end after it began; one with no dates at all is each of the person's stints
 * that no dated one already tells. Someone only Wikidata lists joins the lineup when the band's own
 * entry says so with years, MusicBrainz knows them by id, and they play. A stint filled without an
 * end closes with a band that is over (`bandEnd`).
 */
export function fillLineup(
  lineup: readonly BandMember[],
  people: readonly BandPerson[],
  bandEnd: string | null = null,
): BandMember[] {
  const isTheirs = (p: BandPerson, m: BandMember): boolean =>
    p.mbids.length && m.id
      ? p.mbids.includes(m.id)
      : p.name != null && nameKey(p.name) === nameKey(m.name);
  const dated = (m: BandMember, y: Years): BandMember => {
    const end = y.end ?? bandEnd;
    return { ...m, begin: y.begin, end, ended: end != null };
  };
  const out = lineup.flatMap((m): BandMember[] => {
    if (m.supporting || (m.begin && (m.end || !m.ended))) return [m];
    const theirs = people.find((p) => isTheirs(p, m))?.years ?? [];
    if (m.end) {
      const [last] = theirs.filter((y) => yearOf(y.begin) <= yearOf(m.end as string)).slice(-1);
      return [last ? { ...m, begin: last.begin } : m];
    }
    if (m.begin) {
      const next = theirs.find((y) => y.end && yearOf(y.end) >= yearOf(m.begin as string));
      return [next ? { ...m, end: next.end } : m];
    }
    const told = new Set(
      lineup.flatMap((o) =>
        o.id === m.id && o.name === m.name && o.begin ? [yearOf(o.begin)] : [],
      ),
    );
    const open = theirs.filter((y) => !told.has(yearOf(y.begin)) && (y.end || !m.ended));
    return open.length ? open.map((y) => dated(m, y)) : [m];
  });
  for (const p of people) {
    if (!p.listed || !p.plays || !p.mbids.length || !p.name) continue;
    if (lineup.some((m) => isTheirs(p, m) || nameKey(m.name) === nameKey(p.name))) continue;
    const who: BandMember = {
      name: p.name,
      id: p.mbids[0],
      begin: null,
      end: null,
      ended: false,
      roles: [],
      additional: false,
      credit: null,
      supporting: false,
    };
    out.push(...p.years.map((y) => dated(who, y)));
  }
  return out.sort(byJoining);
}

/** A band's facts with its lineup filled, and its current members with it: anyone Wikidata adds who
 *  is in it still, without anyone it says has left. A band whose members have all left keeps its
 *  members as they were. */
export function factsFilled(facts: MbArtistFacts, people: readonly BandPerson[]): MbArtistFacts {
  const had = facts.lineup ?? [];
  const lineup = fillLineup(had, people, facts.end);
  const band = lineup.filter((m) => !m.supporting);
  const current = new Set(band.filter((m) => !m.ended).map((m) => m.name));
  if (current.size === 0) return { ...facts, lineup };
  const known = new Set(had.map((m) => m.name));
  return {
    ...facts,
    lineup,
    members: [
      ...facts.members.filter((n) => current.has(n) || !known.has(n)),
      ...[...current].filter((n) => !known.has(n)),
    ],
  };
}

const asking = new Map<string, Promise<BandPerson[] | null>>();

/** Who Wikidata says was in the band (by its Wikidata id): kept, else asked; null when it didn't
 *  answer and nothing is kept. */
function bandPeopleOf(qid: string, force: boolean): Promise<BandPerson[] | null> {
  const kept = cache.get(qid);
  if (!force && kept && Date.now() - kept.at < STAND_MS) return Promise.resolve(kept.people);
  const going = asking.get(qid);
  if (going) return going;
  const p = getJson(
    "wikidata",
    `${WDQS}/sparql?format=json&query=${encodeURIComponent(queryFor(qid))}`,
  )
    .then((got) => {
      if (got.kind !== "ok") return kept?.people ?? null;
      const people = bandPeopleIn(got.body);
      cache.set(qid, { people, at: Date.now() });
      return people;
    })
    .finally(() => asking.delete(qid));
  asking.set(qid, p);
  return p;
}

/** An artist's answer with a band's lineup filled, for someone looking: anyone but a band, and a
 *  band Wikidata has no entry for, as it is. The wait has a ceiling (WAIT_MS). */
export async function withBandYears(info: ArtistInfo, force = false): Promise<ArtistInfo> {
  const facts = info.musicbrainzFacts;
  if (facts?.kind !== "group" || !facts.lineup || !/^Q\d+$/.test(info.wikidata ?? "")) return info;
  const late = new Promise<null>((resolve) => setTimeout(() => resolve(null), WAIT_MS));
  const people = await Promise.race([bandPeopleOf(info.wikidata as string, force), late]);
  return people?.length ? { ...info, musicbrainzFacts: factsFilled(facts, people) } : info;
}
