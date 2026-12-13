import type { BandMember } from "@shared/model";

/*
 * THE BAND CHART'S LAYOUT (0.18.0, Liner Notes): where each stint sits on the years, the row and
 * lane it is drawn in, and the name it is drawn under, apart from the drawing itself (BandChart).
 */

export type RoleKey = "voc" | "drm" | "bass" | "gtr" | "key" | "other";
/** The instruments, in the order that picks a member's main one, and how each reads. A bass
 *  guitar (MusicBrainz's name for most bassists' instrument) is a bass alone, never a guitar too:
 *  it had drawn a guitar stripe on their bar. */
export const ROLES: ReadonlyArray<readonly [RoleKey, RegExp, string]> = [
  ["voc", /^(lead )?vocals?$/i, "Vocals"],
  ["drm", /drum|percussion/i, "Drums"],
  ["bass", /bass/i, "Bass"],
  ["gtr", /(?<!bass )guitar|banjo|mandolin/i, "Guitar"],
  ["key", /keyboard|piano|synth|organ|mellotron/i, "Keyboards"],
];
/** A member's instruments as role keys, their main one first; background vocals aren't one. */
export function rolesOf(m: BandMember): RoleKey[] {
  const keys = ROLES.filter(([, re]) => m.roles.some((r) => re.test(r))).map(([k]) => k);
  const other = m.roles.some(
    (r) => !/background vocals/i.test(r) && !ROLES.some(([, re]) => re.test(r)),
  );
  return other ? [...keys, "other"] : keys.length ? keys : ["other"];
}

/** A stint as drawn: its member, its main instrument and up to three others (stripes), its span
 *  on the years, and the name it is drawn under. */
export interface Stint {
  m: BandMember;
  key: RoleKey;
  others: RoleKey[];
  b: number;
  e: number;
  name: string;
}

export interface Row {
  label: string;
  additional: boolean;
  /** Lanes of stints that don't overlap; a row a member has one. */
  lanes: Stint[][];
}

/** A MusicBrainz date as a fraction of years ("1998-02" is early 1998). */
export function at(date: string | null): number {
  const [y, m, d] = (date ?? "").split("-").map(Number);
  if (!y) return Number.NaN;
  return y + ((m || 1) - 1) / 12 + ((d || 1) - 1) / 365;
}
/** When a stint ends on the chart: its end (a year alone, the middle of it), today while they're
 *  in the band. */
export function until(m: BandMember, now: number): number {
  if (!m.end) return now;
  const [y, mo] = m.end.split("-").map(Number);
  return mo ? at(m.end) + 1 / 24 : y + 0.5;
}
export function yearsOf(d: Date): number {
  return d.getFullYear() + d.getMonth() / 12 + (d.getDate() - 1) / 365;
}

/** Who a stint is: the person, by their id where MusicBrainz gives one. */
const personOf = (m: BandMember): string => m.id ?? m.name;
/** Whether a date says more than its year. */
const finer = (date: string): boolean => date.includes("-");

/**
 * THE NAME A STINT IS DRAWN UNDER: the member's own, or for a person the band credits under more
 * than one name (Ghost's singer as Papa Emeritus, Papa Emeritus II and on to Cardinal Copia), the
 * one this stint is credited under, so each persona is its own row. A person credited under one
 * name alone keeps their own: MusicBrainz credits Massive Attack's Tricky under his legal name,
 * which would read worse than the name everyone knows.
 */
export function namesOf(members: readonly BandMember[]): (m: BandMember) => string {
  const names = new Map<string, Set<string>>();
  for (const m of members) {
    const k = personOf(m);
    names.set(k, (names.get(k) ?? new Set()).add(m.credit ?? m.name));
  }
  return (m) => ((names.get(personOf(m))?.size ?? 0) > 1 ? (m.credit ?? m.name) : m.name);
}

/**
 * EACH STINT'S SPAN ON THE YEARS, [b, e). A year alone is vague: a stint that ends in the year the
 * next of its run starts in (one person's stints, or one instrument's players) meets it there
 * rather than overlapping it, at the month either gives, or the middle of the year when neither
 * does. A year-only end drawn to mid-year and the next year-only start drawn from the year's
 * start overlapped by half a year, and the lanes split a run of hand-offs into two rows that
 * read as two people (Ghost's singer, six stints in turn).
 */
export function spansOf(
  members: readonly BandMember[],
  runOf: (m: BandMember) => string,
  now: number,
): Map<BandMember, { b: number; e: number }> {
  const spans = new Map(members.map((m) => [m, { b: at(m.begin), e: until(m, now) }]));
  const first = (a: BandMember, b: BandMember): boolean =>
    at(a.begin) < at(b.begin) || (at(a.begin) === at(b.begin) && until(a, now) < until(b, now));
  for (const a of members)
    for (const b of members) {
      if (a === b || !a.end || !b.begin || runOf(a) !== runOf(b) || !first(a, b)) continue;
      const year = Number(a.end.slice(0, 4));
      if (year !== Number(b.begin.slice(0, 4)) || (finer(a.end) && finer(b.begin))) continue;
      const meet = finer(a.end) ? until(a, now) : finer(b.begin) ? at(b.begin) : year + 0.5;
      const sa = spans.get(a);
      const sb = spans.get(b);
      if (sa) sa.e = meet;
      if (sb) sb.b = meet;
    }
  return spans;
}

/** A stint into a row's first lane it doesn't overlap, a new lane when it overlaps them all (one
 *  rule for both views: a member's drums and later lead vocals as well, two players of one
 *  instrument at once). */
function placeInLane(lanes: Row["lanes"], item: Stint): void {
  let lane = lanes.findIndex((ln) => ln.every((p) => item.e <= p.b || item.b >= p.e));
  if (lane < 0) lane = lanes.push([]) - 1;
  lanes[lane].push(item);
}

/** A row a member (a person's stints share it, overlapping ones in lanes), the band first; a
 *  person credited under several names a row a name, kept together where they first joined. */
export function byMember(members: readonly BandMember[], now: number): Row[] {
  const nameOf = namesOf(members);
  const spans = spansOf(members, personOf, now);
  const people = new Map<string, Map<string, Row>>();
  for (const m of members) {
    const person = `${personOf(m)}|${m.additional}`;
    const name = nameOf(m);
    const rows = people.get(person) ?? new Map<string, Row>();
    const row = rows.get(name) ?? { label: name, additional: m.additional, lanes: [] };
    const [key, ...others] = rolesOf(m);
    const span = spans.get(m) ?? { b: at(m.begin), e: until(m, now) };
    placeInLane(row.lanes, { m, key, others: others.slice(0, 3), ...span, name });
    rows.set(name, row);
    people.set(person, rows);
  }
  return [...people.values()].flatMap((rows) => [...rows.values()]);
}

/** A row an instrument, its players in turn by when they joined, overlapping ones in lanes. */
export function byInstrument(members: readonly BandMember[], now: number): Row[] {
  const nameOf = namesOf(members);
  const spans = spansOf(members, (m) => rolesOf(m)[0], now);
  const out: Row[] = [];
  for (const [key, , label] of [...ROLES, ["other", /./, "Other"] as const]) {
    const players = members.filter((m) => rolesOf(m)[0] === key);
    if (players.length === 0) continue;
    const lanes: Row["lanes"] = [];
    for (const m of players) {
      const span = spans.get(m) ?? { b: at(m.begin), e: until(m, now) };
      placeInLane(lanes, { m, key, others: [], ...span, name: nameOf(m) });
    }
    out.push({ label, additional: players.every((m) => m.additional), lanes });
  }
  return out;
}

/** A bar's tip: the name it is drawn under (a persona with the person's own after it), whether
 *  they were an additional member, their instruments, and their years. */
export function memberTip(m: BandMember, now: number, name = m.name): string {
  const years = `${m.begin?.slice(0, 4) ?? "?"}–${m.end ? m.end.slice(0, 4) : until(m, now) >= now ? "today" : "?"}`;
  const roles = m.roles.map((r) => r.replace(/\s*\(.*\)$/, "")).join(", ");
  const who = name === m.name ? name : `${name} (${m.name})`;
  return [who, m.additional ? "additional" : null, roles || null, years]
    .filter(Boolean)
    .join(" · ");
}
