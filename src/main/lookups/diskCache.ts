// Bounded, disk-persisted lookup caches (lyrics, artist context, …).
// Values are small JSON blobs, so a fixed entry cap — evicted least-recently-
// ACCESSED first — bounds each cache to a few MB; deliberately no size
// setting, just a visible size + Clear in Settings. Persisted misses (null)
// are definitive answers; a forced refresh overwrites them. Loads lazily on
// first use (userData may be overridden at startup), writes are debounced and
// atomic (tmp + rename), and a corrupt or version-mismatched file is
// discarded rather than trusted.
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";

const VERSION = 1;
const WRITE_DELAY_MS = 2000;

interface Entry<T> {
  v: T | null;
  at: number; // last-accessed (ms epoch) — the LRU key
  /** When a miss (null) was kept, for a reader whose misses live a while (lookups/missLife);
   *  absent on an answer, and on a miss kept before misses had a date. */
  m?: number;
}

/** What Settings' cache row counts and clears, and quit flushes: every DiskCache, and any
 *  other cache that registers (the per-entry analysis store, 0.11.0). */
export interface RegisteredCache {
  stats(): { entries: number; bytes: number };
  clear(): void;
  flush(): void;
}
const all: RegisteredCache[] = [];

/** Count a cache that is not a DiskCache in the Settings row, its Clear and the quit flush. */
export function registerCache(cache: RegisteredCache): void {
  all.push(cache);
}

export class DiskCache<T> implements RegisteredCache {
  private map: Map<string, Entry<T>> | null = null;
  private timer: NodeJS.Timeout | null = null;
  /** A read moved an entry's access time since the last write. A read never writes the file on
   *  its own (a busy cache read many times a second rewrote megabytes for a timestamp): the bump
   *  rides along with the next write, or the quit's flush. */
  private bumped = false;

  constructor(
    private readonly name: string,
    private readonly cap: number,
    /** A cache's own version, past the shared one: raised when its saved answers turn out wrong
     *  or change shape, so the old file is set aside once on the next launch, in place. */
    private readonly version: number = VERSION,
  ) {
    all.push(this);
  }

  private get file(): string {
    return join(app.getPath("userData"), "cache", `${this.name}.json`);
  }

  private load(): Map<string, Entry<T>> {
    if (this.map) return this.map;
    this.map = new Map();
    try {
      const raw = JSON.parse(readFileSync(this.file, "utf8")) as {
        version?: number;
        entries?: [string, Entry<T>][];
      };
      if (raw.version === this.version && Array.isArray(raw.entries))
        this.map = new Map(raw.entries);
    } catch {
      // first run, or unreadable — start empty
    }
    return this.map;
  }

  has(key: string): boolean {
    return this.load().has(key);
  }

  /** undefined = never cached; null = cached definitive miss. Reads bump LRU, in memory. */
  get(key: string): T | null | undefined {
    const entry = this.load().get(key);
    if (entry === undefined) return undefined;
    entry.at = Date.now();
    this.bumped = true;
    return entry.v;
  }

  set(key: string, value: T | null): void {
    const map = this.load();
    const now = Date.now();
    map.set(key, value === null ? { v: null, at: now, m: now } : { v: value, at: now });
    while (map.size > this.cap) {
      let coldest: string | null = null;
      let coldestAt = Infinity;
      for (const [k, e] of map) {
        if (e.at < coldestAt) {
          coldestAt = e.at;
          coldest = k;
        }
      }
      if (coldest == null) break;
      map.delete(coldest);
    }
    this.scheduleWrite();
  }

  /** When the miss kept under `key` was kept: undefined for an answer, nothing kept, or a miss
   *  kept before misses had a date. No LRU bump. */
  missAt(key: string): number | undefined {
    const entry = this.load().get(key);
    return entry && entry.v === null ? entry.m : undefined;
  }

  /** Every key kept, the definitive misses' too, no LRU bump. */
  keys(): string[] {
    return [...this.load().keys()];
  }

  /** Drop one entry, so its next look asks again (a refresh asking for everything). */
  delete(key: string): void {
    if (this.load().delete(key)) this.scheduleWrite();
  }

  clear(): void {
    this.load().clear();
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    try {
      rmSync(this.file, { force: true });
    } catch {
      // nothing on disk yet
    }
  }

  /** Every live entry's value, no LRU bump — for bulk map reads (the
   *  album-DR map is read whole by the lens sort). Definitive-miss nulls
   *  are skipped. */
  snapshot(): Array<[string, T]> {
    const out: Array<[string, T]> = [];
    for (const [k, e] of this.load()) if (e.v != null) out.push([k, e.v]);
    return out;
  }

  stats(): { entries: number; bytes: number } {
    // Report the last-flushed file size rather than forcing a synchronous
    // write on the main thread (Settings polls this); pending entries are
    // counted in `entries` and reach disk on the normal flush cadence.
    const entries = this.load().size;
    let bytes = 0;
    try {
      bytes = statSync(this.file).size;
    } catch {
      // not written yet
    }
    return { entries, bytes };
  }

  /** Write any pending changes now (stats, app quit), reads' bumps among them. */
  flush(): void {
    if (!this.timer && !this.bumped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.write();
  }

  private scheduleWrite(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.write();
    }, WRITE_DELAY_MS);
  }

  private write(): void {
    if (!this.map) return;
    this.bumped = false;
    try {
      mkdirSync(join(app.getPath("userData"), "cache"), { recursive: true });
      const tmp = `${this.file}.tmp`;
      writeFileSync(tmp, JSON.stringify({ version: this.version, entries: [...this.map] }));
      renameSync(tmp, this.file);
    } catch {
      // disk persistence is best-effort; the in-memory cache still works
    }
  }
}

/** Combined stats across every lookup cache (the Settings row). */
export function lookupCacheStats(): { entries: number; bytes: number } {
  return all.reduce(
    (acc, c) => {
      const s = c.stats();
      return { entries: acc.entries + s.entries, bytes: acc.bytes + s.bytes };
    },
    { entries: 0, bytes: 0 },
  );
}

/** Wipe every lookup cache (memory + disk); returns the fresh stats. */
export function clearLookupCaches(): { entries: number; bytes: number } {
  for (const c of all) c.clear();
  return lookupCacheStats();
}

/** Flush pending writes (app quit). */
export function flushLookupCaches(): void {
  for (const c of all) c.flush();
}
