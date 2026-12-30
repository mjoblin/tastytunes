import { isMbid } from "@shared/mbid";
import { wikidataIdIn, type MbRelation } from "./mb";
import { askWikidata, rowsIn } from "./wdqs";

/**
 * AN ENTRY MUSICBRAINZ DOESN'T LINK (0.20.0). An artist's or album's Wikipedia article is found by
 * the Wikidata entry MusicBrainz links; some it links none for, though Wikidata's entry names the
 * MusicBrainz id. So where the link is missing Wikidata is asked for the entry by that id, one small
 * query, for someone looking alone.
 */
const ID_OF = {
  artist: "P434",
  "release-group": "P436",
} as const;

/** The links MusicBrainz gives, with the entry's where it was missing and Wikidata has one, and
 *  whether that is settled: false when Wikidata didn't answer. Two entries naming one id say
 *  nothing. */
export async function withEntryLink<R extends MbRelation>(
  rels: readonly R[],
  kind: keyof typeof ID_OF,
  mbid: string | null | undefined,
): Promise<{ rels: Array<R | MbRelation>; settled: boolean }> {
  if (wikidataIdIn(rels) || !isMbid(mbid)) return { rels: [...rels], settled: true };
  const got = await askWikidata(
    `SELECT ?item WHERE { ?item wdt:${ID_OF[kind]} "${mbid}" } LIMIT 2`,
  );
  if (got.kind === "error") return { rels: [...rels], settled: false };
  const found = got.kind === "ok" ? rowsIn(got.body).map((said) => said("item")) : [];
  const id = found.length === 1 ? /\/(Q\d+)$/.exec(found[0])?.[1] : undefined;
  return {
    rels: id
      ? [...rels, { type: "wikidata", url: { resource: `https://www.wikidata.org/wiki/${id}` } }]
      : [...rels],
    settled: true,
  };
}
