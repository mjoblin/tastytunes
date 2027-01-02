import { plainKey } from "@shared/keys";
import {
  albumCopyOf,
  isCompilation,
  type AlbumCopy,
  type ArtistAlbum,
  type MediaIndexPools,
  type MediaNode,
  type PersonAlbum,
  type WorkedWith,
} from "@shared/model";
import { matchOf } from "../data/albumMatches";
import { onMatchKept } from "./albumMatch";
import { registerCache } from "./diskCache";
import { onReleaseKept, onReleaseMerged, peekRelease } from "./releaseAnswers";
import type { MbReleaseAnswer } from "./releaseMatch";
import { creditRole } from "./trackInfo";

/**
 * WHO IS ON WHAT, ACROSS THE LIBRARY (0.18.0, Liner Notes step 4): the people credited on each
 * matched copy (its recordings' players and producers, its songs' writers, the release's own
 * credits; MusicBrainz's special-purpose artists left out), read from the release answers step 1
 * keeps, asking nothing. The library's albums by
 * their match are the index: a producer on one artist's album and on another's is found by their
 * MusicBrainz id, whatever either album is called. Built once a session (and again when the
 * library's albums change), two answers a tick so the main thread never stalls, each read without
 * counting as a use of the store; kept current by every match and every release's answer kept, a
 * person's pick included, and emptied with the notes in Settings.
 */

/** One person's credit on a copy. */
export interface Credit {
  /** Their MusicBrainz id, when the answer gives one. */
  id: string | null;
  name: string;
  role: string;
  kind: "performers" | "production" | "writing";
  /** Where it is from: the release's own links, a recording's, or a song's writers. A song's
   *  writers say who wrote what was recorded (a cover's writer among them), never that they worked
   *  with whoever recorded it. */
  via: "release" | "recording" | "song";
}

interface Rel {
  type?: string;
  attributes?: string[];
  artist?: { id?: string; name?: string };
  work?: { relations?: Rel[] };
}

const VARIOUS_ARTISTS = "89ad4ac3-39f7-470e-963a-56509c546377";

/** One of MusicBrainz's special-purpose artists ("Various Artists", and the bracketed ones:
 *  "[unknown]", "[anonymous]", "[traditional]" and the rest): no one anyone worked with. */
export const specialArtist = (a: { id?: string | null; name?: string | null }): boolean =>
  a.id === VARIOUS_ARTISTS || /^\[.*\]$/.test(a.name?.trim() ?? "");

/** The people credited on a release, each once a role: its own credits, its recordings' players
 *  and producers, and its songs' writers (the release's own artists are its artist credit, not
 *  here). */
export function creditsOf(answer: MbReleaseAnswer): Credit[] {
  const out = new Map<string, Credit>();
  const add = (rel: Rel, via: Credit["via"]): void => {
    const a = rel.artist;
    if (!a?.name || specialArtist(a)) return;
    const c = creditRole(rel);
    if (!c) return;
    const key = `${a.id ?? plainKey(a.name)}|${c.role}`;
    if (!out.has(key))
      out.set(key, { id: a.id ?? null, name: a.name, role: c.role, kind: c.kind, via });
  };
  for (const rel of (answer as { relations?: Rel[] }).relations ?? []) add(rel, "release");
  for (const medium of answer.media ?? [])
    for (const track of medium.tracks ?? [])
      for (const rel of (track.recording?.relations ?? []) as Rel[]) {
        if (rel.artist) add(rel, "recording");
        for (const w of rel.work?.relations ?? []) if (w.artist) add(w, "song");
      }
  return [...out.values()];
}

/** The release's own artists' MusicBrainz ids (its artist credit). */
export function artistIdsOf(answer: MbReleaseAnswer): string[] {
  return (answer["artist-credit"] ?? []).flatMap((c) => (c.artist?.id ? [c.artist.id] : []));
}

/** A copy in the index: its album, who is credited on it, and whose it is by MusicBrainz's ids. */
interface Entry {
  album: MediaNode;
  credits: Credit[];
  artistIds: string[];
}

/** Answers read a tick: each is ~200 KB to unzip and parse, so a tick stays short. */
const PER_TICK = 2;

const copyKeyOf = (a: MediaNode): string | null => a.copy?.key ?? null;

/** What a release's answer said of a copy, kept for the session apart from the index, so a library
 *  read again (its albums under new ids) is made from it with no answer opened twice. */
interface ReadCredits {
  release: string;
  credits: Credit[];
  artistIds: string[];
}
const read = new Map<string, ReadCredits>();

/** The index, and the pools it was made from. */
interface Index {
  pools: readonly MediaIndexPools[];
  entries: Map<string, Entry>;
  /** The albums matched to each release, its answer kept or not: one kept later joins them. */
  byRelease: Map<string, MediaNode[]>;
}
let index: Index | null = null;
let building: { made: Index; done: Promise<Map<string, Entry>> } | null = null;

/** The same library as it stands: a pool is replaced whole when its server is read again, and never
 *  changed in place (mediaIndex pools). Told apart by their counts once, a library whose albums
 *  took new ids kept the old ones here, and a name led to an album that had moved. */
const samePools = (a: readonly MediaIndexPools[], b: readonly MediaIndexPools[]): boolean =>
  a.length === b.length && a.every((p, i) => p === b[i]);

/** Puts an album in the index, or takes it out: it has no match, or its release isn't kept. */
function place(into: Index, album: MediaNode, copy: AlbumCopy): void {
  const release = matchOf(copy)?.release;
  let known = read.get(copy.key);
  if (known && known.release !== release) {
    read.delete(copy.key);
    known = undefined;
  }
  if (release) {
    const theirs = into.byRelease.get(release);
    if (!theirs) into.byRelease.set(release, [album]);
    else if (!theirs.includes(album)) theirs.push(album);
    const answer = known ? null : peekRelease(release);
    if (answer) {
      known = { release, credits: creditsOf(answer), artistIds: artistIdsOf(answer) };
      read.set(copy.key, known);
    }
  }
  if (known)
    into.entries.set(copy.key, { album, credits: known.credits, artistIds: known.artistIds });
  else into.entries.delete(copy.key);
}

/** The index: kept for the session (until the library's albums change), else made from the pools'
 *  matched copies a few at a tick. */
export function creditIndex(pools: readonly MediaIndexPools[]): Promise<Map<string, Entry>> {
  if (index && samePools(index.pools, pools)) return Promise.resolve(index.entries);
  if (building && samePools(building.made.pools, pools)) return building.done;
  const albums = pools.flatMap((p) => p.albums);
  const made: Index = { pools: [...pools], entries: new Map(), byRelease: new Map() };
  const done = new Promise<Map<string, Entry>>((resolve) => {
    let at = 0;
    const step = (): void => {
      for (const album of albums.slice(at, at + PER_TICK))
        if (album.copy && !made.entries.has(album.copy.key)) place(made, album, album.copy);
      at += PER_TICK;
      if (at < albums.length) {
        setImmediate(step);
        return;
      }
      if (building?.made === made) {
        index = made;
        building = null;
      }
      resolve(made.entries);
    };
    setImmediate(step);
  });
  building = { made, done };
  return done;
}

const live = (): Index[] => [index, building?.made ?? null].filter((x) => x != null);

// a copy matched since the index was made joins it at once (a person's pick too); a pick of none,
// or a match that names no kept answer, leaves it too
onMatchKept((album, tracks) => {
  for (const x of live()) place(x, album, album.copy ?? albumCopyOf(album, tracks));
});

// a matched release's answer kept again (the lookups cleared since, or read afresh): its albums'
// credits are read from it, where they had waited for the next launch
onReleaseKept((id) => {
  for (const [key, known] of read) if (known.release === id) read.delete(key);
  for (const x of live())
    for (const album of x.byRelease.get(id) ?? []) if (album.copy) place(x, album, album.copy);
});

// a release joined into another on MusicBrainz: its albums wait for the other's answer
onReleaseMerged((was, now) => {
  for (const x of live()) {
    const theirs = x.byRelease.get(was);
    if (!theirs) continue;
    x.byRelease.delete(was);
    x.byRelease.set(now, [...(x.byRelease.get(now) ?? []), ...theirs]);
  }
});

/** Forgets the index (a test, or the notes cleared). */
export function forgetCreditIndex(): void {
  read.clear();
  index = null;
  building = null;
}

// the notes cleared in Settings empty the index with the answers it was made from
registerCache({
  stats: () => ({ entries: 0, bytes: 0 }),
  clear: forgetCreditIndex,
  flush: () => undefined,
});

const copyOf = (a: MediaNode): ArtistAlbum["copy"] =>
  a.serverUdn
    ? {
        serverUdn: a.serverUdn,
        id: a.id,
        title: a.title,
        artist: a.artist ?? null,
        artUrl: a.artUrl ?? null,
      }
    : null;

/** The most other artists named. */
const WORKED_WITH_MAX = 8;

/** A person asked about: their name as credited and their MusicBrainz id, when known. */
export interface Person {
  name: string;
  id: string | null;
}

/** Whether a credit is this person's: by id when both have one, else by the name as spelled. */
const isPerson = (c: Credit, p: Person): boolean =>
  p.id && c.id ? c.id === p.id : plainKey(c.name) === plainKey(p.name);

/** Whether a library album is this person's own: a matched copy by its release's artist ids
 *  (a namesake's album is not theirs), an unmatched one by its album artist's name, all there is
 *  to go by. */
function ownAlbum(album: MediaNode, p: Person, entries: ReadonlyMap<string, Entry>): boolean {
  if (plainKey(album.artist) !== plainKey(p.name)) return false;
  const key = copyKeyOf(album);
  const entry = key ? entries.get(key) : undefined;
  return !p.id || !entry || entry.artistIds.length === 0 || entry.artistIds.includes(p.id);
}

/**
 * WHO ELSE THEY'VE WORKED WITH, IN THE LIBRARY: the other artists whose albums share a person
 * with this artist's (a producer, a player, a credited writer of the release), and the people on
 * this artist's albums whose own albums the library has (a member's solo record). Each with who
 * links them, and the linked albums. Matched copies only for the credits, joined by MusicBrainz's
 * ids; a song's writers never join two artists (a cover's writer worked with neither); a
 * compilation is no one's.
 */
export async function workedWith(
  artist: string,
  pools: readonly MediaIndexPools[],
): Promise<WorkedWith[]> {
  const entries = await creditIndex(pools);
  const want = plainKey(artist);
  const personKey = (c: { id: string | null; name: string }): string => c.id ?? plainKey(c.name);
  // the artist's own ids, from their matched albums
  const selfIds = new Set<string>();
  for (const e of entries.values())
    if (plainKey(e.album.artist) === want) for (const id of e.artistIds) selfIds.add(id);
  const isSelf = (c: Credit): boolean =>
    (c.id != null && selfIds.has(c.id)) || plainKey(c.name) === want;
  // the people on the artist's own albums who worked on them, but the artist themself
  const people = new Map<string, Person>();
  for (const e of entries.values())
    if (plainKey(e.album.artist) === want)
      for (const c of e.credits)
        if (c.via !== "song" && !isSelf(c)) people.set(personKey(c), { name: c.name, id: c.id });
  if (people.size === 0) return [];
  const rows = new Map<
    string,
    {
      artist: string;
      people: Map<string, { name: string; role: string | null }>;
      albums: Map<string, MediaNode>;
    }
  >();
  const rowOf = (owner: string) => {
    const k = plainKey(owner);
    let row = rows.get(k);
    if (!row) {
      row = { artist: owner, people: new Map(), albums: new Map() };
      rows.set(k, row);
    }
    return row;
  };
  // another artist's album with one of those people working on it
  for (const [key, e] of entries) {
    const owner = e.album.artist?.trim();
    if (!owner || plainKey(owner) === want || isCompilation(e.album)) continue;
    for (const c of e.credits) {
      if (c.via === "song") continue;
      const pk = personKey(c);
      if (!people.has(pk)) continue;
      const row = rowOf(owner);
      if (!row.people.has(pk)) row.people.set(pk, { name: c.name, role: c.role });
      row.albums.set(key, e.album);
    }
  }
  // one of those people's own albums (by the album artist: a matched copy by its ids)
  for (const p of people.values()) {
    if (plainKey(p.name) === want) continue;
    for (const pool of pools)
      for (const album of pool.albums) {
        if (!ownAlbum(album, p, entries)) continue;
        const row = rowOf(album.artist ?? p.name);
        row.people.set(`own:${personKey(p)}`, { name: p.name, role: null });
        row.albums.set(copyKeyOf(album) ?? `${album.serverUdn ?? ""}|${album.id}`, album);
      }
  }
  return [...rows.values()]
    .sort((a, b) => b.albums.size - a.albums.size || a.artist.localeCompare(b.artist))
    .slice(0, WORKED_WITH_MAX)
    .map((r) => ({
      artist: r.artist,
      people: [...r.people.values()],
      albums: [...r.albums.values()].flatMap((a) => {
        const c = copyOf(a);
        return c ? [c] : [];
      }),
    }));
}

/** The most albums named for one person. */
const PERSON_ALBUMS_MAX = 12;

/**
 * NAMES THAT LEAD ACROSS THE LIBRARY: for each person asked (a track's credits), the library's
 * albums they are credited on (with their roles there, a song's writer among them) and the albums
 * that are theirs (roles empty), keyed by the name as asked. A person is found by their
 * MusicBrainz id where the credit carries one, so a namesake's albums are not theirs; by the name
 * as spelled where it doesn't. A name on nothing else is left out.
 */
export async function albumsOfPeople(
  asked: readonly Person[],
  pools: readonly MediaIndexPools[],
): Promise<Record<string, PersonAlbum[]>> {
  const wanted = asked.filter((p) => plainKey(p.name) !== "" && !specialArtist(p));
  if (wanted.length === 0) return {};
  const entries = await creditIndex(pools);
  const found = new Map<string, Map<string, { album: MediaNode; roles: Set<string> }>>();
  const add = (name: string, key: string, album: MediaNode, role: string | null): void => {
    let albums = found.get(name);
    if (!albums)
      found.set(name, (albums = new Map<string, { album: MediaNode; roles: Set<string> }>()));
    let at = albums.get(key);
    if (!at) albums.set(key, (at = { album, roles: new Set() }));
    if (role) at.roles.add(role);
  };
  for (const p of wanted) {
    for (const [key, e] of entries)
      for (const c of e.credits) if (isPerson(c, p)) add(p.name, key, e.album, c.role);
    for (const pool of pools)
      for (const album of pool.albums)
        if (ownAlbum(album, p, entries))
          add(p.name, copyKeyOf(album) ?? `${album.serverUdn ?? ""}|${album.id}`, album, null);
  }
  const out: Record<string, PersonAlbum[]> = {};
  for (const [name, albums] of found) {
    const list = [...albums.values()].flatMap(({ album, roles }) => {
      const copy = copyOf(album);
      return copy ? [{ copy, roles: [...roles] }] : [];
    });
    if (list.length) out[name] = list.slice(0, PERSON_ALBUMS_MAX);
  }
  return out;
}
