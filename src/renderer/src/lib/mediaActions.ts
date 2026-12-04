import { COPY_SECS_SLACK, presetVolumeKey, type MediaNode } from "@shared/model";
import { nameKey } from "@shared/keys";
import { queueWrite, tt } from "@/api";
import { useStore } from "@/store";
import { queueRowFor } from "@/lib/queueJump";
import { refToContentRef, type MediaRef } from "@/lib/mediaRef";

// Shared verbs over MediaRef — the same fast-path-then-content-resolve
// discipline everywhere: stored serverUdn/objectId are HINTS that rot, content
// identity is what actually finds things (the standing rule from favorites,
// playlists and queue undo). Failures toast here, so no surface can wire a
// button that silently does nothing.

/** Resolve a ref to a playable (server, object) pair, hints first. Track-only
 *  on the resolve path — contentResolve finds items, not containers. */
async function resolveRef(ref: MediaRef): Promise<{ serverUdn: string; objectId: string } | null> {
  if (ref.serverUdn && ref.objectId) return { serverUdn: ref.serverUdn, objectId: ref.objectId };
  return tt.contentResolve(refToContentRef(ref)).catch(() => null);
}

/**
 * Open a ref's place in the Library: an album lands on itself, a track lands
 * on its ALBUM with the track scrolled to and flashed (every list
 * that holds a ref can now lead back to where it came from:
 * favorites, queue, playlists, recents, the Info modal). Content-resolved
 * through the library index (mediaNodeInfo), hints first; the album is the
 * resolved track's parent container, or the index's album by title when a
 * server gives tracks no parent. True if the Library was pointed somewhere;
 * a miss toasts and leaves you where you are.
 */
/** Land the Library on an ARTIST by name: their page over the Artists lens (2026-10-11; the
 *  lens focused on them before), reachable from every row that shows a name (NameLine), Now
 *  Playing, History and Search. */
export function openArtistInLibrary(artist: string): void {
  useStore.getState().openArtistInLibrary(artist);
}

export async function openRefInLibrary(ref: MediaRef): Promise<boolean> {
  const s = useStore.getState();
  const miss = (): false => {
    s.showToast({ kind: "error", text: `Couldn't find “${ref.title}” in the library` });
    return false;
  };
  if (ref.kind !== "track" && ref.kind !== "album") return miss();
  const byContent = {
    kind: ref.kind,
    title: ref.title,
    artist: ref.artist,
    album: ref.album,
    artUrl: ref.artUrl,
  };
  // an act: the Library navigates to the id, so it must answer on the server now. A track asks
  // by its id and length first, which the lookup already knew how to use: by title alone, of two
  // tracks with one title on one album the first always won (twin tracks, 0.12.0-rc.3); by
  // content alone, as before, when that finds nothing (an id rotted, a length the server rounds)
  const exact =
    ref.kind === "track"
      ? await tt
          .mediaNodeInfo(
            {
              ...byContent,
              serverUdn: ref.serverUdn,
              objectId: ref.objectId,
              durationSecs: ref.durationSecs,
            },
            "act",
          )
          .catch(() => null)
      : null;
  const info = exact ?? (await tt.mediaNodeInfo(byContent, "act").catch(() => null));
  const node = info?.node;
  if (!node?.serverUdn) return miss();
  if (ref.kind === "album") {
    // a folder tree's album lands on its folder path (the walk recorded it);
    // a virtual view's on the album alone
    s.openInLibrary({
      serverUdn: node.serverUdn,
      objectId: node.id,
      titlePath: node.titlePath ?? [node.title],
      title: node.title,
    });
    return true;
  }
  const albumTitle = node.album ?? ref.album ?? null;
  if (!albumTitle) return miss();
  // The ALBUM comes from the index's albums pool, never from the track's
  // parentId: a search-built index carries the SEARCH SCOPE as every track's
  // parent — on Asset that is the library-wide "Title" view, 4,551 children —
  // and landing there showed the whole library under the album's name. The
  // parent is only the fallback for a server whose index has
  // no album entity for this track (folder-only libraries).
  const album = await tt
    .mediaNodeInfo(
      {
        kind: "album",
        title: albumTitle,
        artist: node.albumArtist ?? ref.artist,
        artUrl: ref.artUrl,
      },
      "act",
    )
    .catch(() => null);
  // …and it must actually HOLD the track: a title shared by two albums
  // ("Greatest Hits") with the album artist unknown could resolve to the
  // other artist's album (2026-08-23 hardening). The index lists an album's
  // tracks; when it does and ours isn't among them, the parent is the better
  // bet, and a parent that is the search scope is caught by the miss toast
  // rather than by landing on the whole library — see the parentId note.
  const holds = (tracks: MediaNode[] | undefined): boolean =>
    tracks == null ||
    tracks.some(
      (t) =>
        t.title === node.title &&
        (t.durationSecs == null ||
          node.durationSecs == null ||
          Math.abs(t.durationSecs - node.durationSecs) <= 2),
    );
  const albumId =
    album?.node.isContainer && album.node.serverUdn === node.serverUdn && holds(album.tracks)
      ? album.node.id
      : node.parentId;
  if (!albumId) return miss();
  const viaAlbum = album?.node.isContainer && album.node.id === albumId;
  s.openInLibrary({
    serverUdn: node.serverUdn,
    objectId: albumId,
    // the album's folder path when the walk recorded one (the track's is its
    // album folder's, for a folder-only library); the album title alone for a
    // virtual view
    titlePath: (viaAlbum ? album.node.titlePath : null) ?? node.titlePath ?? [albumTitle],
    title: albumTitle,
    track: node.title,
    trackId: node.id,
    trackSecs: node.durationSecs,
  });
  return true;
}

/** A play on its way, by the track it plays: a double click (its first click and the double) or a
 *  second ask before the first landed would insert the track once per ask. */
const playingNow = new Map<string, Promise<boolean>>();

/** Play a track now. True if the command landed; failures are toasted. A second ask for the same
 *  track while the first is on its way is the first (playingNow). */
export function playRefNow(ref: MediaRef): Promise<boolean> {
  const key = JSON.stringify([ref.serverUdn, ref.objectId, ref.title, ref.artist, ref.album]);
  const inFlight = playingNow.get(key);
  if (inFlight) return inFlight;
  const play = playRefNowOnce(ref).finally(() => playingNow.delete(key));
  playingNow.set(key, play);
  return play;
}

async function playRefNowOnce(ref: MediaRef): Promise<boolean> {
  const showToast = useStore.getState().showToast;
  const { serverUdn: hintUdn, objectId: hintId } = ref;
  if (hintUdn && hintId) {
    // the hint first: a failure is a rotted hint and the content resolve
    // follows; a decline at the large-queue ask is the user's answer
    const outcome = await queueWrite(() => tt.mediaQueueAdd(hintUdn, hintId, "PLAY_NOW"));
    if (outcome !== "failed") return outcome === "ok";
  }
  const found = await tt.contentResolve(refToContentRef(ref)).catch(() => null);
  if (!found) {
    showToast({ kind: "error", text: `Couldn't find “${ref.title}” on any server` });
    return false;
  }
  const outcome = await queueWrite(() =>
    tt.mediaQueueAdd(found.serverUdn, found.objectId, "PLAY_NOW"),
  );
  if (outcome === "failed") showToast({ kind: "error", text: `Couldn't play “${ref.title}”` });
  return outcome === "ok";
}

/** Queue a track by ref — play next, append, or replace — hints first, then
 *  content; failures toast (the write-verb rule). */
export async function queueRef(
  ref: MediaRef,
  action: "PLAY_NEXT" | "APPEND" | "REPLACE",
): Promise<boolean> {
  const showToast = useStore.getState().showToast;
  const { serverUdn: hintUdn, objectId: hintId } = ref;
  if (hintUdn && hintId) {
    // the hint first, as playRefNow
    const outcome = await queueWrite(() => tt.mediaQueueAdd(hintUdn, hintId, action));
    if (outcome !== "failed") return outcome === "ok";
  }
  const found = await tt.contentResolve(refToContentRef(ref)).catch(() => null);
  if (!found) {
    showToast({ kind: "error", text: `Couldn't find “${ref.title}” on any server` });
    return false;
  }
  const outcome = await queueWrite(() => tt.mediaQueueAdd(found.serverUdn, found.objectId, action));
  if (outcome === "failed") showToast({ kind: "error", text: `Couldn't queue “${ref.title}”` });
  return outcome === "ok";
}

/** Play an index album from its first track, for surfaces outside the Library
 *  (History's Rediscover shelves): the album's own browse supplies the
 *  container and the track id (the album view's contract), a failure toasts,
 *  a declined large-queue ask stays quiet. */
export async function playAlbumNode(album: MediaNode): Promise<boolean> {
  return playAlbumFrom(album, null);
}

/** An index album played from one of its tracks (the Liner Notes screen's track list): the album
 *  browsed for its own ids (an index's track may carry another fetch's), the track found there by
 *  its id, else its place and title; from the first with no track named. */
export async function playAlbumFrom(album: MediaNode, track: MediaNode | null): Promise<boolean> {
  const udn = album.serverUdn;
  if (!udn) return false;
  const outcome = await queueWrite(async () => {
    const kids = (await tt.mediaBrowse(udn, album.id, [album.title])).filter((k) => !k.isContainer);
    const from =
      (track &&
        (kids.find((k) => k.id === track.id) ??
          kids.find((k) => k.title === track.title && k.trackNumber === track.trackNumber) ??
          kids.find((k) => k.title === track.title))) ||
      kids[0];
    if (from) await tt.mediaQueueAdd(udn, album.id, "PLAY_FROM_HERE", from.id);
    else await tt.mediaQueueAdd(udn, album.id, "REPLACE");
  });
  if (outcome === "failed")
    useStore.getState().showToast({ kind: "error", text: `Couldn't play “${album.title}”` });
  return outcome === "ok";
}

/**
 * A track of the playing album played from a moment in it (the Liner Notes screen's ridgeline): the
 * playing track seeks there; another is moved to in the queue (lib/queueJump, the queue never
 * replaced) and seeks once the streamer says it
 * is playing it AND takes a seek again (within a few seconds, else it plays from its start). A
 * start passes through a buffering beat that names the new title while seek is gone from the
 * controls (docs/streamer.md): a seek sent then is dropped, and the track played from its start.
 * `frac` is the share of the track's length.
 */
export async function playTrackAt(
  album: MediaNode,
  track: MediaNode,
  frac: number,
  playingNow: boolean,
): Promise<void> {
  const secs = (track.durationSecs ?? 0) * Math.min(Math.max(frac, 0), 1);
  if (playingNow) {
    await tt.command({ type: "seek", positionSecs: secs });
    return;
  }
  // another track of the playing album: its row in the queue, never the queue replaced (0.18.0);
  // a track the queue doesn't hold plays nothing
  const { queue, effectivePlayId } = useStore.getState();
  const row = queueRowFor(
    (queue?.items ?? []).map((it) => ({
      id: it.id as number,
      title: it.metadata?.title ?? null,
      album: it.metadata?.album ?? null,
      duration: it.metadata?.duration ?? null,
    })),
    effectivePlayId,
    { title: track.title, album: track.album ?? album.title, durationSecs: track.durationSecs },
  );
  if (row == null) return;
  await tt.command({ type: "playQueueId", queueId: row });
  if (secs < 2) return;
  const started = await new Promise<boolean>((resolve) => {
    // the track by its title, its album and its length (each where known): a live take or another
    // album's song of the same title, playing when the click came, is not the one asked for
    const playingIt = (): boolean => {
      const { playState, nowPlaying } = useStore.getState();
      const md = playState?.metadata;
      if (!md || md.title !== track.title) return false;
      // past the buffering beat: playing, and seek offered again
      if (playState?.state !== "play" || !(nowPlaying?.controls ?? []).includes("seek"))
        return false;
      if (md.album && nameKey(md.album) !== nameKey(track.album ?? album.title)) return false;
      return (
        md.duration == null ||
        track.durationSecs == null ||
        Math.abs(md.duration - track.durationSecs) <= COPY_SECS_SLACK
      );
    };
    if (playingIt()) return resolve(true);
    const off = useStore.subscribe(() => {
      if (!playingIt()) return;
      off();
      clearTimeout(timer);
      resolve(true);
    });
    const timer = setTimeout(() => {
      off();
      resolve(false);
    }, 6000);
  });
  if (started) await tt.command({ type: "seek", positionSecs: secs });
}

/** Open an index album in the Library (its header, its tracks). */
export function openAlbumNode(album: MediaNode): void {
  if (!album.serverUdn) return;
  useStore.getState().openInLibrary({
    serverUdn: album.serverUdn,
    objectId: album.id,
    titlePath: [album.title],
    title: album.title,
  });
}

/**
 * The bookkeeping every preset save shares once the device write landed:
 * optional rename, the local artist record (settings.presetArtists —
 * /presets/list has no artist field, this is what lets the Presets filter
 * match by artist), and the toast with the way to the effect. Split out so
 * surfaces with their own resolution (favorites' favoriteAct healing) finish
 * identically to the plain path.
 */
export async function recordPresetSaved(
  ref: MediaRef,
  slot: number,
  name: string | null,
): Promise<void> {
  if (name) await tt.command({ type: "presetRename", slot, name });
  const s = useStore.getState();
  if (ref.artist) {
    void s.saveSettings({
      presetArtists: {
        ...s.settings.presetArtists,
        [presetVolumeKey(s.systemInfo?.udn, slot)]: ref.artist,
      },
    });
  }
  s.showToast({
    kind: "success",
    text: `Saved “${name ?? ref.title}” to preset ${slot}`,
    action: { label: "View", screen: "presets" },
  });
}

/**
 * Save a ref to a device preset slot. Throws on failure — PresetSavePanel's
 * contract (the panel stays open when the save didn't land).
 */
export async function saveRefToPreset(
  ref: MediaRef,
  slot: number,
  name: string | null,
): Promise<void> {
  const showToast = useStore.getState().showToast;
  const target = await resolveRef(ref);
  if (!target) {
    showToast({ kind: "error", text: `Couldn't find “${ref.title}” to save` });
    throw new Error("preset save failed");
  }
  try {
    await tt.mediaPresetSave(target.serverUdn, target.objectId, slot);
  } catch {
    showToast({ kind: "error", text: "Couldn't save the preset" });
    throw new Error("preset save failed");
  }
  await recordPresetSaved(ref, slot, name);
}
