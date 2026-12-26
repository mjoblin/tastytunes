import {
  chmodSync,
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname } from "node:path";
import { keepAsFound, noteSaved, readSaved, saveFailed } from "./savedFiles";

// The one JSON-persistence layer for the local data files (favorites,
// playlists, recents, settings, the media index). Deliberately electron-free
// so it can be crash-tested in plain node — paths arrive as thunks because
// app.getPath isn't ready at import time.

/**
 * Write-then-RENAME, never write-in-place.
 *
 * A plain writeFileSync over the live file truncates it first — a crash (or
 * power loss) mid-write leaves favorites/playlists/history as half a JSON
 * file, and there is no recovery path for user data. Writing a sibling temp
 * file and renaming it into place is atomic on the same filesystem: the live
 * file is always either the old complete content or the new complete content.
 * The temporary file is synced to disk before the rename (0.16.0): without it, a
 * power cut seconds after a save can leave the renamed file empty on NTFS, XFS,
 * exFAT and FAT, and the reader would then move it aside and start the settings,
 * schedules or playlists fresh. (The directory isn't synced: a lost rename leaves
 * the old complete file, which is the outcome the rename already promises.) A
 * `mode` (the secrets store's 0600) applies to the temporary file before any data
 * reaches it.
 */
export function atomicWriteFileSync(path: string, data: string | Uint8Array, mode?: number): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  try {
    // a mode given holds from the first byte (0.15.0, the secrets store): a temporary file a crash
    // left behind would keep its own mode, so it goes first; the chmod makes the mode exact
    // whatever the umask took
    if (mode != null) rmSync(tmp, { force: true });
    const fd = openSync(tmp, "w", mode);
    try {
      // writeFileSync, never one writeSync: a disk filling midway answers a single write short,
      // without an error, and the short file would be renamed over the whole one
      writeFileSync(fd, data);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    if (mode != null) chmodSync(tmp, mode);
    renameSync(tmp, path);
  } catch (err) {
    try {
      unlinkSync(tmp);
    } catch {
      /* never existed, or the rename already consumed it */
    }
    throw err;
  }
}

/** What a rename meets on Windows while an antivirus, the search indexer or a sync client such as
 *  OneDrive holds either file. */
export const HELD: ReadonlySet<string> = new Set(["EPERM", "EACCES", "EBUSY"]);

/** Whether a save failed because something holds the file. A folder that can't be written to fails
 *  before the rename, with the same codes, and waiting doesn't mend it. */
function heldByAnother(err: unknown): boolean {
  const { code, syscall } = err as NodeJS.ErrnoException;
  return syscall === "rename" && code != null && HELD.has(code);
}

/** How long a save waits before each new try while something holds its file. */
export const SAVE_WAITS_MS = [100, 400, 1500, 5000];

/** A save whose file something holds: the newest contents, still to be written. */
interface Waiting {
  data: string;
  tries: number;
  failed(err: unknown): void;
  timer?: ReturnType<typeof setTimeout>;
}
const waiting = new Map<string, Waiting>();

/**
 * A SAVE THAT WAITS ITS TURN (0.20.0): atomicWriteFileSync, and while something else holds the file
 * the contents are kept and tried again after each of SAVE_WAITS_MS, without holding up the app,
 * and once more at quit (saveWaiting). Saved once only, a change made at that moment stayed in
 * memory and was gone at quit. A newer save of the same file takes the older one's place. `failed`
 * is told once it is given up, or at once for any other failure.
 */
export function saveFile(path: string, data: string, failed: (err: unknown) => void): void {
  clearTimeout(waiting.get(path)?.timer);
  waiting.delete(path);
  trySave(path, { data, tries: 0, failed });
}

function trySave(path: string, save: Waiting): void {
  try {
    atomicWriteFileSync(path, save.data);
    waiting.delete(path);
  } catch (err) {
    const held = heldByAnother(err);
    if (held) waiting.set(path, save);
    else waiting.delete(path);
    const wait = held ? SAVE_WAITS_MS[save.tries++] : undefined;
    if (wait === undefined) save.failed(err);
    else save.timer = setTimeout(() => trySave(path, save), wait);
  }
}

/** A file written now, whole or not at all: a throw when it can't be, and a save still waiting for
 *  the file let go, so its older contents don't follow (a backup restored). */
export function writeNow(path: string, data: string): void {
  atomicWriteFileSync(path, data);
  clearTimeout(waiting.get(path)?.timer);
  waiting.delete(path);
}

/** At quit: every save still waiting for its file, tried a last time. */
export function saveWaiting(): void {
  for (const [path, save] of waiting) {
    clearTimeout(save.timer);
    try {
      atomicWriteFileSync(path, save.data);
    } catch (err) {
      noteSaved("error", `${basename(path)} couldn't be saved at quit (${String(err)})`);
    }
  }
  waiting.clear();
}

/** A saved file as a backup takes it and a restore changes it (data/backup). */
export interface SavedPart {
  /** What the file holds, a later version's rows among it, as it would be written now. */
  raw(): unknown;
  /** The file written as `change` makes it from that, then read again with every check a launch's
   *  read has. A throw when it couldn't be read this session or can't be written, the file and the
   *  app's copy of it left as they were. */
  reread(change: (file: unknown) => unknown): void;
}

/**
 * A cached, atomically-persisted JSON file — the load/save half that
 * favorites.ts and playlists.ts used to hand-roll identically. `load` turns
 * whatever was parsed (or undefined, for a missing file or one moved aside) into
 * a valid T, naming in `setAside` whatever it left out (data/savedChecks); domain
 * logic (sorting, bounds, healing) stays in the owning store, ON TOP of get/set.
 * The read goes through data/savedFiles (0.16.0): a file that isn't JSON is moved
 * aside before anything writes, one that can't be read is never written over this
 * session, and when a load sets anything aside the file as it was is copied aside
 * first. Stores whose load is itself domain-heavy (recents' upgrade + collapse
 * pass, settings' nested-default backfill) keep their own flow and take just
 * saveFile (settings reads through savedFiles too).
 */
export function jsonFileStore<T>(opts: {
  /** Lazy: app.getPath('userData') isn't available at import time. */
  pathOf(): string;
  /** For the persist-failure log line. */
  scope: string;
  load(parsed: unknown, setAside: string[]): T;
  /** What is written for `next`: the rows a load carried through put back (data/savedChecks
   *  withCarried); `next` itself when absent. */
  encode?(next: T): unknown;
  /** What the load kept out of the app but carried through, for the log. */
  kept?(): readonly string[];
  /** The reader's name for the file ("your favorites"): a failed save is then said in the
   *  windows too (data/savedFiles saveFailed); without one it is a log line. */
  said?: string;
}): { get(): T; set(next: T): T; readWhole(): boolean } & SavedPart {
  let cached: T | null = null;
  // a file that couldn't be read is never written over this session (data/savedFiles)
  let unreadable = false;
  let whole = false;
  let failedSaid = false;
  return {
    get() {
      if (cached !== null) return cached;
      const path = opts.pathOf();
      const read = readSaved(path);
      unreadable = read.state === "unreadable";
      const setAside: string[] = [];
      cached = opts.load(read.state === "read" ? read.parsed : undefined, setAside);
      whole = read.state === "read" && setAside.length === 0;
      keepAsFound(path, setAside);
      for (const what of opts.kept?.() ?? []) noteSaved("info", `${basename(path)}: ${what}`);
      return cached;
    },
    /** Whether this session's load read the file, all of it: not missing, moved aside,
     *  unreadable, or with anything set aside. A store that deletes what its file doesn't name
     *  (artist pictures) does so only then. */
    readWhole() {
      this.get();
      return whole;
    },
    raw() {
      const now = this.get();
      return opts.encode ? opts.encode(now) : now;
    },
    reread(change) {
      const now = this.raw();
      if (unreadable) throw new Error(`${opts.scope} couldn't be read this session`);
      const next = change(now);
      // `now` itself: nothing to change
      if (next === now) return;
      writeNow(opts.pathOf(), JSON.stringify(next));
      cached = null;
      this.get();
    },
    set(next: T) {
      cached = next;
      if (unreadable) return next;
      const json = JSON.stringify(opts.encode ? opts.encode(next) : next);
      saveFile(opts.pathOf(), json, (err) => {
        console.error(`failed to persist ${opts.scope}`, err);
        if (!failedSaid) {
          failedSaid = true;
          if (opts.said) saveFailed(opts.said, err);
          else noteSaved("error", `${opts.scope} couldn't be saved (${String(err)})`);
        }
      });
      return next;
    },
  };
}
