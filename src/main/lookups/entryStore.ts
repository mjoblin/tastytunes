// A bounded cache that keeps EACH ENTRY IN ITS OWN FILE (0.11.0 sweep), for values too big
// to rewrite together: the audio analyses, whose one JSON file had grown to 14 MB and was
// parsed whole on the main thread at the first read, then rewritten whole two seconds after
// every read (a read bumps the LRU) and every write. Here a small index holds each key's
// summary (what the many-key reads need, so they touch no entry file) and its last access;
// an entry's file is read when that entry is asked for, and written when it is set.
// Least-recently-accessed entries are evicted past the cap. The index write is debounced
// and atomic (tmp + rename), the longer the larger the index (writeDelay); an entry file is
// written atomically on its own. A read never writes the index on its own, as a DiskCache's
// doesn't: its access rides along with the next write, or the quit's flush.
//
// MIGRATION: the first load with no index reads the legacy single-file cache, if there is
// one, into entry files and an index. The legacy file is left exactly where it was, so a
// build from before keeps reading it; Clear removes it with the rest.
import { createHash } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";

const VERSION = 1;
/** How long after a change the index is written: two seconds, and a millisecond more for each entry
 *  in it. It is rewritten whole, so an index of 20,000 (about 5 MB) goes out every 22 seconds of
 *  steady measuring rather than every two. */
const writeDelay = (entries: number): number => 2000 + entries;

interface IndexEntry<S> {
  /** The entry's summary, made by the store's summarize when it was set. */
  s: S;
  /** Last accessed (ms epoch), for the migration and a reader; the index's order is the LRU order. */
  at: number;
  /** The entry file's size. */
  bytes: number;
}

export interface EntryStoreOptions<T, S> {
  /** The cache directory (resolved lazily: userData may be overridden at startup). */
  dir: () => string;
  /** The store's name: the entry folder and the index file are named for it. */
  name: string;
  cap: number;
  summarize: (value: T) => S;
  /** The legacy single-file cache to migrate from (a DiskCache file: {version, entries}). */
  legacyFile?: string;
  /** A legacy entry's shape check (an entry that fails it is not migrated). */
  isValue?: (v: unknown) => v is T;
  /** A legacy value as this store keeps it, before the shape check: a DiskCache kept a settled
   *  miss as null, which an entry can't hold (a null entry reads as none kept), so a store of
   *  answers that include a none maps it to its own (a dated none). */
  fromLegacy?: (v: unknown) => unknown;
  /** Each entry file gzipped (0.18.0: a release's whole answer, about 200 KB of JSON, keeps at a
   *  tenth of that). */
  gzip?: boolean;
}

export class EntryStore<T, S> {
  private index: Map<string, IndexEntry<S>> | null = null;
  private timer: NodeJS.Timeout | null = null;
  /** A read moved an entry's access since the last write (written with the next, or at the quit). */
  private bumped = false;

  constructor(private readonly o: EntryStoreOptions<T, S>) {}

  private get folder(): string {
    return join(this.o.dir(), this.o.name);
  }

  private get indexFile(): string {
    return join(this.o.dir(), `${this.o.name}-index.json`);
  }

  private fileOf(key: string): string {
    const name = createHash("sha1").update(key).digest("hex");
    return join(this.folder, this.o.gzip ? `${name}.json.gz` : `${name}.json`);
  }

  private load(): Map<string, IndexEntry<S>> {
    if (this.index) return this.index;
    this.index = new Map();
    try {
      const raw = JSON.parse(readFileSync(this.indexFile, "utf8")) as {
        version?: number;
        entries?: [string, IndexEntry<S>][];
      };
      if (raw.version === VERSION && Array.isArray(raw.entries)) this.index = new Map(raw.entries);
      return this.index;
    } catch {
      // no index yet: a first run, or the first run after the single-file cache
    }
    this.migrate();
    return this.index;
  }

  /** The legacy single file, read once into entry files and an index; the file stays. */
  private migrate(): void {
    const { legacyFile, isValue, fromLegacy } = this.o;
    if (!legacyFile || !this.index) return;
    let raw: { version?: number; entries?: [string, { v: unknown; at: number }][] };
    try {
      raw = JSON.parse(readFileSync(join(this.o.dir(), legacyFile), "utf8")) as typeof raw;
    } catch {
      return;
    }
    if (raw.version !== 1 || !Array.isArray(raw.entries)) return;
    // the valid entries, oldest access first (the index's order is the LRU order), keeping the
    // most recent under the cap, which is what the old cache would have kept
    const valid = raw.entries
      .filter(([key, e]) => typeof key === "string" && e != null)
      .map(([key, e]): [string, { v: unknown; at: number }] => [
        key,
        { v: fromLegacy ? fromLegacy(e.v) : e.v, at: e.at },
      ])
      .filter(([, e]) => e.v != null && (!isValue || isValue(e.v)))
      .sort((a, b) => (a[1].at ?? 0) - (b[1].at ?? 0));
    for (const [key, e] of valid.slice(-this.o.cap)) {
      const bytes = this.writeEntry(key, e.v as T);
      if (bytes == null) continue;
      this.index.set(key, { s: this.o.summarize(e.v as T), at: e.at ?? Date.now(), bytes });
    }
    this.writeIndex();
  }

  /** A use: the entry moves to the young end of the index (whose order is the LRU order). */
  private use(key: string, entry: IndexEntry<S>): void {
    const index = this.load();
    index.delete(key);
    entry.at = Date.now();
    index.set(key, entry);
    this.bumped = true;
  }

  private writeEntry(key: string, value: T): number | null {
    try {
      mkdirSync(this.folder, { recursive: true });
      const file = this.fileOf(key);
      const text = JSON.stringify({ key, v: value });
      const bytes = this.o.gzip ? gzipSync(text) : Buffer.from(text);
      writeFileSync(`${file}.tmp`, bytes);
      renameSync(`${file}.tmp`, file);
      return bytes.byteLength;
    } catch {
      return null;
    }
  }

  /** An entry file as written: its key and its value (gzipped when the store says so). */
  private readEntry(key: string): { key?: string; v?: T } {
    const bytes = readFileSync(this.fileOf(key));
    const text = this.o.gzip ? gunzipSync(bytes).toString("utf8") : bytes.toString("utf8");
    return JSON.parse(text) as { key?: string; v?: T };
  }

  has(key: string): boolean {
    return this.load().has(key);
  }

  /** Every key, least recently used first, WITHOUT counting a use: for a search over the keys
   *  themselves (a cover kept for another track of an album), which reads no entry file. */
  keys(): string[] {
    return [...this.load().keys()];
  }

  /** The entry's summary WITHOUT counting a use: for a sweep over every entry (the album DR
   *  check), which must not make the whole store equally young. */
  peekSummary(key: string): S | undefined {
    return this.load().get(key)?.s;
  }

  /** The entry, read from its file WITHOUT counting a use: for a sweep over every entry (the
   *  library's credit index), which must not make the whole store equally young. */
  peek(key: string): T | null {
    if (!this.load().has(key)) return null;
    try {
      const raw = this.readEntry(key);
      return raw.key === key && raw.v != null ? raw.v : null;
    } catch {
      return null;
    }
  }

  /** The entry, read from its file; null when there is none (or its file is gone). Bumps the LRU. */
  get(key: string): T | null {
    const entry = this.load().get(key);
    if (!entry) return null;
    try {
      const raw = this.readEntry(key);
      if (raw.key !== key || raw.v == null) throw new Error("not this entry");
      this.use(key, entry);
      return raw.v;
    } catch {
      // the file went missing or is not this entry's: forget it
      this.load().delete(key);
      this.scheduleWrite();
      return null;
    }
  }

  /** The entry's summary, from the index alone (no file read). A use, like get: a row that
   *  shows an entry's numbers keeps it as alive as a picture that draws it. */
  summary(key: string): S | undefined {
    const entry = this.load().get(key);
    if (!entry) return undefined;
    this.use(key, entry);
    return entry.s;
  }

  set(key: string, value: T): void {
    const index = this.load();
    const bytes = this.writeEntry(key, value);
    if (bytes == null) return;
    index.delete(key);
    index.set(key, { s: this.o.summarize(value), at: Date.now(), bytes });
    // the index's order is the LRU order: the first key is the least recently used
    while (index.size > this.o.cap) {
      const coldest = index.keys().next();
      if (coldest.done) break;
      index.delete(coldest.value);
      try {
        unlinkSync(this.fileOf(coldest.value));
      } catch {
        // already gone
      }
    }
    this.scheduleWrite();
  }

  private refreshing: Promise<number> | null = null;

  /** Re-makes the summaries `stale` picks from their entries' files, a few per tick so the main
   *  thread never stalls (0.12.0: the analyses' summaries gained tempo and key, and the ones made
   *  before have neither until remade). No entry's use is counted; a call while one runs joins
   *  it. Resolves to how many summaries changed. */
  refreshSummaries(stale: (s: S) => boolean, perTick = 8): Promise<number> {
    if (this.refreshing) return this.refreshing;
    const keys = [...this.load()].filter(([, e]) => stale(e.s)).map(([k]) => k);
    if (keys.length === 0) return Promise.resolve(0);
    this.refreshing = new Promise((resolve) => {
      let changed = 0;
      const step = (): void => {
        for (const key of keys.splice(0, perTick)) {
          const entry = this.index?.get(key);
          if (!entry || !stale(entry.s)) continue;
          try {
            const raw = this.readEntry(key);
            if (raw.key !== key || raw.v == null) continue;
            entry.s = this.o.summarize(raw.v);
            changed++;
          } catch {
            // a missing or foreign file: the next get forgets the entry
          }
        }
        if (keys.length > 0) {
          setImmediate(step);
          return;
        }
        if (changed > 0) this.scheduleWrite();
        this.refreshing = null;
        resolve(changed);
      };
      setImmediate(step);
    });
    return this.refreshing;
  }

  /** Every entry, the legacy file too (Settings' Clear). */
  clear(): void {
    this.index = new Map();
    this.bumped = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    for (const f of [
      this.folder,
      this.indexFile,
      ...(this.o.legacyFile ? [join(this.o.dir(), this.o.legacyFile)] : []),
    ]) {
      try {
        rmSync(f, { recursive: true, force: true });
      } catch {
        // nothing there
      }
    }
  }

  stats(): { entries: number; bytes: number } {
    const index = this.load();
    let bytes = 0;
    for (const e of index.values()) bytes += e.bytes;
    try {
      bytes += statSync(this.indexFile).size;
    } catch {
      // not written yet
    }
    return { entries: index.size, bytes };
  }

  flush(): void {
    if (!this.timer && !this.bumped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.writeIndex();
  }

  private scheduleWrite(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.writeIndex();
    }, writeDelay(this.load().size));
  }

  private writeIndex(): void {
    if (!this.index) return;
    this.bumped = false;
    try {
      mkdirSync(this.o.dir(), { recursive: true });
      const tmp = `${this.indexFile}.tmp`;
      writeFileSync(tmp, JSON.stringify({ version: VERSION, entries: [...this.index] }));
      renameSync(tmp, this.indexFile);
    } catch {
      // best-effort, like every cache: the store still works in memory and on its files
    }
  }
}
