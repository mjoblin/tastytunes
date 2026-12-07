import type { WdRef } from "@shared/model";
import { isRecord } from "@shared/guards";
import { DiskCache } from "./diskCache";
import { getJson } from "./mb";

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
 *  and a picture to stand in for their photo (P18, a Commons file). */
export interface WdPerson {
  mbid: string | null;
  image: string | null;
}

/** How long a person's id and picture stand before they're asked again. */
const PEOPLE_STAND_MS = 30 * 24 * 60 * 60 * 1000;
/** A card's picture: Commons serves the file at this width. */
const PERSON_IMAGE_PX = 320;
/** The most entries one query names. */
const PEOPLE_PER_ASK = 50;

const people = new DiskCache<WdPerson & { at: number }>("wikidataPeople", 5000);

/** The query's rows as people by entry id: the first MusicBrainz id and picture each has, a
 *  picture's Commons address given at a card's size. An entry the rows leave out has neither. */
export function peopleIn(body: unknown, commons: string): Map<string, WdPerson> {
  const out = new Map<string, WdPerson>();
  const bindings =
    isRecord(body) && isRecord(body.results) && Array.isArray(body.results.bindings)
      ? body.results.bindings
      : [];
  for (const b of bindings) {
    if (!isRecord(b) || !isRecord(b.item)) continue;
    const id = /\/(Q\d+)$/.exec(String(b.item.value ?? ""))?.[1];
    if (!id) continue;
    const had = out.get(id) ?? { mbid: null, image: null };
    const mbid = isRecord(b.mbid) ? String(b.mbid.value ?? "") : "";
    const img = isRecord(b.img) ? String(b.img.value ?? "") : "";
    const file = /Special:FilePath\/(.+)$/.exec(img)?.[1];
    out.set(id, {
      mbid: had.mbid ?? (/^[0-9a-f-]{36}$/i.test(mbid) ? mbid.toLowerCase() : null),
      image:
        had.image ??
        (file
          ? `${commons}/wiki/Special:FilePath/${encodeURIComponent(decodeSafely(file))}?width=${PERSON_IMAGE_PX}`
          : null),
    });
  }
  return out;
}

const decodeSafely = (s: string): string => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/**
 * WHO THE RELATED ARTISTS ARE, FOR THE ARTIST TAB'S CARDS (0.18.0): each shown entry's MusicBrainz
 * id, so a touch holds the screen on them by it and never a namesake, and its picture, to stand in
 * until the app has their own photo (decision 0013: the photo an artist's answer keeps is theirs,
 * and the cards read it first). Kept, else one query of the service for all of them (fifty to a
 * query), kept 30 days; an entry a failed query left unasked is simply bare this time.
 */
export async function peopleOf(
  qids: readonly string[],
  commons: string,
): Promise<Map<string, WdPerson>> {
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
    const found = peopleIn(got.body, commons);
    for (const q of batch) {
      const p = found.get(q) ?? { mbid: null, image: null };
      people.set(q, { ...p, at: Date.now() });
      out.set(q, p);
    }
  }
  return out;
}

const peopleByMbid = new DiskCache<{ image: string | null; at: number }>(
  "wikidataPeopleByMbid",
  5000,
);

/** The query's rows as pictures by MusicBrainz id (the first each has, at a card's size). */
export function picturesByMbidIn(body: unknown, commons: string): Map<string, string | null> {
  const out = new Map<string, string | null>();
  const bindings =
    isRecord(body) && isRecord(body.results) && Array.isArray(body.results.bindings)
      ? body.results.bindings
      : [];
  for (const b of bindings) {
    if (!isRecord(b) || !isRecord(b.mbid)) continue;
    const mbid = String(b.mbid.value ?? "").toLowerCase();
    if (!mbid || out.get(mbid)) continue;
    const img = isRecord(b.img) ? String(b.img.value ?? "") : "";
    const file = /Special:FilePath\/(.+)$/.exec(img)?.[1];
    out.set(
      mbid,
      file
        ? `${commons}/wiki/Special:FilePath/${encodeURIComponent(decodeSafely(file))}?width=${PERSON_IMAGE_PX}`
        : null,
    );
  }
  return out;
}

/** The pictures standing in for artists known by their MusicBrainz ids (the similar artists), as
 *  peopleOf does for Wikidata's entries: kept, else one query for all of them, kept 30 days. */
export async function picturesByMbid(
  mbids: readonly string[],
  commons: string,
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
    const found = picturesByMbidIn(got.body, commons);
    for (const m of batch) {
      const image = found.get(m) ?? null;
      peopleByMbid.set(m, { image, at: Date.now() });
      out.set(m, image);
    }
  }
  return out;
}
