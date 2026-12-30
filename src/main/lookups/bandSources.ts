import { isRecord } from "@shared/guards";
import { nameKey } from "@shared/keys";
import { mbidOf } from "@shared/mbid";
import { memberListIn, membersIn, type ArticleMember } from "./bandArticle";
import { DiskCache } from "./diskCache";
import { WDQS } from "./influences";
import { getJson, WIKI } from "./mb";

/**
 * WHO TWO MORE SOURCES SAY WAS IN A BAND (0.20.0, the Liner Notes band chart): Wikidata, by the
 * band's id there, in one small query (who the band's entry lists as members and whose own entry
 * says they were in it, each with the years, their MusicBrainz id, what they play, and whether they
 * play at all: a manager is listed among some bands' members), and the band's Wikipedia article, by
 * its title, read for its members section (lookups/bandArticle). Each is asked once a band and kept
 * 30 days; an older answer is shown at once and asked again behind it.
 */

/** Years someone was in the band, as Wikidata dates them, written as MusicBrainz writes dates
 *  ("1985", "2020-03"); end null while they're in it, or when it doesn't say. */
export interface Years {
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
  /** What their entry says they play, in no order ("guitar", "keyboard instrument", "voice"). */
  instruments: string[];
  /** The band's own entry lists them, not theirs alone. */
  listed: boolean;
  /** Their stints with a beginning, in turn; empty when neither entry says. */
  years: Years[];
}

const STAND_MS = 30 * 24 * 60 * 60 * 1000;

/** One source's answers by band: kept, else asked, a second ask joining the first; null when it
 *  didn't answer and nothing is kept. `ask` says undefined for no answer to keep. */
function sourceOf<T>(
  name: string,
  version: number,
  ask: (band: string) => Promise<T | undefined>,
): (band: string, force: boolean) => Promise<T | null> {
  const cache = new DiskCache<{ said: T; at: number }>(name, 2000, version);
  const asking = new Map<string, Promise<T | null>>();
  return (band, force) => {
    const kept = cache.get(band);
    const old = !kept || Date.now() - kept.at >= STAND_MS;
    if (kept && !old && !force) return Promise.resolve(kept.said);
    const p =
      asking.get(band) ??
      ask(band)
        .then((said) => {
          if (said !== undefined) cache.set(band, { said, at: Date.now() });
          return said ?? kept?.said ?? null;
        })
        .finally(() => asking.delete(band));
    asking.set(band, p);
    return kept && !force ? Promise.resolve(kept.said) : p;
  };
}

/** P1303, what someone plays; Q639669, musician: an occupation of its kind (a guitarist, a drummer) says someone plays. */
const queryFor = (qid: string): string =>
  `SELECT ?st ?item ?itemLabel ?mbid ?own ?s ?sp ?e ?ep ?plays ?instLabel WHERE { ` +
  `{ wd:${qid} p:P527 ?st . ?st ps:P527 ?item . BIND(false AS ?own) } UNION ` +
  `{ ?item p:P463 ?st . ?st ps:P463 wd:${qid} . BIND(true AS ?own) } ` +
  `MINUS { ?st wikibase:rank wikibase:DeprecatedRank } ` +
  `OPTIONAL { ?st pqv:P580 ?sv . ?sv wikibase:timeValue ?s ; wikibase:timePrecision ?sp } ` +
  `OPTIONAL { ?st pqv:P582 ?ev . ?ev wikibase:timeValue ?e ; wikibase:timePrecision ?ep } ` +
  `OPTIONAL { ?item wdt:P434 ?mbid } ` +
  `OPTIONAL { ?item wdt:P1303 ?inst } ` +
  `BIND(EXISTS { ?item wdt:P1303 ?i } || EXISTS { ?item wdt:P106/wdt:P279* wd:Q639669 } AS ?plays) ` +
  `SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". } }`;

export const yearOf = (date: string): number => Number(date.slice(0, 4));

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
      instruments: [],
      listed: false,
      said: new Map<string, Said>(),
    };
    people.set(id, p);
    const mbid = mbidOf(text("mbid"));
    if (mbid && !p.mbids.includes(mbid)) p.mbids.push(mbid);
    const plays = nameKey(text("instLabel"));
    if (plays && !/^q\d+$/.test(plays) && !p.instruments.includes(plays)) p.instruments.push(plays);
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

/** Who Wikidata says was in the band, by its Wikidata id. */
export const wikidataBand = sourceOf<BandPerson[]>("bandYears", 2, async (qid) => {
  const got = await getJson("wikidata", sparql(queryFor(qid)));
  return got.kind === "ok" ? bandPeopleIn(got.body) : undefined;
});
const sparql = (query: string): string =>
  `${WDQS}/sparql?format=json&query=${encodeURIComponent(query)}`;

/** Someone the band's article lists, with their MusicBrainz ids where their own article's Wikidata
 *  entry gives them. */
export type ArticlePerson = ArticleMember & { mbids: string[] };

/** An article's own text: null when there is no such article, undefined when it wasn't answered. */
async function wikitextOf(title: string): Promise<string | null | undefined> {
  const got = await getJson(
    "wikipedia",
    `${WIKI}/w/api.php?action=query&prop=revisions&rvprop=content&rvslots=main&redirects=1&format=json&formatversion=2&titles=${encodeURIComponent(title)}`,
  );
  if (got.kind === "missing") return null;
  if (got.kind === "error") return undefined;
  const page = (
    got.body as {
      query?: {
        pages?: Array<{ revisions?: Array<{ slots?: { main?: { content?: string } } }> }>;
      };
    } | null
  )?.query?.pages?.[0];
  return page?.revisions?.[0]?.slots?.main?.content ?? null;
}

/** A name without its spaces, dots and hyphens, as two sources can differ in no more ("Ho Pepa",
 *  "Hopepa"). */
export const bareName = (name: string): string => nameKey(name).replace(/[^\p{L}\p{N}]/gu, "");
export const namesOf = (m: ArticleMember): Set<string> =>
  new Set([m.name, ...m.aliases].map(bareName).filter(Boolean));

/** The band's own article with its separate list of members: the article first (its short account
 *  of who the band is), the list for whoever, and whatever of them, it leaves out. */
export function bothLists(
  own: readonly ArticleMember[],
  list: readonly ArticleMember[],
): ArticleMember[] {
  const out = own.map((m) => ({ ...m }));
  for (const m of list) {
    const names = namesOf(m);
    const was = out.find(
      (o) => (o.article && o.article === m.article) || [...namesOf(o)].some((n) => names.has(n)),
    );
    if (!was) out.push(m);
    else {
      was.article ??= m.article;
      if (!was.roles.length) was.roles = m.roles;
      if (!was.stints.length) was.stints = m.stints;
      was.current ??= m.current;
    }
  }
  return out;
}

/** The MusicBrainz ids of the people some articles are about, by the articles' titles. */
async function mbidsOf(titles: readonly string[]): Promise<Map<string, string[]> | undefined> {
  const out = new Map<string, string[]>();
  if (titles.length === 0) return out;
  const names = titles.slice(0, 60).map((t) => `${JSON.stringify(t)}@en`);
  const got = await getJson(
    "wikidata",
    sparql(
      `SELECT ?t ?mbid WHERE { VALUES ?t { ${names.join(" ")} } ` +
        `?a schema:name ?t ; schema:isPartOf <https://en.wikipedia.org/> ; schema:about ?item . ` +
        `?item wdt:P434 ?mbid }`,
    ),
  );
  if (got.kind !== "ok") return undefined;
  const rows =
    (got.body as { results?: { bindings?: Array<Record<string, { value?: string }>> } } | null)
      ?.results?.bindings ?? [];
  for (const r of rows) {
    const [title, id] = [r.t?.value, mbidOf(r.mbid?.value ?? "")];
    if (title && id) out.set(title, [...(out.get(title) ?? []), id]);
  }
  return out;
}

/** Who the band's Wikipedia article lists as its members, by the article's title. */
export const articleBand = sourceOf<ArticlePerson[]>("bandArticle", 1, async (title) => {
  const text = await wikitextOf(title);
  if (text === undefined) return undefined;
  if (text === null) return [];
  const listed = memberListIn(text);
  const list = listed ? await wikitextOf(listed) : null;
  if (list === undefined) return undefined;
  const people = bothLists(membersIn(text), membersIn(list ?? ""));
  const ids = await mbidsOf([...new Set(people.flatMap((m) => m.article ?? []))]);
  return ids && people.map((m) => ({ ...m, mbids: (m.article && ids.get(m.article)) || [] }));
});
