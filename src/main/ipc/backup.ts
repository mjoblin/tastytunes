import { app, BrowserWindow, dialog } from "electron";
import { readFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { IPC } from "@shared/ipc";
import type { AppSettings, BackupOpened } from "@shared/model";
import { version } from "../../../package.json";
import { broadcastArtistPicture, broadcastListening, broadcastPlayStats } from "../app/broadcast";
import { handle } from "../app/guard";
import { deviceManager } from "../app/runtime";
import { getMainWindow } from "../app/windows";
import { choiceKeys, choiceOf } from "../data/artistChoices";
import { makeBackup, readBackup, restoreBackup, summaryOf, type Backup } from "../data/backup";
import { atomicWriteFileSync } from "../data/jsonStore";
import { getSettings } from "../data/persist";
import { playStatsFromRecord } from "../data/playStats";
import * as mediaIndex from "../media/mediaIndex";
import { settingsChanged } from "./settings";

/** The backup opened, waiting for its restore to be confirmed. */
let opened: Backup | null = null;
/** Where the dialogs start: the folder the last backup was saved to or opened from. */
let folder: string | null = null;

const day = (now: Date): string =>
  [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((n) => String(n).padStart(2, "0"))
    .join("-");

/** A person's own things saved to a file and brought back (data/backup): the dialogs, and telling
 *  every window what came back. */
export function registerBackupIpc(): void {
  const parent = (): BrowserWindow | null => BrowserWindow.getFocusedWindow() ?? getMainWindow();

  handle(IPC.backupSave, async () => {
    const opts = {
      title: "Save a backup",
      defaultPath: join(
        folder ?? app.getPath("documents"),
        `TastyTunes Backup ${day(new Date())}.json`,
      ),
      filters: [{ name: "TastyTunes backup", extensions: ["json"] }],
    };
    const win = parent();
    const picked = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
    if (picked.canceled || !picked.filePath) return null;
    folder = dirname(picked.filePath);
    // whole or not at all: a backup cut short by a full disk is worse than none
    atomicWriteFileSync(picked.filePath, JSON.stringify(await makeBackup(version)));
    return basename(picked.filePath);
  });

  handle(IPC.backupOpen, async (): Promise<BackupOpened | null> => {
    opened = null;
    const opts = {
      title: "Choose a backup",
      buttonLabel: "Choose",
      defaultPath: folder ?? app.getPath("documents"),
      properties: ["openFile" as const],
      filters: [{ name: "TastyTunes backup", extensions: ["json"] }],
    };
    const win = parent();
    const picked = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    const path = picked.canceled ? null : picked.filePaths[0];
    if (!path) return null;
    folder = dirname(path);
    let read: ReturnType<typeof readBackup>;
    try {
      read = readBackup(await readFile(path, "utf-8"));
    } catch {
      return { cant: "unreadable" };
    }
    if (typeof read === "string") return { cant: read };
    opened = read;
    return summaryOf(read);
  });

  handle(IPC.backupRestore, () => {
    const b = opened;
    opened = null;
    if (!b) throw new Error("no backup is open");
    const was = getSettings();
    const pictures = new Map(choiceKeys().map((k) => [k, JSON.stringify(choiceOf(k))]));
    try {
      restoreBackup(b);
    } finally {
      // whatever came back is told, a restore that stopped partway too
      deviceManager.collections.restored();
      mediaIndex.arrivalsChanged();
      const next = getSettings();
      settingsChanged(changedSettings(was, next), was, next);
      for (const k of choiceKeys())
        if (pictures.get(k) !== JSON.stringify(choiceOf(k))) broadcastArtistPicture(k);
      broadcastListening();
      void playStatsFromRecord().then(broadcastPlayStats);
    }
  });
}

/** The settings that differ after a restore, as a window's patch would name them. */
function changedSettings(was: AppSettings, next: AppSettings): Partial<AppSettings> {
  const differs = (k: string): boolean =>
    JSON.stringify(was[k as keyof AppSettings]) !== JSON.stringify(next[k as keyof AppSettings]);
  return Object.fromEntries(Object.entries(next).filter(([k]) => differs(k)));
}
