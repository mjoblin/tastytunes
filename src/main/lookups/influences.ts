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
