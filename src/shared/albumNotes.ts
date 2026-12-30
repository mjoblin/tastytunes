import type { AlbumInfo } from "./model";
import { nameKey } from "./keys";

/**
 * AN ALBUM'S KIND, LABEL AND NEIGHBORS (0.17.0-rc.5). Pure, shared by the Album tab and the export.
 */

/** Its kind as the facts line says it: "Live" or "Compilation" from MusicBrainz's secondary types
 *  (a best-of read "Album" before), else its primary type. */
export function albumKind(info: Pick<AlbumInfo, "type" | "secondaryTypes">): string | null {
  const secondary = info.secondaryTypes ?? [];
  if (secondary.includes("Live")) return "Live";
  if (secondary.includes("Compilation")) return "Compilation";
  return info.type;
}

/** A label's name as two sources spell it: "Merge" is "Merge Records". */
const labelKey = (name: string): string =>
  nameKey(name).replace(/\s+(?:records|recordings|music)$/, "");

/** Its label. Wikidata's, when the entry names exactly one: the home label, unless it is a
 *  country's arm or a reissue's, so where MusicBrainz's releases of the album's first year name
 *  others instead, the one most of them name (two at least: one alone may be any country's). Else
 *  MusicBrainz's. */
export function albumLabel(
  info: Pick<AlbumInfo, "label" | "yearLabels" | "wikidataFacts">,
): string | null {
  const entrys = info.wikidataFacts?.labels ?? [];
  const theirs = entrys.length === 1 ? entrys[0].name : null;
  if (!theirs) return info.label;
  const named = info.yearLabels ?? [];
  const backed = named.some((l) => labelKey(l.name) === labelKey(theirs));
  return !backed && named[0]?.releases > 1 ? named[0].name : theirs;
}

/** The albums before and after it in the artist's run, by name, when Wikidata knows them. */
export function albumNeighbors(info: Pick<AlbumInfo, "wikidataFacts">): {
  before: string | null;
  after: string | null;
} {
  return {
    before: info.wikidataFacts?.follows?.name ?? null,
    after: info.wikidataFacts?.followedBy?.name ?? null,
  };
}
