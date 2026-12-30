import { isRecord } from "@shared/guards";
import { getJson, type Fetched } from "./mb";

/** WIKIDATA'S QUERY SERVICE, where what no one entry holds is asked: the second version's address,
 *  since the first (query.wikidata.org) is served through June 2027 and less well from February
 *  (wikidata.org, Wikidata:SPARQL_query_service/WDQS_backend_update). */
const WDQS = process.env["TASTYTUNES_WDQS_URL"] ?? "https://query-next.wikidata.org";

export const askWikidata = (query: string): Promise<Fetched> =>
  getJson("wikidata", `${WDQS}/sparql?format=json&query=${encodeURIComponent(query)}`);

/** An answer's rows, each its variables' words ("" for one a row leaves out). */
export function rowsIn(body: unknown): Array<(variable: string) => string> {
  const rows =
    isRecord(body) && isRecord(body.results) && Array.isArray(body.results.bindings)
      ? (body.results.bindings as unknown[])
      : [];
  return rows.filter(isRecord).map((row) => (variable) => {
    const v = row[variable];
    return isRecord(v) && typeof v.value === "string" ? v.value : "";
  });
}
