import type { ReleaseChoice, ReleaseListing } from "@shared/model";
import { FACT_SEP } from "@/lib/mediaFacts";
import { fmtCount } from "@/lib/format";

/**
 * A RELEASE'S FACTS AS THE CHOOSER LISTS THEM (0.18.0, Liner Notes step 1): what tells one pressing
 * of an album from another, in a collector's order. The first line is when, where, on what and
 * how many tracks ("2000 · Europe · CD · 18 tracks"); the second the label and its catalog number,
 * and MusicBrainz's note on the release when it has one ("Parlophone · 7243 5 29871 2 2 ·
 * remastered").
 */

/** MusicBrainz's own region codes, which no region list names. */
const REGIONS: Record<string, string | null> = { XE: "Europe", XW: "Worldwide", XU: null };

let regions: Intl.DisplayNames | null = null;

/** A release's country by its name ("United Kingdom"), or null when it names none. */
export function countryName(code: string | null): string | null {
  if (!code) return null;
  if (code in REGIONS) return REGIONS[code];
  try {
    regions ??= new Intl.DisplayNames(["en"], { type: "region" });
    return regions.of(code) ?? code;
  } catch {
    return code;
  }
}

/** A release's media as collectors write them: "CD", "2×CD", "CD and DVD-Video". */
export function formatsOf(formats: readonly string[]): string | null {
  const counts = new Map<string, number>();
  for (const f of formats) counts.set(f, (counts.get(f) ?? 0) + 1);
  const parts = [...counts].map(([f, n]) => (n > 1 ? `${n}×${f}` : f));
  if (parts.length === 0) return null;
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/** A track count with its unit: "1 track", "18 tracks". */
export const trackCount = (n: number): string => `${fmtCount(n)} ${n === 1 ? "track" : "tracks"}`;

/** The release's first line: its year, country, media and track count. */
export function releaseLine(c: ReleaseChoice): string {
  return [
    c.date?.slice(0, 4) ?? null,
    countryName(c.country),
    formatsOf(c.formats),
    c.tracks != null ? trackCount(c.tracks) : null,
  ]
    .filter((p): p is string => !!p)
    .join(FACT_SEP);
}

/** The release's second line: its label, catalog number and MusicBrainz's note; null with none. */
export function releaseLabelLine(c: ReleaseChoice): string | null {
  const parts = [c.label, c.catalog, c.note].filter((p): p is string => !!p);
  return parts.length ? parts.join(FACT_SEP) : null;
}

/** The release chooser's list on screen: being asked for, what came back, or no answer at all. */
export type ListingShown =
  { kind: "loading" } | ({ kind: "ready" } & ReleaseListing) | { kind: "unreachable" };

/** The list after Refresh list: what came back, else the one on screen, no longer sure to be
 *  whole. */
export function refreshedListing(had: ListingShown, got: ReleaseListing | null): ListingShown {
  if (got) return { kind: "ready", ...got };
  return had.kind === "ready" ? { ...had, whole: false } : { kind: "unreachable" };
}
