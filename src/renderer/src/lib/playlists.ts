import {
  type Playlist,
  type PlaylistActivation,
  type PlaylistItem,
  withoutAppended,
} from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { undoable } from "@/lib/undoStep";

/**
 * Activate a playlist — replace the streamer's queue with it — and TELL the
 * user how it went.
 *
 * Shared by the Playlists screen and unified search (the lib/recents pattern:
 * one helper so the outcome reporting can't belong to only one surface). The
 * reporting is the point of the wrapper. Activation replaces the QUEUE — an
 * effect you can't see from either surface — so the outcome toasts with a way
 * there; and rejections (not connected, a run already going, a mid-run network
 * failure) don't ride the command() path, so the api layer's central failure
 * toast never sees them — the catch here is that toast's stand-in. Search
 * originally called tt.playlistActivate with a bare `.catch(() => {})`, which
 * was a Play button that could silently do nothing.
 */
export async function activatePlaylist(p: { id: string; name: string }): Promise<void> {
  const showToast = useStore.getState().showToast;
  let res: PlaylistActivation;
  try {
    res = await tt.playlistActivate(p.id);
  } catch {
    showToast({ kind: "error", text: `Couldn't load “${p.name}”` });
    return;
  }
  const missed = res.missed.length;
  showToast({
    kind: res.added > 0 ? "success" : "error",
    text: res.cancelled
      ? `Stopped. ${res.added} of ${res.total} tracks loaded.`
      : missed > 0
        ? `Loaded ${res.added} of ${res.total} tracks. ${missed} ${missed === 1 ? "wasn't" : "weren't"} found.`
        : `Loaded ${res.added} ${res.added === 1 ? "track" : "tracks"} from “${p.name}”`,
    action: { label: "Open Queue", screen: "queue" },
  });
}

/** A track found again in a playlist, by what it is and where it is kept. */
const sameTrack = (a: PlaylistItem | undefined, b: PlaylistItem): boolean =>
  !!a && a.title === b.title && a.artist === b.artist && a.objectId === b.objectId;
const sameTracks = (a: readonly PlaylistItem[], b: readonly PlaylistItem[]): boolean =>
  a.length === b.length && a.every((x, i) => x.title === b[i].title && x.artist === b[i].artist);
const playlistNow = (id: string): Playlist | undefined =>
  useStore.getState().playlists.find((p) => p.id === id);

// A PLAYLIST'S OWN EDITS, EACH A STEP OF UNDO (lint undo-step). Every way back is into the playlist as
// it is NOW, never the list as it was when edited: one taken out or moved since stays as it was left.

export function renamePlaylist(p: Playlist, name: string): void {
  if (name === p.name) return;
  void tt.playlistRename(p.id, name);
  undoable(`Rename Playlist “${p.name}”`, () => {
    const now = playlistNow(p.id);
    if (now?.name !== name)
      return { refused: `“${name}” has been renamed or deleted since, so it was left as it is.` };
    void tt.playlistRename(p.id, p.name);
  });
}

export function moveInPlaylist(p: Playlist, from: number, to: number): void {
  const item = p.items[from];
  if (!item) return;
  void tt.playlistSetItems(p.id, moved(p.items, from, to));
  undoable(`Move “${item.title}” in Playlist`, () => {
    const now = playlistNow(p.id);
    if (!now) return;
    const at = sameTrack(now.items[to], item) ? to : now.items.findIndex((x) => sameTrack(x, item));
    if (at < 0) return;
    void tt.playlistSetItems(p.id, moved(now.items, at, Math.min(from, now.items.length - 1)));
  });
}

const moved = <T>(list: readonly T[], from: number, to: number): T[] =>
  list.toSpliced(from, 1).toSpliced(to, 0, list[from]);

/** At once, with the offer to put it back: tidying a playlist takes out one after another, and a
 *  question on each would slow the habit to guard the slip. */
export function removeFromPlaylist(p: Playlist, row: number, chosen = p.items[row]): void {
  // the track chosen, wherever it is now: the playlist can change while its menu stands open
  const index = sameTrack(p.items[row], chosen)
    ? row
    : p.items.findIndex((x) => sameTrack(x, chosen));
  const item = p.items[index];
  if (!item) return;
  void tt.playlistSetItems(p.id, p.items.toSpliced(index, 1));
  undoable(
    `Remove “${item.title}” from Playlist`,
    () => {
      const now = playlistNow(p.id);
      if (now) void tt.playlistSetItems(p.id, now.items.toSpliced(index, 0, item));
    },
    { said: `Removed “${item.title}”` },
  );
}

/** The whole playlist is kept for the way back: its name, its tracks and its dates are nowhere to be
 *  read once it is gone. */
export function deletePlaylist(p: Playlist): void {
  void tt.playlistDelete(p.id);
  undoable(`Delete Playlist “${p.name}”`, () => void tt.playlistRestore(p), {
    said: `Deleted “${p.name}”`,
  });
}

/**
 * THE UNDO OF A CREATE OR AN ADD UNDOES ONLY THAT. An undo of a create deletes the playlist only
 * while it is as it was made: once it has been renamed, reordered or added to, the undo keeps it
 * and says so (deleting it would take the edits too, with no undo of its own). An undo of an add
 * takes out what the add appended (withoutAppended), keeping every edit made since.
 */
export async function createPlaylist(name: string, items: PlaylistItem[]): Promise<Playlist> {
  const created = await tt.playlistCreate(name, items);
  undoable(`Create Playlist “${created.name}”`, () => {
    const now = playlistNow(created.id);
    if (!now) return;
    if (now.name !== created.name || !sameTracks(now.items, created.items))
      return { refused: `Kept “${now.name}”, which changed after it was made.` };
    void tt.playlistDelete(created.id);
  });
  return created;
}

export async function addToPlaylist(
  { id, name }: Pick<Playlist, "id" | "name">,
  added: PlaylistItem[],
): Promise<void> {
  await tt.playlistAppend(id, added);
  const n = added.length;
  undoable(`Add ${n} ${n === 1 ? "Track" : "Tracks"} to Playlist “${name}”`, () => {
    const now = playlistNow(id);
    if (now) void tt.playlistSetItems(id, withoutAppended(now.items, added));
  });
}
