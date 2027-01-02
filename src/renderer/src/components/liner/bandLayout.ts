import { ORDER, ROLES, rolesOf, type RoleKey } from "@shared/bandRoles";
import { FACT_SEP, type BandMember } from "@shared/model";

/*
 * THE BAND CHART'S LAYOUT (0.18.0, Liner Notes): where each member sits on the years, the row and
 * lane they are drawn in, and the name they are drawn under, apart from the drawing (BandChart).
 *
 * MusicBrainz dates each instrument apart: Arctic Monkeys' Alex Turner is lead vocals and guitar
 * from 2002, percussion to 2006, keyboard 2006 to 2009 and again from 2017. Drawn a bar a stint,
 * a person's own overlapping instruments stacked into lanes that read as a second member. So a
 * person is one bar along the years their stints cover, in the main instrument of each stretch,
 * with a thin stripe for another only where they played it (as Wikipedia draws a band's members);
 * and by instrument they are a player only of their main one. A member no one dates still has a
 * row by member, its years in words where the bar would be: a band drawn without its singer read
 * as though they had never been in it.
 */

/** A thin stripe on a bar: another instrument, its height on the bar (its row's slot), and the
 *  years it covers there. */
export interface Stripe {
  key: RoleKey;
  slot: number;
  b: number;
  e: number;
}

/** A bar as drawn: whose it is (their first stint: the id and name a link leads to), the name it
 *  is drawn under, its tip, its instrument, its years, and its stripes. */
export interface Bar {
  m: BandMember;
  name: string;
  tip: string;
  key: RoleKey;
  b: number;
  e: number;
  stripes: Stripe[];
}

export interface Row {
  label: string;
  additional: boolean;
  /** Lanes of bars that don't overlap: by member one, by instrument a lane a player at once. */
  lanes: Bar[][];
  /** Whose row it is, by member (a persona's, the person). */
  m?: BandMember;
  /** A member with no bar to draw: what is known of their years in words, and their tip. */
  undated?: { said: string; tip: string };
}

/** A MusicBrainz date as a fraction of years ("1998-02" is early 1998). */
export function at(date: string | null): number {
  const [y, m, d] = (date ?? "").split("-").map(Number);
  if (!y) return Number.NaN;
  return y + ((m || 1) - 1) / 12 + ((d || 1) - 1) / 365;
}
/** When a stint ends on the chart: a day's end, a month's middle or a year's, today while they're
 *  in the band. A day had ended half a month on, so a drummer leaving on the 7th and the next
 *  joining on the 8th overlapped and split into two lanes. */
export function until(m: BandMember, now: number): number {
  if (!m.end) return now;
  const [y, mo, d] = m.end.split("-").map(Number);
  return d ? at(m.end) + 1 / 365 : mo ? at(m.end) + 1 / 24 : y + 0.5;
}
export function yearsOf(d: Date): number {
  return d.getFullYear() + d.getMonth() / 12 + (d.getDate() - 1) / 365;
}

/**
 * THE YEARS THE CHART COVERS: from the first stint or the first album to today, for anyone not known
 * to be over, so the years since the last album show as the years between two do. A band or a
 * person who is (`ended`, artistNotes), or a band whose members have all left, stops with the last
 * of what is drawn and the year they ended, half a year of room after it. A bar that runs to today
 * and an album still to come are always inside. Null with nothing to draw: no stint dated, and
 * fewer than two albums.
 */
export function chartYears({
  lineup,
  albums,
  ended,
  now,
}: {
  lineup: readonly BandMember[];
  /** The years the albums came out. */
  albums: readonly number[];
  ended: { year: number | null } | null;
  now: number;
}): { from: number; to: number } | null {
  const dated = lineup.filter(isDated);
  if (dated.length === 0 && albums.length < 2) return null;
  const over = ended != null || (lineup.length > 0 && lineup.every((m) => m.ended));
  const last = Math.max(
    ...dated.map((m) => until(m, now)),
    ...albums.map((y) => y + 1),
    (ended?.year ?? Number.NEGATIVE_INFINITY) + 0.5,
  );
  return {
    from: Math.floor(Math.min(...dated.map((m) => at(m.begin)), ...albums)),
    to: Math.max(over && dated.every((m) => m.ended) ? Math.min(now, last + 0.5) : now, ...albums),
  };
}

/** The room a year's label takes along the bottom, with the gap after it. */
const LABEL_ROOM = 44;
/** The years marked along the bottom: every year, and a label on as many as there is room for, in
 *  steps of 1, 2, 5, 10 or 20 years (a step by the years alone named two of a ten-year run). */
export function yearTicks(
  from: number,
  to: number,
  width: number,
): Array<{ year: number; labeled: boolean }> {
  const each = width / Math.max(to - from, 1);
  const step = [1, 2, 5, 10].find((n) => n * each >= LABEL_ROOM) ?? 20;
  const out: Array<{ year: number; labeled: boolean }> = [];
  for (let year = Math.ceil(from); year <= to; year++)
    out.push({ year, labeled: year % step === 0 });
  return out;
}

/** Who a stint is: the person, by their id where MusicBrainz gives one. */
const personOf = (m: BandMember): string => m.id ?? m.name;

/** Whether a stint can be drawn: it has a beginning, and an end unless they're in the band still. */
export const isDated = (m: BandMember): boolean => !!m.begin && (!!m.end || !m.ended);

/** The members with no bar anywhere on the chart, each once by name: whoever has a dated stint is
 *  drawn by it, whatever else MusicBrainz lists of them. */
export function undrawn(members: readonly BandMember[]): BandMember[] {
  const drawn = new Set(members.filter(isDated).map(personOf));
  const seen = new Set<string>();
  return members.filter((m) => {
    if (drawn.has(personOf(m)) || seen.has(m.name)) return false;
    seen.add(m.name);
    return true;
  });
}
/** A member's years in words, where there is no bar to say them: what is known of one end of them,
 *  and that they were on tour or an additional member. */
function yearsSaid(m: BandMember): string {
  const years = m.end
    ? `until ${m.end.slice(0, 4)}`
    : m.begin
      ? `from ${m.begin.slice(0, 4)}`
      : "years unknown";
  const how = m.supporting ? "touring" : m.additional ? "additional" : null;
  return [how, years].filter(Boolean).join(", ");
}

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

/** Something on the years whose ends came from MusicBrainz dates: where it begins and ends as
 *  drawn, and the dates those came from (null where a stretch starts or stops for another reason:
 *  today, or a change of main instrument). */
interface Dated {
  b: number;
  e: number;
  from: string | null;
  to: string | null;
}

const parts = (date: string): number[] => date.split("-").map(Number);
/** Whether two dates can be the same moment: the same year, and the same month and day as far as
 *  both say. */
function samePeriod(a: string, b: string): boolean {
  const [pa, pb] = [parts(a), parts(b)];
  for (let i = 0; i < Math.min(pa.length, pb.length); i++) if (pa[i] !== pb[i]) return false;
  return true;
}

/**
 * HAND-OFFS: a stretch that ends when the next of its run begins (one person's stints, or one
 * instrument's players), as far as both dates say, meets it rather than overlapping it. A
 * year-only end is drawn to mid-year and a year-only start from the year's start, so they had
 * overlapped by half a year (a month's ends by half a month) and the lanes split a run of
 * hand-offs into two rows that read as two people (Ghost's singer, six stints in turn). They meet
 * at the finer begin (a begin is drawn from its period's start), else at the end as drawn; a
 * stretch the meeting would leave without length is left as it is.
 */
function meetHandOffs<T extends Dated>(items: readonly T[], runOf: (t: T) => string): void {
  for (const a of items)
    for (const b of items) {
      if (a === b || !a.to || !b.from || runOf(a) !== runOf(b)) continue;
      if (!(a.b < b.b || (a.b === b.b && a.e < b.e)) || !samePeriod(a.to, b.from)) continue;
      const meet = parts(b.from).length > parts(a.to).length ? at(b.from) : a.e;
      if (meet <= a.b || meet >= b.e) continue;
      a.e = meet;
      b.b = meet;
    }
}

/** A stint on the years. */
type Span = Dated & { m: BandMember };
/** A stretch of a person's years with the same instruments: the main one first. */
type Piece = Dated & { roles: RoleKey[] };

/** One row's stints: a person, or a person under one of their names. */
interface Track {
  name: string;
  spans: Span[];
  pieces: Piece[];
  tip: string;
}

/** A track's years cut where any stint starts or stops, each stretch with every instrument
 *  played in it, neighbors with the same instruments joined. */
function piecesOf(spans: readonly Span[]): Piece[] {
  const points = [...new Set(spans.flatMap((s) => [s.b, s.e]))]
    .filter(Number.isFinite)
    .sort((x, y) => x - y);
  const out: Piece[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const [p, q] = [points[i], points[i + 1]];
    const on = spans.filter((s) => s.b <= p && s.e >= q);
    if (on.length === 0) continue;
    const roles = rolesOf({ roles: on.flatMap((s) => s.m.roles) });
    const from = spans.find((s) => s.b === p)?.from ?? null;
    const to = spans.find((s) => s.e === q)?.to ?? null;
    const last = out.at(-1);
    if (last && last.e === p && last.roles.join() === roles.join()) {
      last.e = q;
      last.to = to;
    } else out.push({ b: p, e: q, from, to, roles });
  }
  return out;
}

/** Every row's track, a person's together where they first joined, their names in turn. */
function tracksOf(members: readonly BandMember[], now: number): Track[] {
  const nameOf = namesOf(members);
  const spans: Span[] = members.map((m) => ({
    m,
    b: at(m.begin),
    e: until(m, now),
    from: m.begin,
    to: m.end,
  }));
  meetHandOffs(spans, (s) => personOf(s.m));
  const people = new Map<string, Map<string, Span[]>>();
  for (const s of spans) {
    const person = `${personOf(s.m)}|${s.m.additional}`;
    const names = people.get(person) ?? new Map<string, Span[]>();
    const name = nameOf(s.m);
    names.set(name, [...(names.get(name) ?? []), s]);
    people.set(person, names);
  }
  return [...people.values()].flatMap((names) =>
    [...names].map(([name, own]) => ({
      name,
      spans: own,
      pieces: piecesOf(own),
      tip: memberTip(
        own.map((s) => s.m),
        now,
        name,
      ),
    })),
  );
}

/** A track's stretches joined where they touch and share what `keyOf` says (their main
 *  instrument), each with the stretches it was made of. */
function runsOf(
  pieces: readonly Piece[],
  keyOf: (p: Piece) => RoleKey | null,
): Array<{ key: RoleKey; of: Piece[] }> {
  const out: Array<{ key: RoleKey; of: Piece[] }> = [];
  for (const p of pieces) {
    const key = keyOf(p);
    if (!key) continue;
    const last = out.at(-1);
    if (last && last.key === key && last.of[last.of.length - 1].e === p.b) last.of.push(p);
    else out.push({ key, of: [p] });
  }
  return out;
}

/** How far apart two moments on the years may be and still be one (a day's end and the next
 *  day's start, summed apart). */
const SAME = 1e-9;
/** A bar first in its lane it doesn't overlap, a new lane when it overlaps them all. */
function placeInLane(lanes: Row["lanes"], item: Bar): void {
  let lane = lanes.findIndex((ln) => ln.every((p) => item.e <= p.b + SAME || item.b >= p.e - SAME));
  if (lane < 0) lane = lanes.push([]) - 1;
  lanes[lane].push(item);
}

/** A row a member, one bar along their years in each stretch's main instrument, thin stripes for
 *  the others where they played them (a row's instruments each at one height, three at most);
 *  a person credited under several names a row a name, kept together where they first joined. */
export function byMember(members: readonly BandMember[], now: number): Row[] {
  const rows = tracksOf(members.filter(isDated), now).map((t): Row => {
    const m = t.spans[0].m;
    const striped = new Set(t.pieces.flatMap((p) => p.roles.slice(1)));
    const slots = ORDER.filter((k) => striped.has(k)).slice(0, 3);
    const bars = runsOf(t.pieces, (p) => p.roles[0]).map(({ key, of }): Bar => {
      const stripes: Stripe[] = [];
      for (const [slot, k] of slots.entries())
        for (const run of runsOf(of, (p) => (p.roles.slice(1).includes(k) ? k : null)))
          stripes.push({ key: k, slot, b: run.of[0].b, e: run.of[run.of.length - 1].e });
      return { m, name: t.name, tip: t.tip, key, b: of[0].b, e: of[of.length - 1].e, stripes };
    });
    return { label: t.name, additional: m.additional, lanes: [bars], m };
  });
  // the members no one dates, the band's after the band and the rest last
  const others = undrawn(members).map((m): Row => ({
    label: m.name,
    additional: m.additional,
    lanes: [[]],
    m,
    undated: { said: yearsSaid(m), tip: memberTip([m], now) },
  }));
  const all = [...rows, ...others];
  return [...all.filter((r) => !r.additional), ...all.filter((r) => r.additional)];
}

/** A row an instrument, a bar a player along the years it was their main one, players at once in
 *  lanes, and players handing over in a year meeting where they do. */
export function byInstrument(members: readonly BandMember[], now: number): Row[] {
  const tracks = tracksOf(members.filter(isDated), now);
  const out: Row[] = [];
  for (const [key, , label] of [...ROLES, ["other", /./, "Other"] as const]) {
    const bars = tracks.flatMap((t) =>
      runsOf(t.pieces, (p) => (p.roles[0] === key ? key : null)).map(({ of }) => ({
        m: t.spans[0].m,
        name: t.name,
        tip: t.tip,
        key,
        b: of[0].b,
        e: of[of.length - 1].e,
        stripes: [],
        from: of[0].from,
        to: of[of.length - 1].to,
      })),
    );
    if (bars.length === 0) continue;
    meetHandOffs(bars, () => key);
    const lanes: Row["lanes"] = [];
    for (const bar of [...bars].sort((x, y) => x.b - y.b)) placeInLane(lanes, bar);
    out.push({ label, additional: bars.every((b) => b.m.additional), lanes });
  }
  return out;
}

/** How high an instrument named in words ranks: the main-instrument order, background vocals
 *  last. */
function rank(role: string): number {
  if (/background vocals/i.test(role)) return ORDER.length;
  const i = ROLES.findIndex(([, re]) => re.test(role));
  return i < 0 ? ORDER.length - 1 : i;
}

/** A member's tip: the name they are drawn under (a persona with the person's own after it),
 *  whether they were on tour (a supporting musician) or an additional member, and their
 *  instruments with their years, one span for
 *  all where they share it ("lead vocals, guitar · 2006–today"), else each group with its own
 *  ("lead vocals, guitar 2002–today · keyboard 2006–2009, 2017–today"). */
export function memberTip(stints: readonly BandMember[], now: number, name?: string): string {
  const m = stints[0];
  if (!m) return name ?? "";
  const span = (s: BandMember): string => {
    if (!isDated(s)) return yearsSaid({ ...s, additional: false, supporting: false });
    const from = s.begin?.slice(0, 4) ?? "?";
    const to = s.end ? s.end.slice(0, 4) : until(s, now) >= now ? "today" : "?";
    // a stint within one year is that year ("2001")
    return from === to ? from : `${from}–${to}`;
  };
  const years = new Map<string, string[]>();
  for (const s of stints) {
    const roles = s.roles.map((r) => r.replace(/\s*\(.*\)$/, ""));
    for (const r of roles.length ? roles : [""]) {
      const seen = years.get(r) ?? [];
      if (!seen.includes(span(s))) seen.push(span(s));
      years.set(r, seen);
    }
  }
  const groups = new Map<string, string[]>();
  for (const r of [...years.keys()].sort((a, b) => rank(a) - rank(b))) {
    const k = (years.get(r) ?? []).join(", ");
    groups.set(k, [...(groups.get(k) ?? []), r].filter(Boolean));
  }
  const shown = name ?? m.name;
  const who = shown === m.name ? shown : `${shown} (${m.name})`;
  const head = [who, m.supporting ? "touring" : m.additional ? "additional" : null];
  const all = [...groups];
  const said =
    all.length === 1
      ? [all[0][1].join(", ") || null, all[0][0]]
      : all.map(([span, roles]) => [roles.join(", "), span].filter(Boolean).join(" "));
  return [...head, ...said].filter(Boolean).join(FACT_SEP);
}
