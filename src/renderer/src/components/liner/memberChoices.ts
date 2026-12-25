import type { BandMember, MemberBands } from "@shared/model";
import { listed } from "@shared/listed";
import { at, until } from "./bandLayout";

/*
 * ONE MEMBER'S OTHER BANDS (0.19.0, Liner Notes' Artist tab): the members a band's section offers to
 * show alone, and what it shows for the one chosen, apart from the drawing (MemberBands).
 */

type Bands = MemberBands["bands"];

export interface MemberChoice {
  name: string;
  /** How many other bands they are or were in. */
  bands: number;
}

/** How long someone was in the band, in years: the time their stints cover, one instrument's years
 *  alongside another's counted once, and none for a stint with no beginning. */
function yearsIn(stints: readonly BandMember[], now: number): number {
  const spans = stints
    .map((m) => ({ b: at(m.begin), e: m.end || !m.ended ? until(m, now) : Number.NaN }))
    .filter((s) => s.e > s.b)
    .sort((x, y) => x.b - y.b);
  let years = 0;
  let to = -Infinity;
  for (const s of spans) {
    years += Math.max(0, s.e - Math.max(s.b, to));
    to = Math.max(to, s.e);
  }
  return years;
}

/** The members with other bands, whoever was in this one longest first, so the names most people
 *  know lead; those alike (or undated) in the lineup's own order. */
export function memberChoices(
  bands: Bands,
  lineup: readonly BandMember[],
  now: number,
): MemberChoice[] {
  const counts = new Map<string, number>();
  for (const b of bands)
    for (const name of new Set(b.members)) counts.set(name, (counts.get(name) ?? 0) + 1);
  const place = (name: string): number => lineup.findIndex((m) => m.name === name);
  return [...counts]
    .map(([name, n]) => ({
      name,
      bands: n,
      years: yearsIn(
        lineup.filter((m) => m.name === name && !m.additional),
        now,
      ),
      place: place(name),
    }))
    .sort((a, b) => b.years - a.years || a.place - b.place)
    .map(({ name, bands: n }) => ({ name, bands: n }));
}

/** The bands to show, each with its line: everyone's, saying whose, or one member's, saying who
 *  else from this band was in it too. */
export function bandsOfMember(
  bands: Bands,
  member: string | null,
): Array<Bands[number] & { line?: string }> {
  return bands
    .filter((b) => member == null || b.members.includes(member))
    .map((b) => {
      const names = [...new Set(b.members)].filter((n) => n !== member);
      if (names.length === 0) return b;
      return { ...b, line: member == null ? listed(names) : `with ${listed(names)}` };
    });
}
