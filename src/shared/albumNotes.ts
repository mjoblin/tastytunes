import type { AlbumInfo } from "./model";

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

/** Its label: Wikidata's when the entry names exactly one (the home label, where MusicBrainz's
 *  earliest release may carry a regional one), else MusicBrainz's. */
export function albumLabel(info: Pick<AlbumInfo, "label" | "wikidataFacts">): string | null {
  const labels = info.wikidataFacts?.labels ?? [];
  return (labels.length === 1 ? labels[0].name : null) ?? info.label;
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
