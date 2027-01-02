import type { ArtistInfo, BandMember, MbArtistFacts } from "@shared/model";
import { artistNotes } from "@shared/artistNotes";
import { ORDER, rolesOf } from "@shared/bandRoles";
import { plainKey } from "@shared/keys";
import {
  articleBand,
  bareName,
  namesOf,
  wikidataBand,
  yearOf,
  type ArticlePerson,
  type BandPerson,
  type Years,
} from "./bandSources";
import { articleTitleOf } from "./mb";

/**
 * A BAND DRAWN WHOLE (0.20.0, the Liner Notes band chart). MusicBrainz lists many a member without
 * saying when they joined or what they play, has some still in a band they left, and now and then
 * leaves one out: Crowded House's singer and bassist have no years there, its keyboardist since 2020
 * no membership at all, Blur's four no years and no instruments, and a guitarist who left James in
 * 2015 is in it today. The band's Wikipedia article usually says, and Wikidata often does, so both
 * are asked (lookups/bandSources) and fill the lineup in, the article first: its list is the fuller
 * and better kept of the two.
 *
 * MusicBrainz's own years and instruments stand; the others only fill what it leaves open (fillLineup,
 * rolesFilled). The kept artist answer stays as MusicBrainz gave it; the filling is done as the
 * answer is handed out.
 */

/** How long someone looking waits for the two: past it the lineup is shown with what has come, the
 *  rest kept for the next look. */
const WAIT_MS = 2_000;

/** The band by when they joined (undated last), additional members and touring players after. */
export const byJoining = (a: BandMember, b: BandMember): number =>
  Number(a.additional) - Number(b.additional) ||
  (a.begin ?? "9999").localeCompare(b.begin ?? "9999") ||
  a.name.localeCompare(b.name);

/** Someone another source says was in the band, as the filling takes them: under the lineup's own
 *  name and id where they are in it. */
export interface Said {
  name: string;
  mbids: string[];
  years: Years[];
  /** What they play, the main one first; empty when it doesn't say, or can't say which is. */
  roles: string[];
  /** Sure enough of who they are, and that they were a member, to join a lineup without them. */
  joins: boolean;
  /** They have left, by a source that says so of each of their stints. */
  left: boolean;
  /** Since when they are in it now, by a source that says they are. */
  since: string | null;
}

/** Wikidata's people. Their instruments are in no order, so they are taken only where all are of one
 *  kind (a singer who also plays the piano may be either in the band); they join a lineup when the
 *  band's own entry lists them, MusicBrainz knows them by id, and they play. */
export function wikidataSays(people: readonly BandPerson[]): Said[] {
  return people.flatMap((p) => {
    if (!p.name) return [];
    const roles = p.instruments.map((i) => (i === "voice" ? "vocals" : i));
    const kinds = new Set(roles.flatMap((r) => rolesOf({ roles: [r] })));
    return [
      {
        name: p.name,
        mbids: p.mbids,
        years: p.years,
        roles: kinds.size === 1 ? roles.slice(0, 2) : [],
        joins: p.listed && p.plays && p.mbids.length > 0 && p.years.length > 0,
        // an entry with no end more often has none written down
        left: false,
        since: null,
      },
    ];
  });
}

const idOf = (m: BandMember): string => m.id ?? m.name;
/** Two spellings of one person's name in one band: the surname and the first name's initial
 *  ("Dave Barraclough", "David Barraclough"), or a first name alone ("Elroy", "Elroy Finn"). */
function alike(a: string, b: string): boolean {
  const [x, y] = [plainKey(a).split(" "), plainKey(b).split(" ")];
  if (x.length === 1 || y.length === 1) return x[0] === y[0];
  return x.at(-1) === y.at(-1) && x[0][0] === y[0][0];
}

/** Which of the lineup each of the article's people is: by MusicBrainz id, else by a name either
 *  gives them, else by a name spelled a little differently, where that can be only one person. */
export function whoIsWho(
  lineup: readonly BandMember[],
  article: readonly ArticlePerson[],
): Map<ArticlePerson, BandMember> {
  const out = new Map<ArticlePerson, BandMember>();
  const taken = new Set<string>();
  const each = (same: (p: ArticlePerson, m: BandMember) => boolean, once = false): void => {
    const left = article.filter((p) => !out.has(p));
    const open = lineup.filter((m) => !taken.has(idOf(m)));
    for (const p of left) {
      const theirs = open.filter((m) => same(p, m));
      if (!theirs.length || taken.has(idOf(theirs[0]))) continue;
      if (
        once &&
        (new Set(theirs.map(idOf)).size > 1 || left.some((o) => o !== p && same(o, theirs[0])))
      )
        continue;
      out.set(p, theirs[0]);
      taken.add(idOf(theirs[0]));
    }
  };
  each((p, m) => m.id != null && p.mbids.includes(m.id));
  each((p, m) => {
    const names = namesOf(p);
    return names.has(bareName(m.name)) || (m.credit != null && names.has(bareName(m.credit)));
  });
  each((p, m) => [p.name, ...p.aliases].some((n) => alike(n, m.name)), true);
  return out;
}

/** An article's instruments with none that the chart would draw as their main one over the first it
 *  names: "keyboards, electronic percussion" is a keyboardist, never a drummer. A lead voice stays
 *  wherever it stands, unless it was only for some of their years. */
function mainFirst(p: ArticlePerson): string[] {
  const rank = (role: string): number => ORDER.indexOf(rolesOf({ roles: [role] })[0]);
  const back = (role: string): boolean => /background vocals/.test(role);
  const main = p.roles.find((r) => !back(r));
  if (!main) return p.roles;
  const sings = p.stints.every((s) => s.roles.includes("lead vocals"));
  return p.roles
    .filter((r) => back(r) || (r === "lead vocals" && sings) || rank(r) >= rank(main))
    .slice(0, 5);
}

/** Years that touch or overlap as one stretch: an article dates each instrument apart ("lead vocals
 *  (2014–present), bass (2025–present)"). */
function whole(years: readonly Years[]): Years[] {
  const out: Years[] = [];
  for (const y of years) {
    const last = out.at(-1);
    if (last && (last.end == null || last.end >= y.begin)) {
      if (last.end != null && (y.end == null || y.end > last.end)) last.end = y.end;
    } else out.push({ begin: y.begin, end: y.end });
  }
  return out;
}

/** The article's people. Someone it adds is sure by the MusicBrainz id their own article leads to;
 *  one named in plain words, only when everyone MusicBrainz lists is accounted for by someone else
 *  there, so no one stands twice under two names. Without years they join only a list that dates no
 *  one: in one that dates the rest, they are beside the band. */
export function articleSays(
  article: readonly ArticlePerson[],
  lineup: readonly BandMember[],
  people: readonly BandPerson[] = [],
): Said[] {
  const known = whoIsWho(lineup, article);
  const found = new Set([...known.values()].map(idOf));
  const allFound = lineup.every((m) => m.additional || found.has(idOf(m)));
  const undated = article.every((p) => p.stints.length === 0);
  return article.map((p) => {
    const m = known.get(p);
    const mbids = m?.id ? [m.id] : p.mbids;
    // the article dates by the year: Wikidata's day or month of that same year is finer
    const dates = people
      .filter((o) => o.mbids.some((id) => mbids.includes(id)))
      .flatMap((o) => o.years);
    const finer = (year: string, of: "begin" | "end"): string =>
      dates.map((y) => y[of]).find((d) => d?.startsWith(`${year}-`)) ?? year;
    const years = whole(p.stints).map((s) => ({
      begin: finer(s.begin, "begin"),
      end: s.end && finer(s.end, "end"),
    }));
    const now = years.at(-1);
    return {
      name: m?.name ?? p.name,
      mbids,
      years,
      roles: mainFirst(p),
      // "A group of nameless ghouls" is no one
      joins:
        !/^an? /i.test(p.name) && (mbids.length > 0 || allFound) && (years.length > 0 || undated),
      left: p.current !== true && years.length > 0 && years.every((y) => y.end),
      since: p.current !== false && now && !now.end ? now.begin : null,
    };
  });
}

const isTheirs = (p: Said, m: BandMember): boolean =>
  p.mbids.length && m.id ? p.mbids.includes(m.id) : bareName(p.name) === bareName(m.name);

/**
 * A LINEUP WITH ITS OPEN YEARS FILLED. A stint MusicBrainz dates stands as it is, but one it has
 * still going, of someone the other source says has left, ends when that says, with any break it
 * gives. One that ended but has no beginning takes the last beginning before that end; one that
 * began and ended, no one says when, takes the first end after it began; one with no dates at all is
 * each of the person's stints that no dated one already tells. Someone MusicBrainz has leave, who the
 * other source says came back and is in it now, is in it again since then. Someone only the other
 * source lists joins the lineup (`joins`). A stint filled without an end closes with a band that is over (`bandEnd`).
 */
export function fillLineup(
  lineup: readonly BandMember[],
  said: readonly Said[],
  bandEnd: string | null = null,
): BandMember[] {
  const dated = (m: BandMember, y: Years): BandMember => {
    const end = y.end ?? bandEnd;
    return { ...m, begin: y.begin, end, ended: end != null };
  };
  const out = lineup.flatMap((m): BandMember[] => {
    if (m.supporting || (m.begin && m.end)) return [m];
    const them = said.find((p) => isTheirs(p, m));
    const theirs = them?.years ?? [];
    if (m.end) {
      const [last] = theirs.filter((y) => yearOf(y.begin) <= yearOf(m.end as string)).slice(-1);
      return [last ? { ...m, begin: last.begin } : m];
    }
    if (m.begin) {
      const from = theirs.filter((y) => y.end && yearOf(y.end) >= yearOf(m.begin as string));
      if (m.ended) return [from.length ? { ...m, end: from[0].end } : m];
      if (!them?.left || !from.length) return [m];
      return from.map((y, i) => dated(m, i === 0 ? { ...y, begin: m.begin as string } : y));
    }
    const told = new Set(
      lineup.flatMap((o) => (idOf(o) === idOf(m) && o.begin ? [yearOf(o.begin)] : [])),
    );
    const open = theirs.filter((y) => !told.has(yearOf(y.begin)) && (y.end || !m.ended));
    return open.length ? open.map((y) => dated(m, y)) : [m];
  });
  for (const p of said) {
    const own = lineup.filter((m) => !m.supporting && isTheirs(p, m));
    const last = own.map((m) => (m.ended && m.end ? yearOf(m.end) : Infinity));
    if (p.since && last.length && yearOf(p.since) >= Math.max(...last))
      out.push(dated(own[own.length - 1], { begin: p.since, end: null }));
    if (!p.joins) continue;
    if (lineup.some((m) => isTheirs(p, m) || bareName(m.name) === bareName(p.name))) continue;
    const who: BandMember = {
      name: p.name,
      id: p.mbids[0] ?? null,
      begin: null,
      end: null,
      ended: false,
      roles: [],
      additional: false,
      credit: null,
      supporting: false,
    };
    if (p.years.length) out.push(...p.years.map((y) => dated(who, y)));
    else out.push(who);
  }
  return out.sort(byJoining);
}

/** A lineup with what each member plays, for anyone MusicBrainz says nothing of; a stint it says
 *  nothing of, of someone it does elsewhere, has what they play there. */
export function rolesFilled(lineup: readonly BandMember[], said: readonly Said[]): BandMember[] {
  return lineup.map((m) => {
    if (m.roles.length) return m;
    const own = lineup.find((o) => o.roles.length && idOf(o) === idOf(m));
    const roles = (own ?? said.find((p) => p.roles.length && isTheirs(p, m)))?.roles;
    return roles ? { ...m, roles: [...roles] } : m;
  });
}

/** A lineup whose bars end with the band: a stint still going when it ended closes there. One that
 *  began after (a reunion its dates leave out) stands. */
export const closedWith = (lineup: readonly BandMember[], bandEnd: string | null): BandMember[] =>
  lineup.map((m) =>
    bandEnd && m.begin && !m.ended && !m.end && yearOf(m.begin) <= yearOf(bandEnd)
      ? { ...m, end: bandEnd, ended: true }
      : m,
  );

/** When a band ended, as its facts line shows it: MusicBrainz's date where it is that year's, which
 *  can say the month and the day. */
export function shownEnd(info: ArtistInfo): string | null {
  const year = artistNotes(info).dissolved;
  const end = info.musicbrainzFacts?.end ?? null;
  return year == null ? null : end && yearOf(end) === year ? end : String(year);
}

/** A band's facts with its lineup filled, and its current members with it: anyone the other sources
 *  add who is in it still, without anyone they say has left. A band whose members have all left
 *  keeps its members as they were. */
export function factsFilled(
  facts: MbArtistFacts,
  people: readonly BandPerson[],
  article: readonly ArticlePerson[],
  bandEnd: string | null,
): MbArtistFacts {
  const had = facts.lineup ?? [];
  const first = articleSays(article, had, people);
  const second = wikidataSays(people);
  const filled = fillLineup(fillLineup(had, first, bandEnd), second, bandEnd);
  const lineup = closedWith(rolesFilled(rolesFilled(filled, first), second), bandEnd).sort(
    byJoining,
  );
  const band = lineup.filter((m) => !m.supporting);
  const current = new Set(band.filter((m) => !m.ended).map((m) => m.name));
  if (current.size === 0) return { ...facts, lineup };
  const known = new Set(had.map((m) => m.name));
  return {
    ...facts,
    lineup,
    members: [
      ...facts.members.filter((n) => current.has(n) || !known.has(n)),
      ...[...current].filter((n) => !facts.members.includes(n)),
    ],
  };
}

/** An artist's answer with a band's lineup filled, for someone looking: anyone but a band as it is.
 *  The wait has a ceiling (WAIT_MS), whatever has come by then used. */
export async function withBandLineup(info: ArtistInfo, force = false): Promise<ArtistInfo> {
  const facts = info.musicbrainzFacts;
  if (facts?.kind !== "group" || !facts.lineup) return info;
  const late = new Promise<null>((resolve) => setTimeout(() => resolve(null), WAIT_MS));
  const title = articleTitleOf(info.wikipediaUrl);
  const [people, article] = await Promise.all([
    /^Q\d+$/.test(info.wikidata ?? "")
      ? Promise.race([wikidataBand(info.wikidata as string, force), late])
      : null,
    title ? Promise.race([articleBand(title, force), late]) : null,
  ]);
  return {
    ...info,
    musicbrainzFacts: factsFilled(facts, people ?? [], article ?? [], shownEnd(info)),
  };
}
