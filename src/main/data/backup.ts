import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { errorMessage, isRecord } from "@shared/guards";
import type { BackupSummary } from "@shared/model";
import { savedArrivals } from "./albumArrivals";
import { savedMatches } from "./albumMatches";
import { pickedFiles, restorePicked, savedArtistChoices } from "./artistChoices";
import {
  mergeAlbumMatches,
  mergeArrivals,
  mergeArtistChoices,
  mergeFavorites,
  mergePlaylists,
  mergeSettings,
  rowsOf,
  settingsForBackup,
} from "./backupMerge";
import { savedFavorites } from "./favorites";
import type { SavedPart } from "./jsonStore";
import { listeningRecord } from "./listeningRecord";
import { savedSettings } from "./persist";
import { savedPlaylists } from "./playlists";
import { checkSettingsKinds } from "./savedChecks";
import { KEEP, noteSaved, stamp } from "./savedFiles";

/**
 * A BACKUP (0.20.0): a person's own things in one file, theirs to keep or to take to another
 * computer: playlists, favorites, the listening record, the pictures and releases they chose, when
 * their albums arrived, schedules, and settings (preset levels and EQ presets among them). Never in
 * it: a saved key or token (data/secrets, which another computer couldn't open), what is this
 * computer's own (backupMerge THIS_COMPUTERS), and what the app can look up or build again.
 *
 * The file is JSON, each of the app's files in it as the app writes it, so whatever reads those
 * reads these, a later version's rows among them. BACKUP_FORMAT is promised from 1.0: within it
 * parts and fields are only added.
 *
 * A RESTORE ADDS (backupMerge has each file's rule): each file is written as the two make it, then
 * read again with the checks a launch makes, so nothing waits for a restart. The files as they were
 * are kept first, in before-restore/. It may be run again: a restore that stopped partway is
 * finished by another.
 */
export const BACKUP_FORMAT = "tastytunes.backup/1";

export interface Backup {
  format: typeof BACKUP_FORMAT;
  /** The version that saved it, and when. */
  app: string;
  made: string;
  /** The app's files by name, each as it holds it. */
  files: Record<string, unknown>;
  /** The kept artist pictures, by file name, in base64. */
  pictures: Record<string, string>;
  /** The listening record, by year, its lines as they are. */
  history: Record<string, string>;
}

/** Each file a backup holds, and what a restore makes of it. The choices follow the pictures they
 *  name; the settings come last, since they switch things on. */
const PARTS: ReadonlyArray<{
  name: string;
  part: SavedPart;
  merge(here: unknown, theirs: unknown): unknown;
}> = [
  { name: "playlists.json", part: savedPlaylists, merge: mergePlaylists },
  { name: "favorites.json", part: savedFavorites, merge: mergeFavorites },
  { name: "artist-choices.json", part: savedArtistChoices, merge: mergeArtistChoices },
  { name: "album-matches.json", part: savedMatches, merge: mergeAlbumMatches },
  { name: "album-arrivals.json", part: savedArrivals, merge: mergeArrivals },
  {
    name: "settings.json",
    part: savedSettings,
    merge: (here, theirs) =>
      mergeSettings(here as Record<string, unknown>, checkSettingsKinds(asRecord(theirs), [])),
  },
];

const asRecord = (v: unknown): Record<string, unknown> => (isRecord(v) ? v : {});

export async function makeBackup(version: string, now = new Date()): Promise<Backup> {
  const files = Object.fromEntries(PARTS.map(({ name, part }) => [name, part.raw()]));
  files["settings.json"] = settingsForBackup(files["settings.json"]);
  return {
    format: BACKUP_FORMAT,
    app: version,
    made: now.toISOString(),
    files,
    pictures: Object.fromEntries(
      Object.entries(pickedFiles()).map(([f, bytes]) => [f, bytes.toString("base64")]),
    ),
    history: await listeningRecord.files(),
  };
}

/** A backup's text read: the backup, or why it isn't one this version restores. */
export function readBackup(text: string): Backup | "not-a-backup" | "later" {
  let b: unknown;
  try {
    b = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return "not-a-backup";
  }
  if (!isRecord(b) || typeof b.format !== "string") return "not-a-backup";
  if (b.format !== BACKUP_FORMAT)
    return /^tastytunes\.backup\/\d+$/.test(b.format) ? "later" : "not-a-backup";
  const strings = (v: unknown): Record<string, string> =>
    Object.fromEntries(
      Object.entries(asRecord(v)).filter((e): e is [string, string] => typeof e[1] === "string"),
    );
  return {
    format: BACKUP_FORMAT,
    app: typeof b.app === "string" ? b.app : "",
    made: typeof b.made === "string" ? b.made : "",
    files: asRecord(b.files),
    pictures: strings(b.pictures),
    history: strings(b.history),
  };
}

export function summaryOf(b: Backup): BackupSummary {
  const lines = (year: string): number => year.split("\n").filter((l) => l.trim() !== "").length;
  return {
    made: Date.parse(b.made) || 0,
    playlists: rowsOf(b.files["playlists.json"]).length,
    favorites: rowsOf(b.files["favorites.json"]).length,
    plays: Object.values(b.history).reduce((n, year) => n + lines(year), 0),
  };
}

/** The files a restore may change, as they are, in before-restore/<when>/: the last KEEP kept. */
function keepBeforeRestore(now: Date): void {
  const root = app.getPath("userData");
  const all = join(root, "before-restore");
  const into = join(all, stamp(now));
  mkdirSync(join(into, "history"), { recursive: true });
  for (const { name } of PARTS)
    if (existsSync(join(root, name))) copyFileSync(join(root, name), join(into, name));
  const history = join(root, "history");
  if (existsSync(history))
    for (const f of readdirSync(history).filter((n) => n.endsWith(".jsonl")))
      copyFileSync(join(history, f), join(into, "history", f));
  for (const old of readdirSync(all).sort().reverse().slice(KEEP))
    rmSync(join(all, old), { recursive: true, force: true });
}

/** The backup restored (see the top of this file). A throw, with nothing touched, when the files here
 *  can't be kept first; and one when any of it couldn't be restored, once the rest has been: the
 *  log says which. */
export function restoreBackup(b: Backup, now = new Date()): void {
  keepBeforeRestore(now);
  const failed: string[] = [];
  const attempt = (what: string, run: () => void): void => {
    try {
      run();
    } catch (err) {
      failed.push(what);
      noteSaved("error", `the backup's ${what} couldn't be restored (${errorMessage(err)})`);
    }
  };
  attempt("pictures", () => {
    for (const [file, data] of Object.entries(b.pictures))
      if (!restorePicked(file, Buffer.from(data, "base64")))
        noteSaved("warn", `the backup's picture ${file} isn't one TastyTunes kept, left out`);
  });
  attempt("listening history", () => listeningRecord.addFrom(b.history));
  for (const { name, part, merge } of PARTS)
    if (name in b.files) attempt(name, () => part.reread((here) => merge(here, b.files[name])));
  noteSaved(
    "info",
    `a backup from ${b.made || "an unknown day"} (v${b.app}) restored; the files as they were are in before-restore/${stamp(now)}`,
  );
  if (failed.length > 0) throw new Error(`not restored: ${failed.join(", ")}`);
}
