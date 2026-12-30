import type { WdRef } from "@shared/model";
import { isMbid, mbidOf } from "@shared/mbid";
import { isRecord } from "@shared/guards";
import { DiskCache } from "./diskCache";
import { commonsThumbs } from "./commons";
import { getJson, WIKI } from "./mb";
import { askWikidata, rowsIn } from "./wdqs";

/**
 * WHO NAMES AN ARTIST AS AN INFLUENCE (0.18.0, the Artist tab, from the architecture calls): the
 * reverse of their entry's "influenced by" (P737), which no one entry holds, asked of Wikidata's
 * query service once an artist (one small query, their Wikidata id alone) and kept 30 days. Their
 * own influences come with their entry's facts (wikidataFacts).
 */
const FOLLOWERS_STAND_MS = 30 * 24 * 60 * 60 * 1000;
/** The most followers asked for: a giant's list runs to hundreds, and the tab shows a few. */
const FOLLOWERS_MAX = 300;

const cache = new DiskCache<{ rows: WdRef[]; at: number }>("artistFollowers", 2000);

/** The query's rows as references, each once, a row whose label is only its id unnamed. */
export function followersIn(body: unknown): WdRef[] {
  const seen = new Set<string>();
  const out: WdRef[] = [];
  for (const said of rowsIn(body)) {
    const id = /\/(Q\d+)$/.exec(said("item"))?.[1];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const label = said("itemLabel");
    out.push({ id, name: label && label !== id ? label : null });
  }
  return out;
}

/** Who names the artist (by their Wikidata id) as an influence: kept, else asked; null when the
 *  service didn't answer and nothing is kept. */
export async function followersOf(qid: string): Promise<WdRef[] | null> {
  if (!/^Q\d+$/.test(qid)) return [];
  const kept = cache.get(qid);
  if (kept && Date.now() - kept.at < FOLLOWERS_STAND_MS) return kept.rows;
  const query = `SELECT ?item ?itemLabel WHERE { ?item wdt:P737 wd:${qid} . SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } } LIMIT ${FOLLOWERS_MAX}`;
  const got = await askWikidata(query);
  if (got.kind !== "ok") return kept?.rows ?? null;
  const rows = followersIn(got.body);
  cache.set(qid, { rows, at: Date.now() });
  return rows;
}

/** What the Artist tab needs of a related artist's Wikidata entry: their MusicBrainz id (P434),
 *  and a picture to stand in for their photo (P18, a Commons file, at a card's size). */
export interface WdPerson {
  mbid: string | null;
  image: string | null;
}

/** How long a person's id and picture stand before they're asked again. */
const PEOPLE_STAND_MS = 30 * 24 * 60 * 60 * 1000;
/** A card's picture: Commons gives each file's thumbnail at this width. */
const PERSON_IMAGE_PX = 320;
/** The most entries one query names. */
const PEOPLE_PER_ASK = 50;

// "people2": the pictures are Commons' own thumbnail addresses now (one request a face), where
// the first kept Special:FilePath links (three); those are asked again
const people = new DiskCache<WdPerson & Kept>("wikidataPeople2", 5000);

/** When an answer was kept, and that their article was looked at where their entry has no picture:
 *  one kept without a picture from before articles were is asked again. */
interface Kept {
  at: number;
  article?: true;
}
const stands = <T extends Kept & { image: string | null }>(kept: T | null | undefined): kept is T =>
  kept != null &&
  Date.now() - kept.at < PEOPLE_STAND_MS &&
  (kept.image !== null || kept.article === true);

/** Where a person's picture may come from: their Wikidata entry's own (P18), a Commons file, else
 *  the lead photo of the English article about them. */
interface Sources {
  file: string | null;
  article: string | null;
}
const ARTICLE =
  "OPTIONAL { ?art schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> }";
/** An article's title from its address. */
const articleOf = (art: string): string | null => {
  const raw = /\/wiki\/(.+)$/.exec(art)?.[1];
  return raw ? decoded(raw) : null;
};

/** A picture that is no one's face: a logo or a drawing, by its file's name. */
const NO_FACE = /logo|wordmark|\.(svg|gif)$/i;

/** The lead photos of articles by title, from one request for them all; null when it failed. AN
 *  ADDRESS THAT ONLY LEADS TO ANOTHER ARTICLE HAS NONE (redirects are not followed): an early name
 *  of a band leads to the band, whose photo isn't theirs. */
async function leadPhotos(titles: readonly string[]): Promise<Map<string, string> | null> {
  if (titles.length === 0) return new Map();
  const got = await getJson(
    "wikipedia",
    `${WIKI}/w/api.php?action=query&prop=pageimages&piprop=name&pilimit=50&format=json&titles=${encodeURIComponent(titles.join("|"))}`,
  );
  if (got.kind === "missing") return new Map();
  return got.kind === "ok" ? leadPhotosIn(got.body) : null;
}

/** The answer's lead photos by title (as the articles' addresses spell them, underscores read as
 *  spaces), those that are no one's face left out. */
export function leadPhotosIn(body: unknown): Map<string, string> {
  const query = isRecord(body) && isRecord(body.query) ? body.query : {};
  const out = new Map<string, string>();
  for (const page of Object.values(isRecord(query.pages) ? query.pages : {})) {
    if (!isRecord(page) || typeof page.title !== "string") continue;
    const file = page.pageimage;
    if (typeof file === "string" && !NO_FACE.test(file)) out.set(page.title, file);
  }
  return out;
}

/** The pictures found for people, each at its own address: null for one with none, and one that
 *  couldn't be asked now left out (nothing to keep). */
async function picturesOf<K>(found: ReadonlyMap<K, Sources>): Promise<Map<K, string | null>> {
  const articles = [...found.values()].flatMap((f) => (!f.file && f.article ? [f.article] : []));
  const leads = await leadPhotos([...new Set(articles)]);
  const files = new Map(
    [...found].map(([k, f]) => [k, f.file ?? (f.article && leads?.get(f.article)) ?? null]),
  );
  const named = [...files.values()].flatMap((f) => (f ? [f] : []));
  const thumbs = named.length
    ? await commonsThumbs(named, PERSON_IMAGE_PX)
    : new Map<string, string>();
  const out = new Map<K, string | null>();
  for (const [k, file] of files) {
    if (file ? !thumbs : !leads && found.get(k)?.article) continue;
    out.set(k, file ? (thumbs?.get(file) ?? null) : null);
  }
  return out;
}

const decoded = (raw: string): string => {
  try {
    return decodeURIComponent(raw).replace(/_/g, " ");
  } catch {
    return raw;
  }
};
/** A Commons file's name from the query's Special:FilePath address. */
const fileOf = (img: string): string | null => {
  const raw = /Special:FilePath\/(.+)$/.exec(img)?.[1];
  return raw ? decoded(raw) : null;
};

/** The query's rows as people by entry id: the first MusicBrainz id, picture file and article each
 *  has. An entry the rows leave out has none of them. */
export function peopleIn(body: unknown): Map<string, Sources & { mbid: string | null }> {
  const out = new Map<string, Sources & { mbid: string | null }>();
  for (const said of rowsIn(body)) {
    const id = /\/(Q\d+)$/.exec(said("item"))?.[1];
    if (!id) continue;
    const had = out.get(id);
    out.set(id, { ...sourcesIn(said, had), mbid: had?.mbid ?? mbidOf(said("mbid")) });
  }
  return out;
}

const sourcesIn = (said: (variable: string) => string, had: Sources | undefined): Sources => ({
  file: had?.file ?? fileOf(said("img")),
  article: had?.article ?? articleOf(said("art")),
});

/** The query's rows as where a picture may come from, by MusicBrainz id. */
export function picturesByMbidIn(body: unknown): Map<string, Sources> {
  const out = new Map<string, Sources>();
  for (const said of rowsIn(body)) {
    const mbid = said("mbid").toLowerCase();
    if (mbid) out.set(mbid, sourcesIn(said, out.get(mbid)));
  }
  return out;
}

/**
 * WHO THE RELATED ARTISTS ARE, FOR THE ARTIST TAB'S CARDS (0.18.0): each shown entry's MusicBrainz
 * id, so a touch holds the screen on one the library lacks by it, never a namesake, and its
 * picture, to stand in until the app has their own photo (decision 0013: the photo an artist's
 * answer keeps is theirs, and the cards read it first). Kept, else one query of the service for
 * all of them (fifty to a query), one of Wikipedia for the lead photos of the articles about those
 * whose entry has no picture, and one of Commons for the pictures' own addresses (commonsThumbs),
 * so each face is one request; kept 30 days. An entry whose picture couldn't be given an address
 * this time is shown bare and asked again next time.
 */
export async function peopleOf(qids: readonly string[]): Promise<Map<string, WdPerson>> {
  const out = new Map<string, WdPerson>();
  const ask: string[] = [];
  for (const q of new Set(qids)) {
    if (!/^Q\d+$/.test(q)) continue;
    const kept = people.get(q);
    if (stands(kept)) out.set(q, { mbid: kept.mbid, image: kept.image });
    else ask.push(q);
  }
  for (let i = 0; i < ask.length; i += PEOPLE_PER_ASK) {
    const batch = ask.slice(i, i + PEOPLE_PER_ASK);
    const values = batch.map((q) => `wd:${q}`).join(" ");
    const query = `SELECT ?item ?mbid ?img WHERE { VALUES ?item { ${values} } OPTIONAL { ?item wdt:P434 ?mbid } OPTIONAL { ?item wdt:P18 ?img } ${ARTICLE} }`;
    const got = await askWikidata(query);
    if (got.kind !== "ok") continue;
    const found = peopleIn(got.body);
    const pictures = await picturesOf(found);
    for (const q of batch) {
      const mbid = found.get(q)?.mbid ?? null;
      const image = pictures.get(q) ?? null;
      out.set(q, { mbid, image });
      // kept unless a picture it has couldn't be given an address (the request failed)
      if (pictures.has(q) || !found.has(q))
        people.set(q, { mbid, image, at: Date.now(), article: true });
    }
  }
  return out;
}

const peopleByMbid = new DiskCache<{ image: string | null } & Kept>("wikidataPeopleByMbid2", 5000);

/** The pictures standing in for artists known by their MusicBrainz ids (the similar artists), as
 *  peopleOf does for Wikidata's entries: kept, else one query for all of them, then the same
 *  requests, kept 30 days. */
export async function picturesByMbid(
  mbids: readonly string[],
): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  const ask: string[] = [];
  for (const m of new Set(mbids.map((x) => x.toLowerCase()))) {
    if (!isMbid(m)) continue;
    const kept = peopleByMbid.get(m);
    if (stands(kept)) out.set(m, kept.image);
    else ask.push(m);
  }
  for (let i = 0; i < ask.length; i += PEOPLE_PER_ASK) {
    const batch = ask.slice(i, i + PEOPLE_PER_ASK);
    const values = batch.map((m) => `"${m}"`).join(" ");
    const query = `SELECT ?mbid ?img WHERE { VALUES ?mbid { ${values} } ?item wdt:P434 ?mbid . OPTIONAL { ?item wdt:P18 ?img } ${ARTICLE} }`;
    const got = await askWikidata(query);
    if (got.kind !== "ok") continue;
    const found = picturesByMbidIn(got.body);
    const pictures = await picturesOf(found);
    for (const m of batch) {
      const image = pictures.get(m) ?? null;
      out.set(m, image);
      if (pictures.has(m) || !found.has(m))
        peopleByMbid.set(m, { image, at: Date.now(), article: true });
    }
  }
  return out;
}
