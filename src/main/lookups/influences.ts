import type { WdRef } from "@shared/model";
import { isRecord } from "@shared/guards";
import { DiskCache } from "./diskCache";
import { getJson } from "./mb";
import { commonsThumbs } from "./commons";

/**
 * WHO NAMES AN ARTIST AS AN INFLUENCE (0.18.0, the Artist tab, from the architecture calls): the
 * reverse of their entry's "influenced by" (P737), which no one entry holds, asked of Wikidata's
 * query service once an artist (one small query, their Wikidata id alone) and kept 30 days. Their
 * own influences come with their entry's facts (wikidataFacts).
 */
export const WDQS = process.env["TASTYTUNES_WDQS_URL"] ?? "https://query.wikidata.org";

const FOLLOWERS_STAND_MS = 30 * 24 * 60 * 60 * 1000;
/** The most followers asked for: a giant's list runs to hundreds, and the tab shows a few. */
const FOLLOWERS_MAX = 300;

const cache = new DiskCache<{ rows: WdRef[]; at: number }>("artistFollowers", 2000);

/** The query's rows as references, each once, a row whose label is only its id unnamed. */
export function followersIn(body: unknown): WdRef[] {
  const bindings =
    isRecord(body) && isRecord(body.results) && Array.isArray(body.results.bindings)
      ? body.results.bindings
      : [];
  const seen = new Set<string>();
  const out: WdRef[] = [];
  for (const b of bindings) {
    if (!isRecord(b) || !isRecord(b.item)) continue;
    const id = /\/(Q\d+)$/.exec(String(b.item.value ?? ""))?.[1];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const label = isRecord(b.itemLabel) ? String(b.itemLabel.value ?? "") : "";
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
  const got = await getJson(
    "wikidata",
    `${WDQS}/sparql?format=json&query=${encodeURIComponent(query)}`,
  );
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
const people = new DiskCache<WdPerson & { at: number }>("wikidataPeople2", 5000);

/** A Commons file's name from the query's Special:FilePath address. */
const fileOf = (img: string): string | null => {
  const raw = /Special:FilePath\/(.+)$/.exec(img)?.[1];
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
};

/** The query's rows as people by entry id: the first MusicBrainz id and picture file each has.
 *  An entry the rows leave out has neither. */
export function peopleIn(body: unknown): Map<string, { mbid: string | null; file: string | null }> {
  const out = new Map<string, { mbid: string | null; file: string | null }>();
  const bindings =
    isRecord(body) && isRecord(body.results) && Array.isArray(body.results.bindings)
      ? body.results.bindings
      : [];
  for (const b of bindings) {
    if (!isRecord(b) || !isRecord(b.item)) continue;
    const id = /\/(Q\d+)$/.exec(String(b.item.value ?? ""))?.[1];
    if (!id) continue;
    const had = out.get(id) ?? { mbid: null, file: null };
    const mbid = isRecord(b.mbid) ? String(b.mbid.value ?? "") : "";
    const img = isRecord(b.img) ? String(b.img.value ?? "") : "";
    out.set(id, {
      mbid: had.mbid ?? (/^[0-9a-f-]{36}$/i.test(mbid) ? mbid.toLowerCase() : null),
      file: had.file ?? fileOf(img),
    });
  }
  return out;
}

/** The query's rows as picture files by MusicBrainz id (the first each has). */
export function picturesByMbidIn(body: unknown): Map<string, string | null> {
  const out = new Map<string, string | null>();
  const bindings =
    isRecord(body) && isRecord(body.results) && Array.isArray(body.results.bindings)
      ? body.results.bindings
      : [];
  for (const b of bindings) {
    if (!isRecord(b) || !isRecord(b.mbid)) continue;
    const mbid = String(b.mbid.value ?? "").toLowerCase();
    if (!mbid || out.get(mbid)) continue;
    out.set(mbid, fileOf(isRecord(b.img) ? String(b.img.value ?? "") : ""));
  }
  return out;
}

/**
 * WHO THE RELATED ARTISTS ARE, FOR THE ARTIST TAB'S CARDS (0.18.0): each shown entry's MusicBrainz
 * id, so a touch holds the screen on one the library lacks by it, never a namesake, and its
 * picture, to stand in until the app has their own photo (decision 0013: the photo an artist's
 * answer keeps is theirs, and the cards read it first). Kept, else one query of the service for
 * all of them (fifty to a query), then one request of Commons for the pictures' own addresses
 * (commonsThumbs), so each face is one request; kept 30 days. An entry whose picture couldn't be
 * given an address this time is shown bare and asked again next time.
 */
export async function peopleOf(qids: readonly string[]): Promise<Map<string, WdPerson>> {
  const out = new Map<string, WdPerson>();
  const ask: string[] = [];
  for (const q of new Set(qids)) {
    if (!/^Q\d+$/.test(q)) continue;
    const kept = people.get(q);
    if (kept && Date.now() - kept.at < PEOPLE_STAND_MS)
      out.set(q, { mbid: kept.mbid, image: kept.image });
    else ask.push(q);
  }
  for (let i = 0; i < ask.length; i += PEOPLE_PER_ASK) {
    const batch = ask.slice(i, i + PEOPLE_PER_ASK);
    const values = batch.map((q) => `wd:${q}`).join(" ");
    const query = `SELECT ?item ?mbid ?img WHERE { VALUES ?item { ${values} } OPTIONAL { ?item wdt:P434 ?mbid } OPTIONAL { ?item wdt:P18 ?img } }`;
    const got = await getJson(
      "wikidata",
      `${WDQS}/sparql?format=json&query=${encodeURIComponent(query)}`,
    );
    if (got.kind !== "ok") continue;
    const found = peopleIn(got.body);
    const files = [...found.values()].flatMap((p) => (p.file ? [p.file] : []));
    const thumbs = files.length
      ? await commonsThumbs(files, PERSON_IMAGE_PX)
      : new Map<string, string>();
    for (const q of batch) {
      const p = found.get(q) ?? { mbid: null, file: null };
      const image = p.file ? (thumbs?.get(p.file) ?? null) : null;
      out.set(q, { mbid: p.mbid, image });
      // kept unless a picture it has couldn't be given an address (the request failed)
      if (!p.file || thumbs) people.set(q, { mbid: p.mbid, image, at: Date.now() });
    }
  }
  return out;
}

const peopleByMbid = new DiskCache<{ image: string | null; at: number }>(
  "wikidataPeopleByMbid2",
  5000,
);

/** The pictures standing in for artists known by their MusicBrainz ids (the similar artists), as
 *  peopleOf does for Wikidata's entries: kept, else one query for all of them and one request of
 *  Commons for the pictures' addresses, kept 30 days. */
export async function picturesByMbid(
  mbids: readonly string[],
): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  const ask: string[] = [];
  for (const m of new Set(mbids.map((x) => x.toLowerCase()))) {
    if (!/^[0-9a-f-]{36}$/.test(m)) continue;
    const kept = peopleByMbid.get(m);
    if (kept && Date.now() - kept.at < PEOPLE_STAND_MS) out.set(m, kept.image);
    else ask.push(m);
  }
  for (let i = 0; i < ask.length; i += PEOPLE_PER_ASK) {
    const batch = ask.slice(i, i + PEOPLE_PER_ASK);
    const values = batch.map((m) => `"${m}"`).join(" ");
    const query = `SELECT ?mbid ?img WHERE { VALUES ?mbid { ${values} } ?item wdt:P434 ?mbid . OPTIONAL { ?item wdt:P18 ?img } }`;
    const got = await getJson(
      "wikidata",
      `${WDQS}/sparql?format=json&query=${encodeURIComponent(query)}`,
    );
    if (got.kind !== "ok") continue;
    const found = picturesByMbidIn(got.body);
    const files = [...found.values()].flatMap((f) => (f ? [f] : []));
    const thumbs = files.length
      ? await commonsThumbs(files, PERSON_IMAGE_PX)
      : new Map<string, string>();
    for (const m of batch) {
      const file = found.get(m) ?? null;
      const image = file ? (thumbs?.get(file) ?? null) : null;
      out.set(m, image);
      if (!file || thumbs) peopleByMbid.set(m, { image, at: Date.now() });
    }
  }
  return out;
}
