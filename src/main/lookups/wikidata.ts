import type { AlbumFacts, ArtistFacts, SongFacts } from "@shared/model";
import { DiskCache } from "./diskCache";
import { getJson, WD, wikidataEntity } from "./mb";
import { nameOf, unnamed, withNames, type WdEntity } from "./wikidataFacts";

/**
 * WIKIDATA FOR SOMEONE LOOKING (0.17.0-rc.5). A lookup no one is waiting on (the background
 * artist pass, cover art for rows scrolling past) keeps only the facts of an entry it downloads
 * anyway; when someone opens the tab or the page, the entry is read if it wasn't, and the names
 * of what its facts point at (a member, a place, an album) are asked for, fifty to a request,
 * on the same host. A name, once known, is kept, so the next look asks nothing.
 */

/** Names by entry id, settled answers only (null: no English or shared name, or no such entry). */
const names = new DiskCache<string | null>("wikidataNames", 20_000);
/** The most ids one request names (wbgetentities' limit). */
const PER_ASK = 50;

/** The names of entries by their ids, from what is kept and then one request per fifty; an id
 *  a failed request left unnamed is not in the map (asked again on the next look). */
export async function wikidataNames(ids: readonly string[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  const ask: string[] = [];
  for (const id of new Set(ids)) {
    if (names.has(id)) out.set(id, names.get(id) ?? null);
    else ask.push(id);
  }
  for (let i = 0; i < ask.length; i += PER_ASK) {
    const batch = ask.slice(i, i + PER_ASK);
    const got = await getJson(
      "wikidata",
      `${WD}/w/api.php?action=wbgetentities&ids=${encodeURIComponent(batch.join("|"))}&props=labels&languages=en%7Cmul&format=json`,
    );
    if (got.kind !== "ok") continue;
    const entities =
      (got.body as { entities?: Record<string, (WdEntity & { missing?: string }) | undefined> })
        .entities ?? {};
    for (const id of batch) {
      const e = entities[id];
      if (!e) continue;
      const name = "missing" in e ? null : nameOf(e.labels);
      names.set(id, name);
      out.set(id, name);
    }
  }
  return out;
}

/**
 * Facts as someone looking sees them: the entry read when it hasn't been (`facts` undefined with
 * an id: one request), then its references named. Undefined when the entry can't be read now
 * (nothing to keep; the next look tries again), null with no entry.
 */
export async function factsForLook<F extends ArtistFacts | AlbumFacts | SongFacts>(
  wikidata: string | null | undefined,
  facts: F | null | undefined,
  read: (e: WdEntity) => F,
): Promise<F | null | undefined> {
  let f = facts;
  if (f === undefined) {
    if (wikidata === null) return null;
    if (!wikidata) return undefined;
    const e = await wikidataEntity(wikidata);
    if (e === undefined) return undefined;
    f = e ? read(e) : null;
  }
  if (!f) return f;
  const ids = unnamed(f);
  return ids.length ? withNames(f, await wikidataNames(ids)) : f;
}

/** Whether facts held are not yet what a look shows: the entry not read though there is one, or a
 *  reference whose name has never been asked (a name settled as none is not asked again). */
export function factsUnfilled(
  wikidata: string | null | undefined,
  facts: ArtistFacts | AlbumFacts | SongFacts | null | undefined,
): boolean {
  if (facts === undefined) return typeof wikidata === "string";
  return facts != null && unnamed(facts).some((id) => !names.has(id));
}

/** The facts an answer's entry gave, as wikipediaFromRels left it: undefined when the entry
 *  wasn't read (and there is one), null with none. */
export function factsOfEntry<F>(
  wikidata: string | null,
  entity: WdEntity | null | undefined,
  read: (e: WdEntity) => F,
): F | null | undefined {
  if (entity) return read(entity);
  if (entity === null || wikidata === null) return null;
  return undefined;
}

type Facts = ArtistFacts | AlbumFacts | SongFacts;
/** An answer that carries an entry's facts (an artist's, an album's or a track's notes). */
interface WithEntry<F extends Facts> {
  wikidata?: string | null;
  wikidataFacts?: F | null;
}

/** An answer with its facts as someone looking sees them (read and named). */
export async function withFacts<F extends Facts, T extends WithEntry<F>>(
  info: T,
  read: (e: WdEntity) => F,
): Promise<T> {
  const facts = await factsForLook(info.wikidata, info.wikidataFacts, read);
  return facts === info.wikidataFacts ? info : { ...info, wikidataFacts: facts };
}

/** A held answer someone is looking at: its facts filled, and kept when that changed them. */
export async function lookedAt<F extends Facts, T extends WithEntry<F>>(
  cache: DiskCache<T>,
  key: string,
  hit: T,
  read: (e: WdEntity) => F,
): Promise<T> {
  const filled = await withFacts(hit, read);
  if (JSON.stringify(filled.wikidataFacts) !== JSON.stringify(hit.wikidataFacts))
    cache.set(key, filled);
  return filled;
}
