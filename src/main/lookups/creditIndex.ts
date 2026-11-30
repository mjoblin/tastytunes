import { nameKey } from "@shared/keys";
import {
  albumCopyOf,
  isCompilation,
  type ArtistAlbum,
  type MediaIndexPools,
  type MediaNode,
  type PersonAlbum,
  type WorkedWith,
} from "@shared/model";
import { matchOf } from "../data/albumMatches";
import { onMatchKept } from "./albumMatch";
import { keptRelease } from "./releaseAnswers";
import type { MbReleaseAnswer } from "./releaseMatch";
import { creditRole } from "./trackInfo";

/**
 * WHO IS ON WHAT, ACROSS THE LIBRARY (0.18.0, Liner Notes step 4): the people credited on each
 * matched copy (its recordings' players and producers, its songs' writers, the release's own
 * credits), read from the release answers step 1 keeps, asking nothing. The library's albums by
 * their match are the index: a producer on one artist's album and on another's is found by their
 * MusicBrainz id, whatever either album is called. Built once a session, a few answers a tick so
 * the main thread never stalls, and grown as each copy is matched.
 */

/** One person's credit on a copy. */
export interface Credit {
  /** Their MusicBrainz id, when the answer gives one. */
  id: string | null;
  name: string;
  role: string;
}

interface Rel {
  type?: string;
  attributes?: string[];
  artist?: { id?: string; name?: string };
  work?: { relations?: Rel[] };
}

/** The people credited on a release, each once a role: its own credits, its recordings' players
 *  and producers, and its songs' writers (the release's own artists are its artist credit, not
 *  here). */
export function creditsOf(answer: MbReleaseAnswer): Credit[] {
  const out = new Map<string, Credit>();
  const add = (rel: Rel): void => {
    const a = rel.artist;
    if (!a?.name) return;
    const c = creditRole(rel);
    if (!c) return;
    const key = `${a.id ?? nameKey(a.name)}|${c.role}`;
    if (!out.has(key)) out.set(key, { id: a.id ?? null, name: a.name, role: c.role });
  };
  for (const rel of (answer as { relations?: Rel[] }).relations ?? []) add(rel);
  for (const medium of answer.media ?? [])
    for (const track of medium.tracks ?? [])
      for (const rel of (track.recording?.relations ?? []) as Rel[]) {
        if (rel.artist) add(rel);
        for (const w of rel.work?.relations ?? []) if (w.artist) add(w);
      }
  return [...out.values()];
}

/** A copy in the index: its album, and who is credited on it. */
interface Entry {
  album: MediaNode;
  credits: Credit[];
}

/** How long an index stands before it is made again (a copy matched since is added at once). */
const INDEX_STANDS_MS = 10 * 60 * 1000;
/** Answers read a tick. */
const PER_TICK = 8;

let index: { at: number; entries: Map<string, Entry> } | null = null;
let building: Promise<Map<string, Entry>> | null = null;

const copyKeyOf = (a: MediaNode): string | null => a.copy?.key ?? null;

function entryOf(album: MediaNode, key: string): Entry | null {
  const release = matchOf(key)?.release;
  const answer = release ? keptRelease(release) : null;
  return answer ? { album, credits: creditsOf(answer) } : null;
}

/** The index: kept for the session, else made from the pools' matched copies a few at a tick. */
export function creditIndex(pools: readonly MediaIndexPools[]): Promise<Map<string, Entry>> {
  if (index && Date.now() - index.at < INDEX_STANDS_MS) return Promise.resolve(index.entries);
  if (building) return building;
  const albums = pools.flatMap((p) => p.albums);
  building = new Promise<Map<string, Entry>>((resolve) => {
    const entries = new Map<string, Entry>();
    let at = 0;
    const step = (): void => {
      for (const album of albums.slice(at, at + PER_TICK)) {
        const key = copyKeyOf(album);
        if (!key || entries.has(key)) continue;
        const entry = entryOf(album, key);
        if (entry) entries.set(key, entry);
      }
      at += PER_TICK;
      if (at < albums.length) {
        setImmediate(step);
        return;
      }
      index = { at: Date.now(), entries };
      building = null;
      resolve(entries);
    };
    setImmediate(step);
  });
  return building;
}

// a copy matched since the index was made joins it at once
onMatchKept((album, tracks) => {
  if (!index) return;
  const key = album.copy?.key ?? albumCopyOf(album, tracks).key;
  const entry = entryOf(album, key);
  if (entry) index.entries.set(key, entry);
});

/** Forgets the index (a test, or the notes cleared). */
export function forgetCreditIndex(): void {
  index = null;
}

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

/**
 * WHO ELSE THEY'VE WORKED WITH, IN THE LIBRARY: the other artists whose albums share a person
 * with this artist's (a producer, a player, a writer), and the people on this artist's albums
 * whose own albums the library has (a member's solo record). Each with who links them, and the
 * linked albums. Matched copies only for the credits; a compilation is no one's.
 */
export async function workedWith(
  artist: string,
  pools: readonly MediaIndexPools[],
): Promise<WorkedWith[]> {
  const entries = await creditIndex(pools);
  const want = nameKey(artist);
  const personKey = (c: Credit): string => c.id ?? nameKey(c.name);
  // the people on the artist's own albums, but the artist themself
  const people = new Map<string, string>();
  for (const e of entries.values())
    if (nameKey(e.album.artist) === want)
      for (const c of e.credits) if (nameKey(c.name) !== want) people.set(personKey(c), c.name);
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
    const k = nameKey(owner);
    let row = rows.get(k);
    if (!row) {
      row = { artist: owner, people: new Map(), albums: new Map() };
      rows.set(k, row);
    }
    return row;
  };
  // another artist's album with one of those people on it
  for (const [key, e] of entries) {
    const owner = e.album.artist?.trim();
    if (!owner || nameKey(owner) === want || isCompilation(e.album)) continue;
    for (const c of e.credits) {
      const pk = personKey(c);
      if (!people.has(pk)) continue;
      const row = rowOf(owner);
      if (!row.people.has(pk)) row.people.set(pk, { name: c.name, role: c.role });
      row.albums.set(key, e.album);
    }
  }
  // one of those people's own albums (by the album artist, matched or not)
  const names = new Map([...people.values()].map((n) => [nameKey(n), n]));
  for (const pool of pools)
    for (const album of pool.albums) {
      const own = names.get(nameKey(album.artist));
      if (!own || nameKey(own) === want) continue;
      const row = rowOf(album.artist ?? own);
      row.people.set(`own:${nameKey(own)}`, { name: own, role: null });
      row.albums.set(copyKeyOf(album) ?? `${album.serverUdn ?? ""}|${album.id}`, album);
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
 * NAMES THAT LEAD ACROSS THE LIBRARY: for each name asked (a track's credits), the library's albums
 * that person is credited on (with their roles there) and the albums that are theirs (roles
 * empty), by the name as the credits spell it. The index's matched copies for the credits, every
 * album for a person's own. A name on nothing else is left out.
 */
export async function albumsOfPeople(
  names: readonly string[],
  pools: readonly MediaIndexPools[],
): Promise<Record<string, PersonAlbum[]>> {
  const wanted = new Map(names.map((n) => [nameKey(n), n]));
  wanted.delete("");
  if (wanted.size === 0) return {};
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
  for (const [key, e] of entries)
    for (const c of e.credits) {
      const name = wanted.get(nameKey(c.name));
      if (name) add(name, key, e.album, c.role);
    }
  for (const pool of pools)
    for (const album of pool.albums) {
      const name = wanted.get(nameKey(album.artist));
      if (name) add(name, copyKeyOf(album) ?? `${album.serverUdn ?? ""}|${album.id}`, album, null);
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
