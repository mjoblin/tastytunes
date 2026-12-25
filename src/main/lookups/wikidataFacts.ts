import type { AlbumFacts, ArtistFacts, SongFacts, SongVideo, WdDate, WdRef } from "@shared/model";

/**
 * ONE READER FOR A WIKIDATA ENTRY'S FACTS (0.17.0-rc.5). The lookups download an entry whole
 * (Special:EntityData) to find its Wikipedia article; this reads the rest of what it says into a
 * small record per kind, an artist's, an album's or a song's, every field null (a list empty)
 * when the entry doesn't say. No network: it reads an answer already in hand.
 *
 * It reads what Wikidata marks: a deprecated statement is left out, a preferred one wins over the
 * rest, a statement with no value ("unknown", "none") is no fact, and a date is read only to the
 * precision it has (a year alone is not January 1). A linked entry (a member, a place) arrives as
 * an id; its name is asked for only when someone looks (wikidata.ts).
 */

interface Snak {
  snaktype?: string;
  datavalue?: { value?: unknown };
}
interface Statement {
  mainsnak?: Snak;
  rank?: string;
  qualifiers?: Record<string, Snak[] | undefined>;
}
type LabelMap = Record<string, { value?: string } | undefined>;
/** An entry as Special:EntityData answers it, the parts read here. */
export interface WdEntity {
  id?: string;
  labels?: LabelMap;
  claims?: Record<string, Statement[] | undefined>;
  sitelinks?: Record<string, { title?: string } | undefined>;
}

/** The entry an EntityData answer holds for an id: an id that was merged into another answers
 *  under the other's id, so a lone entry is taken whatever its key. */
export function entityIn(body: unknown, qid: string): WdEntity | null {
  const all = (body as { entities?: Record<string, WdEntity | undefined> } | null)?.entities;
  if (!all) return null;
  const own = all[qid];
  if (own) return own;
  const only = Object.values(all);
  return only.length === 1 ? (only[0] ?? null) : null;
}

/** The title of an entry's English Wikipedia article, or null. */
export const enwikiTitleOf = (e: WdEntity): string | null => e.sitelinks?.enwiki?.title ?? null;

/** An entry's name as an English reader sees it: its English label, else the label every
 *  language shares ("mul", where Wikidata now keeps many people's names). */
export function nameOf(labels: LabelMap | undefined): string | null {
  const v = labels?.["en"]?.value ?? labels?.["mul"]?.value;
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

/** The statements that count for a property: valued, not deprecated, the preferred ones alone
 *  when there are any. */
function statements(e: WdEntity, pid: string): Statement[] {
  const valued = (e.claims?.[pid] ?? []).filter(
    (s) => s.rank !== "deprecated" && isValue(s.mainsnak),
  );
  const preferred = valued.filter((s) => s.rank === "preferred");
  return preferred.length ? preferred : valued;
}

/** A snak that holds a value: "somevalue" (unknown) and "novalue" (none) are no fact. One
 *  without a snaktype but with a value counts, as the readers before this one took it. */
const isValue = (snak: Snak | undefined): boolean =>
  snak?.snaktype === "value" || (snak?.snaktype == null && snak?.datavalue != null);
const valueOf = (snak: Snak | undefined): unknown =>
  isValue(snak) ? snak?.datavalue?.value : undefined;

function idOf(v: unknown): string | null {
  const id = (v as { id?: unknown } | null)?.id;
  return typeof id === "string" && /^Q\d+$/.test(id) ? id : null;
}
const refOf = (v: unknown): WdRef | null => {
  const id = idOf(v);
  return id ? { id, name: null } : null;
};
const textOf = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** A date read to its precision (11 day, 10 month, 9 year); coarser (a decade, a century), or
 *  before the common era, is no date to show. */
export function dateOf(v: unknown): WdDate | null {
  const { time, precision } = (v as { time?: unknown; precision?: unknown } | null) ?? {};
  if (typeof time !== "string" || typeof precision !== "number" || precision < 9) return null;
  const m = /^\+(\d{1,4})-(\d{2})-(\d{2})T/.exec(time);
  if (!m) return null;
  const year = Number(m[1]);
  const month = precision >= 10 ? Number(m[2]) : 0;
  const day = precision >= 11 ? Number(m[3]) : 0;
  if (!year) return null;
  return { year, month: month || null, day: month && day ? day : null };
}

const first = <T>(e: WdEntity, pid: string, read: (v: unknown) => T | null): T | null => {
  for (const s of statements(e, pid)) {
    const got = read(valueOf(s.mainsnak));
    if (got != null) return got;
  }
  return null;
};
const every = <T>(e: WdEntity, pid: string, read: (v: unknown) => T | null): T[] => {
  const out: T[] = [];
  for (const s of statements(e, pid)) {
    const got = read(valueOf(s.mainsnak));
    if (got != null) out.push(got);
  }
  return out;
};
/** The earliest of a property's dates (an entry may list several releases). */
const earliest = (e: WdEntity, pid: string): WdDate | null =>
  every(e, pid, dateOf).reduce<WdDate | null>(
    (a, d) =>
      a == null ||
      d.year < a.year ||
      (d.year === a.year &&
        (d.month ?? 13) * 32 + (d.day ?? 32) < (a.month ?? 13) * 32 + (a.day ?? 32))
        ? d
        : a,
    null,
  );

/** A list of references, each once, from the statements `keep` takes (all, by default). */
const refs = (e: WdEntity, pid: string, keep: (s: Statement) => boolean = () => true): WdRef[] => {
  const seen = new Set<string>();
  const out: WdRef[] = [];
  for (const st of statements(e, pid)) {
    const r = keep(st) ? refOf(valueOf(st.mainsnak)) : null;
    if (r && !seen.has(r.id)) {
      seen.add(r.id);
      out.push(r);
    }
  }
  return out;
};

/** Q5, a human: the one class that says person outright. */
const HUMAN = "Q5";

export function readArtistFacts(e: WdEntity): ArtistFacts {
  const classes = every(e, "P31", idOf);
  const formed = first(e, "P571", dateOf);
  // members, without anyone the entry marks as having left (an end time on their membership)
  const members = refs(e, "P527", (st) => !st.qualifiers?.["P582"]?.length);
  const formedIn = first(e, "P740", refOf);
  // a person is an instance of human; a group shows itself by what only a group has (a start, a
  // place it formed, members), whatever its class (band, duo, orchestra, choir)
  const kind = classes.includes(HUMAN)
    ? "person"
    : formed || formedIn || members.length
      ? "group"
      : null;
  const bandcampId = first(e, "P3283", textOf);
  return {
    kind,
    formed: kind === "person" ? null : formed,
    dissolved: kind === "person" ? null : first(e, "P576", dateOf),
    formedIn: kind === "person" ? null : formedIn,
    members: kind === "person" ? [] : members,
    influences: refs(e, "P737"),
    born: first(e, "P569", dateOf),
    died: first(e, "P570", dateOf),
    birthplace: first(e, "P19", refOf),
    website: first(e, "P856", (v) => {
      const u = textOf(v);
      return u && /^https?:\/\//i.test(u) ? u : null;
    }),
    bandcamp:
      bandcampId && /^[a-z0-9-]+$/i.test(bandcampId)
        ? `https://${bandcampId.toLowerCase()}.bandcamp.com`
        : null,
    logo: first(e, "P154", textOf),
  };
}

export function readAlbumFacts(e: WdEntity): AlbumFacts {
  // the album's place in a run: a series it is part of (P179, or P361 "part of"), its follows
  // and followed by as that statement's qualifiers; else its own follows and followed by
  let follows: WdRef | null = null;
  let followedBy: WdRef | null = null;
  for (const pid of ["P179", "P361"]) {
    for (const s of statements(e, pid)) {
      const before = refOf(valueOf(s.qualifiers?.["P155"]?.[0]));
      const after = refOf(valueOf(s.qualifiers?.["P156"]?.[0]));
      if (before || after) {
        follows = before;
        followedBy = after;
        break;
      }
    }
    if (follows || followedBy) break;
  }
  if (!follows && !followedBy) {
    follows = first(e, "P155", refOf);
    followedBy = first(e, "P156", refOf);
  }
  return { released: earliest(e, "P577"), labels: refs(e, "P264"), follows, followedBy };
}

/** A length qualifier (P2047) in seconds: its unit second (Q11574) or minute (Q7727). */
function secsOf(snak: Snak | undefined): number | null {
  const { amount, unit } = (valueOf(snak) as { amount?: unknown; unit?: unknown } | null) ?? {};
  const n = typeof amount === "string" ? Number(amount) : NaN;
  if (!Number.isFinite(n) || n <= 0) return null;
  const u = typeof unit === "string" ? unit : "";
  if (u.endsWith("/Q7727")) return Math.round(n * 60);
  return u.endsWith("/Q11574") ? Math.round(n) : null;
}

export function readSongFacts(e: WdEntity): SongFacts {
  // every video that isn't deprecated, each marked when preferred: the tab picks among them
  const videos: SongVideo[] = [];
  for (const s of e.claims?.["P1651"] ?? []) {
    if (s.rank === "deprecated") continue;
    const id = textOf(valueOf(s.mainsnak));
    if (!id || !/^[\w-]{6,20}$/.test(id) || videos.some((v) => v.id === id)) continue;
    videos.push({
      id,
      secs: secsOf(s.qualifiers?.["P2047"]?.[0]),
      preferred: s.rank === "preferred",
    });
  }
  return { videos, released: earliest(e, "P577"), album: first(e, "P13602", refOf) };
}

/** An entry's Commons category (P373, else its Commons sitelink when that is a category): where
 *  the picture chooser finds an artist's photos (commons.ts). */
export function commonsCategoryOf(e: WdEntity): string | null {
  const p373 = first(e, "P373", textOf);
  if (p373) return p373;
  const site = e.sitelinks?.["commonswiki"]?.title ?? "";
  return site.startsWith("Category:") ? site.slice("Category:".length) || null : null;
}

/** The references in a set of facts that have no name yet, each id once. */
export function unnamed(facts: ArtistFacts | AlbumFacts | SongFacts): string[] {
  const ids = new Set<string>();
  const visit = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(visit);
    else if (isRef(v)) {
      if (v.name == null) ids.add(v.id);
    } else if (v && typeof v === "object") Object.values(v).forEach(visit);
  };
  visit(facts);
  return [...ids];
}

/** The facts with their references named from `names` (an id it doesn't hold keeps its name). */
export function withNames<F extends ArtistFacts | AlbumFacts | SongFacts>(
  facts: F,
  names: ReadonlyMap<string, string | null>,
): F {
  const fill = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(fill);
    if (isRef(v)) return v.name == null && names.has(v.id) ? { ...v, name: names.get(v.id) } : v;
    if (v && typeof v === "object")
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)]));
    return v;
  };
  return fill(facts) as F;
}

function isRef(v: unknown): v is WdRef {
  return (
    !!v &&
    typeof v === "object" &&
    !Array.isArray(v) &&
    typeof (v as WdRef).id === "string" &&
    "name" in v &&
    Object.keys(v).length === 2
  );
}
