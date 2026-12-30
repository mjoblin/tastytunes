import { isRecord } from "@shared/guards";
import { nameKey } from "@shared/keys";
import {
  favoriteKey,
  playlistItemKey,
  sameCopyLength,
  type AppSettings,
  type Favorite,
  type PlaylistItem,
} from "@shared/model";

// WHAT A RESTORE MAKES OF EACH FILE (0.20.0): the file as it stands here and the backup's, both as
// a file holds them (a later version's rows and fields among them), to the file to write. A restore
// adds: nothing here is removed, whatever the backup lacks, and settings go back to the backup's.
// Restoring the same backup twice changes nothing the second time. Pure, so every rule is tested
// without a file; the written file is then read as any saved file is, with every check a launch
// makes (data/savedChecks), so a row that isn't one is set aside there and not here.

type Row = Record<string, unknown>;

/** The rows of a list file, whether bare or in the object a later version may wrap one in. */
export function rowsOf(file: unknown): unknown[] {
  if (Array.isArray(file)) return file;
  return isRecord(file) && Array.isArray(file.items) ? file.items : [];
}

/** The list written back in the form it had here; with nothing here, in the backup's. */
function withRows(here: unknown, theirs: unknown, rows: unknown[]): unknown {
  if (isRecord(here) && Array.isArray(here.items)) return { ...here, items: rows };
  if (rowsOf(here).length === 0 && isRecord(theirs) && Array.isArray(theirs.items))
    return { ...theirs, items: rows };
  return rows;
}

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const time = (v: unknown): number => (typeof v === "number" ? v : 0);

/** What a row is, for telling whether it is here already: `key` of one this version reads, else the
 *  row itself. */
function idOf(row: unknown, key: (r: Row) => string): string {
  if (isRecord(row)) {
    try {
      return key(row);
    } catch {
      // a row this version doesn't read
    }
  }
  return JSON.stringify(row);
}

const heartId = (row: unknown): string => idOf(row, (r) => favoriteKey(r as unknown as Favorite));

/** The favorites here, and the backup's that aren't, newest first. */
export function mergeFavorites(here: unknown, theirs: unknown): unknown {
  const mine = rowsOf(here);
  const have = new Set(mine.map(heartId));
  const added = rowsOf(theirs).filter((r) => !have.has(heartId(r)));
  if (added.length === 0) return here;
  const at = (r: unknown): number => (isRecord(r) ? time(r.addedAt) : 0);
  return withRows(
    here,
    theirs,
    [...mine, ...added].sort((a, b) => at(b) - at(a)),
  );
}

/** What a playlist is to its reader: its name and its tracks, in order. */
const listContent = (p: Row): string =>
  JSON.stringify([
    p.name,
    (Array.isArray(p.items) ? p.items : []).map((i) =>
      idOf(i, (r) => playlistItemKey(r as unknown as PlaylistItem)),
    ),
  ]);

/** The playlists here, and the backup's: one that isn't here comes back; one edited since here
 *  keeps its edits, the backup's beside it under its name with "(backup)"; one the backup has a
 *  later edit of takes that. */
export function mergePlaylists(here: unknown, theirs: unknown): unknown {
  const rows = [...rowsOf(here)];
  const at = (id: string): number => rows.findIndex((r) => isRecord(r) && r.id === id);
  let changed = false;
  for (const p of rowsOf(theirs)) {
    if (!isRecord(p) || typeof p.id !== "string") {
      if (rows.some((r) => JSON.stringify(r) === JSON.stringify(p))) continue;
      rows.push(p);
      changed = true;
      continue;
    }
    const i = at(p.id);
    const mine = i < 0 ? null : (rows[i] as Row);
    if (mine && listContent(mine) === listContent(p)) continue;
    if (!mine) rows.push(p);
    else if (time(p.updatedAt) > time(mine.updatedAt)) rows[i] = p;
    else {
      // named by its edit, so the same backup restored again finds it here
      const id = `${p.id}-${time(p.updatedAt)}`;
      if (at(id) >= 0) continue;
      rows.push({ ...p, id, name: `${text(p.name)} (backup)` });
    }
    changed = true;
  }
  return changed ? withRows(here, theirs, rows) : here;
}

/** The pictures chosen for artists: the later choice of two for one artist. */
export function mergeArtistChoices(here: unknown, theirs: unknown): unknown {
  const out: Row = isRecord(here) ? { ...here } : {};
  for (const [name, c] of Object.entries(isRecord(theirs) ? theirs : {})) {
    const key = name in out ? name : nameKey(name);
    const mine = out[key];
    if (!isRecord(mine) || (isRecord(c) && time(c.at) > time(mine.at))) out[key] = c;
  }
  return out;
}

const matchesOf = (e: unknown): Row[] => (Array.isArray(e) ? e : [e]).filter(isRecord);

/** The releases albums are matched to: a copy with no match here takes the backup's, and one a
 *  person chose there stands against a match nobody chose, or an earlier choice. */
export function mergeAlbumMatches(here: unknown, theirs: unknown): unknown {
  const out: Row = isRecord(here) ? { ...here } : {};
  for (const [key, e] of Object.entries(isRecord(theirs) ? theirs : {})) {
    if (!(key in out)) {
      out[key] = e;
      continue;
    }
    // an entry of a later version's stands against anything, as it does for a choice made here
    if (!matchesOf(out[key]).every((h) => typeof h.how === "string" && typeof h.at === "number"))
      continue;
    // the copy's track count is in its key (shared/model/copies)
    const tracks = Number(key.split("|").at(-3)) || 1;
    let list = matchesOf(out[key]);
    let changed = false;
    for (const m of matchesOf(e)) {
      const secs = typeof m.secs === "number" ? m.secs : null;
      const mine = list.find((h) =>
        sameCopyLength(typeof h.secs === "number" ? h.secs : null, { secs, tracks }),
      );
      if (mine && !(m.chosen === true && (mine.chosen !== true || time(m.at) > time(mine.at))))
        continue;
      list = [...list.filter((h) => h !== mine), m];
      changed = true;
    }
    if (changed) out[key] = list.length === 1 ? list[0] : list;
  }
  return out;
}

/** The day each album arrived: a day known on either side, the earlier of two. */
export function mergeArrivals(here: unknown, theirs: unknown): unknown {
  const out: Row = isRecord(here) ? { ...here } : {};
  for (const [udn, s] of Object.entries(isRecord(theirs) ? theirs : {})) {
    const mine = out[udn];
    if (!isRecord(mine) || !isRecord(mine.keys)) {
      if (!(udn in out)) out[udn] = s;
      continue;
    }
    if (!isRecord(s) || !isRecord(s.keys)) continue;
    const keys: Row = { ...mine.keys };
    for (const [k, day] of Object.entries(s.keys)) {
      const had = keys[k];
      if (!(k in keys)) keys[k] = day;
      else if (typeof had === "number" && typeof day === "number" && day > 0)
        keys[k] = had > 0 ? Math.min(had, day) : day;
    }
    const since = [mine.since, s.since].filter((v): v is number => typeof v === "number");
    out[udn] = { ...s, ...mine, since: Math.min(...since), keys };
  }
  return out;
}

/**
 * THE SETTINGS THAT ARE THIS COMPUTER'S, never in a backup nor taken from one: where its streamer
 * is, what it lets other devices reach (agents and second screens, whose keys no backup holds
 * either), its folders, its windows, and what it has already been shown.
 */
export const THIS_COMPUTERS = [
  "lastHost",
  "knownDevices",
  "mcp",
  "displayServer",
  "displayControl",
  "displayControlVolume",
  "displayControlPresets",
  "agentExportFolder",
  "mainBounds",
  "miniBounds",
  "mainZoom",
  "settingsTab",
  "trayTab",
  "deviceTab",
  "diagnosticsTab",
  "linerTab",
  "diagnosticsHeight",
  "panelWidth",
  "screenWidths",
  "tipNext",
  "trayCloseNoticeShown",
  "resumeDismissedAt",
  "updateSnooze",
  "updateNotified",
] as const satisfies readonly (keyof AppSettings)[];

/** The settings kept by a slot, a station or a scene: each side's, the backup's of one on both. */
const BY_KEY = [
  "presetVolumes",
  "presetVolumeNames",
  "queueSignatures",
  "presetArtists",
  "stationLogos",
  "recentlyAddedLists",
  "displaySceneSettings",
] as const satisfies readonly (keyof AppSettings)[];

/** The settings that are lists of a person's things, by what names each. */
const LISTS = { schedules: "id", eqPresets: "name" } as const satisfies Partial<
  Record<keyof AppSettings, string>
>;

/** The settings a backup holds: all but this computer's, and never a token an old file may still
 *  carry (they live in the secrets store). */
export function settingsForBackup(file: unknown): Row {
  const out: Row = isRecord(file) ? { ...file } : {};
  for (const key of [...THIS_COMPUTERS, "lbToken"]) delete out[key];
  return out;
}

/** The settings as the backup had them, over this computer's own. `theirs` has been held to each
 *  setting's kind (data/savedChecks checkSettingsKinds), so a value of the wrong kind costs nothing
 *  here. The volume limit is the lower of the two: a restore never lets the volume go higher than
 *  either allowed. */
export function mergeSettings(here: Row, theirs: Row): Row {
  const from = settingsForBackup(theirs);
  const out: Row = { ...here, ...from };
  for (const key of BY_KEY)
    if (isRecord(here[key]) && isRecord(from[key])) out[key] = { ...here[key], ...from[key] };
  // a level holds by the name of the preset it was set for: the backup's level never takes the name
  // kept here for another
  if (isRecord(from.presetVolumes) && isRecord(out.presetVolumeNames)) {
    const names = { ...out.presetVolumeNames };
    const theirNames = isRecord(from.presetVolumeNames) ? from.presetVolumeNames : {};
    for (const key of Object.keys(from.presetVolumes)) if (!(key in theirNames)) delete names[key];
    out.presetVolumeNames = names;
  }
  for (const [key, by] of Object.entries(LISTS)) {
    const mine = here[key];
    const added = from[key];
    if (!Array.isArray(mine) || !Array.isArray(added)) continue;
    const rows = [...(mine as unknown[])];
    for (const row of added as unknown[]) {
      const i = rows.findIndex((r) => isRecord(r) && isRecord(row) && r[by] === row[by]);
      if (i < 0) rows.push(row);
      else rows[i] = row;
    }
    out[key] = rows;
  }
  const limits = [here.volumeLimitPercent, from.volumeLimitPercent].filter(
    (v): v is number => typeof v === "number",
  );
  if (limits.length > 0) out.volumeLimitPercent = Math.min(...limits);
  return out;
}

// ------------------------------------------------------------------ the listening record

/** A line of the record as far as a restore reads it; null for one that isn't an event. */
function eventOf(line: string): (Row & { at: number; kind: string }) | null {
  try {
    const e: unknown = JSON.parse(line);
    return isRecord(e) && typeof e.at === "number" && typeof e.kind === "string"
      ? (e as Row & { at: number; kind: string })
      : null;
  } catch {
    return null;
  }
}

const linesOf = (file: string): string[] => file.split("\n").filter((l) => l.trim() !== "");

/** What an event was of, and where: two of one thing on one streamer at once are one listen, kept
 *  by two computers. */
const heard = (e: Row & { kind: string }): string =>
  JSON.stringify(
    [e.kind, e.streamer, e.title, e.artist, e.album, e.station].map((v) =>
      typeof v === "string" ? nameKey(v) : null,
    ),
  );

/** How far two may overlap and still be one after the other (a play's time is rounded). */
const OVERLAP_MS = 5_000;
/** How near two of a kind with no length (a station's announced track) are the same one. */
const SAME_MOMENT_MS = 60_000;

function sameListen(a: Row & { at: number }, b: Row & { at: number }): boolean {
  const ends = (e: Row & { at: number }): number => e.at + time(e.playedSeconds) * 1000;
  if (ends(a) === a.at && ends(b) === b.at) return Math.abs(a.at - b.at) < SAME_MOMENT_MS;
  return Math.min(ends(a), ends(b)) - Math.max(a.at, b.at) > OVERLAP_MS;
}

/**
 * A year of the listening record with the backup's lines added: each that isn't here, and isn't a
 * listen here from another computer on the same streamer, in the order they were played (a reader
 * may take the last line for the latest). Every line is kept as it was written, one here that can't
 * be read at its place. Null when there is nothing to add, so the file is left alone.
 */
export function mergeYear(here: string, theirs: string): { file: string; added: number } | null {
  const mine = linesOf(here);
  const have = new Set(mine);
  const played = new Map<string, Array<Row & { at: number }>>();
  let last = 0;
  const placed = mine.map((line) => {
    const e = eventOf(line);
    if (e) {
      const of = heard(e);
      const list = played.get(of);
      if (list) list.push(e);
      else played.set(of, [e]);
      last = e.at;
    }
    return { at: e?.at ?? last, line };
  });
  const added: Array<{ at: number; line: string }> = [];
  for (const line of linesOf(theirs)) {
    if (have.has(line)) continue;
    const e = eventOf(line);
    if (!e || played.get(heard(e))?.some((h) => sameListen(h, e))) continue;
    have.add(line);
    added.push({ at: e.at, line });
  }
  if (added.length === 0) return null;
  const all = [...placed, ...added].sort((a, b) => a.at - b.at);
  return { file: `${all.map((l) => l.line).join("\n")}\n`, added: added.length };
}
