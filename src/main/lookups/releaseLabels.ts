/**
 * THE LABELS MUSICBRAINZ NAMES (0.20.0). A release put out without one names a stand-in for it, read
 * here as no label.
 */
import type { YearLabel } from "@shared/model";
import { yearOf } from "@shared/dates";

const NO_LABEL = "[no label]";

/** What of a release its labels are read from. */
export interface MbLabeled {
  date?: string | null;
  status?: string | null;
  "label-info"?: ReadonlyArray<{ label?: { name?: string } | null }> | null;
}

/** The labels a release names, each once, in its order. */
export function labelsOf(r: Pick<MbLabeled, "label-info">): string[] {
  const names = (r["label-info"] ?? []).flatMap((l) => l.label?.name ?? []);
  return [...new Set(names)].filter((n) => n !== NO_LABEL);
}

/**
 * AN ALBUM'S LABELS, from all its releases: those its first year's official releases name, the most
 * named first. The earliest release alone gave whichever country's arm was first into the shops
 * ("Warner Music México" for a Warner Bros. album). Of two named as often, first the one more of its
 * releases name in all, then the one named first.
 */
export function yearLabelsIn(releases: readonly MbLabeled[]): YearLabel[] {
  const official = releases.filter((r) => !r.status || r.status === "Official");
  const all = official.length ? official : releases;
  const dated = all.filter((r) => r.date).sort((a, b) => (a.date! < b.date! ? -1 : 1));
  const year = yearOf(dated[0]?.date);
  const first = year == null ? all : dated.filter((r) => yearOf(r.date) === year);
  const naming = (list: readonly MbLabeled[], name: string): number =>
    list.filter((r) => labelsOf(r).includes(name)).length;
  return [...new Set(first.flatMap(labelsOf))]
    .map((name) => ({ name, releases: naming(first, name), ever: naming(all, name) }))
    .sort((a, b) => b.releases - a.releases || b.ever - a.ever)
    .map(({ name, releases }) => ({ name, releases }));
}
