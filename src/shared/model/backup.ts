// A backup: a person's own things in one file, to keep or to take to another computer
// (main/data/backup writes and restores it).

/** What a backup holds, as its restore is confirmed. */
export interface BackupSummary {
  /** When it was saved. */
  made: number;
  playlists: number;
  favorites: number;
  /** The listening record's lines. */
  plays: number;
}

/** A backup file opened: what it holds, or why it can't be restored. */
export type BackupOpened = BackupSummary | { cant: "not-a-backup" | "later" | "unreadable" };
