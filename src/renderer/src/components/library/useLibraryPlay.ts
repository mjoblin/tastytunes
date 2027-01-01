// THE LIBRARY'S PLAY VERBS, lifted out of LibraryScreen (0.15.0, the screen's split, its hooks
// first): a queue write with its flash or its notice, Play on a container, Play album from here
// (both main's one album play), and Save as preset with the artist recorded beside
// it. Every write goes through libraryWrite, which says a library that is away. The album shown is derived after the screen calls this; it arrives late-bound.
import {
  albumOfTrack,
  savedSlotFacts,
  LARGE_QUEUE_TRACKS,
  type AlbumStart,
  type MediaIndexPools,
  type MediaItemAction,
  type MediaNode,
} from "@shared/model";
import { QueueDeclined, tt } from "@/api";
import { useStore } from "@/store";
import { nameSavedPreset } from "@/lib/presetEdits";
import { addToQueue } from "@/lib/queueEdits";
import { flashTarget } from "@/lib/scroll";
import { isAlbumClass } from "@/lib/media";
import { trackCount } from "@/lib/releaseFacts";
import type { Crumb } from "@/components/library/libraryPlaces";
import { awayNotice } from "@/components/library/LibraryAway";
import { askLargeQueue } from "@/components/overlays/LargeQueueConfirm";
import { libraryWrite } from "@/components/library/libraryWrite";
import { inListingOrder } from "@/components/library/listingOrder";

/** The queue actions that start the row playing: their acknowledgment is the playing ring. */
const STARTS_PLAYING: ReadonlySet<MediaItemAction> = new Set(["PLAY_NOW", "REPLACE"]);

/** What the verbs read that the screen derives after calling the hook: the album shown and its
 *  artist (Save as preset records it). */
export interface PlayLate {
  albumNode: MediaNode | null;
  albumArtist: string | null;
}

export function useLibraryPlay(d: {
  nodeUdn(node: MediaNode): string | null;
  path: Crumb[];
  nodes: MediaNode[];
  lensPools: MediaIndexPools[] | null;
  showNotice(msg: string): void;
  setPresetPicker(picker: null): void;
  late: { current: PlayLate };
}) {
  const { nodeUdn, path, nodes, lensPools, showNotice, setPresetPicker } = d;
  const saveSettings = useStore((s) => s.saveSettings);
  const systemInfo = useStore((s) => s.systemInfo);
  const showToast = useStore((s) => s.showToast);

  const act = async (
    node: MediaNode,
    action: MediaItemAction,
    el: HTMLElement | null,
  ): Promise<void> => {
    const udn = nodeUdn(node);
    if (!udn) return;
    const outcome = await libraryWrite([udn], showNotice, () =>
      addToQueue([{ serverUdn: udn, objectId: node.id }], action, {
        title: node.title,
        container: node.isContainer,
      }),
    );
    // the wash acknowledges an add (Play next, Add to queue), whose row nothing else marks; a play
    // is acknowledged by the playing ring the row is about to wear (0.16.0: the two together)
    if (outcome === "ok" && el && !STARTS_PLAYING.has(action)) flashTarget(el);
  };

  /** An album or a folder played, the queue replaced (main's one album play). The playing ring
   *  acknowledges it, no wash; one that isn't there any more is said by its name. */
  const playAt = async (
    udn: string,
    id: string,
    title: string,
    opts: { from?: AlbumStart; titlePath?: string[] },
  ): Promise<void> => {
    let found = true;
    await libraryWrite([udn], showNotice, async () => {
      found = (await tt.mediaAlbumPlay(udn, id, opts)).ok;
    });
    if (!found) showNotice(`Couldn't find "${title}" in this library.`);
  };

  /** The titles that lead to a container from its server's root: one listed here, or the one open. */
  const walkTo = (node: MediaNode): string[] => {
    const here = path.map((c) => c.title);
    return path[path.length - 1]?.id === node.id ? here : [...here, node.title];
  };

  /**
   * A FOLDER'S OWN TRACKS, AND NO MORE (0.20.0): Play, Play next and Add to end of queue on a plain
   * folder, in the order its page lists them. What is inside the folders in it stays out, since a
   * server's views (every album by year) hold the whole library. One of tracks alone, in the server's
   * order, goes as one thing; otherwise its tracks go one at a time, as a selection's do, because
   * nothing tells the streamer to leave a folder's folders out or to sort it.
   */
  const queueFolder = async (
    node: MediaNode,
    action: "REPLACE" | "PLAY_NEXT" | "APPEND",
  ): Promise<void> => {
    const udn = nodeUdn(node);
    if (!udn) return;
    let listed: MediaNode[] = [];
    let tracks: MediaNode[] = [];
    const outcome = await libraryWrite([udn], showNotice, async () => {
      listed = await tt.mediaBrowse(udn, node.id, walkTo(node));
      const own = listed.filter((n) => !n.isContainer);
      const { librarySort, librarySortReversed } = useStore.getState().settings;
      tracks = inListingOrder(own, librarySort, librarySortReversed);
      if (tracks.length === 0) return;
      if (own.length === listed.length && tracks.every((t, i) => t === own[i])) {
        // (played by main's one album play, which finds a folder again whose id has moved)
        if (action === "REPLACE") {
          const played = await tt.mediaAlbumPlay(udn, node.id, { titlePath: walkTo(node) });
          if (!played.ok) throw new Error(played.why);
          return;
        }
        const whole = [{ serverUdn: udn, objectId: node.id }];
        return addToQueue(whole, action, { title: node.title, container: true });
      }
      if (
        tracks.length > LARGE_QUEUE_TRACKS &&
        !(await askLargeQueue(tracks.length, action === "REPLACE"))
      )
        throw new QueueDeclined();
      const each = tracks.map((t) => ({ serverUdn: udn, objectId: t.id }));
      return addToQueue(each, action, { title: tracks[0].title });
    });
    if (outcome !== "ok") return;
    if (tracks.length === 0) {
      const inside = listed.every((n) => isAlbumClass(n.upnpClass)) ? "albums" : "folders";
      return showNotice(
        listed.length === 0
          ? `“${node.title}” is empty.`
          : `No tracks in “${node.title}”, only ${inside}.`,
      );
    }
    if (action !== "REPLACE")
      showToast({ kind: "success", text: `Added ${trackCount(tracks.length)} to the queue` });
  };

  /** "Play" on a container: replace the queue with it and start at its first track. */
  const playContainer = async (node: MediaNode, _el: HTMLElement | null): Promise<void> => {
    const udn = nodeUdn(node);
    if (!udn) return;
    await playAt(udn, node.id, node.title, { titlePath: walkTo(node) });
  };

  /** "Play album from here" on a track: the album is the leaf on screen when the row came from
   *  it, else the index's. Never a pooled or searched track's parentId, which is the search
   *  scope, the whole library on Asset: Play from here on it queued 2,528 tracks (2026-09-04). */
  const playAlbumFrom = async (track: MediaNode): Promise<void> => {
    const udn = nodeUdn(track);
    if (!udn) return;
    // said before the album is looked for on a server that isn't there (its write asks again)
    const away = awayNotice([udn]);
    if (away) return showNotice(away);
    const leaf = path[path.length - 1];
    if (leaf && track.parentId === leaf.id && nodes.some((n) => n.id === track.id)) {
      const titlePath = path.map((c) => c.title);
      return playAt(udn, leaf.id, leaf.title, { from: { track }, titlePath });
    }
    const pools = lensPools ?? (await tt.mediaIndexPools().catch(() => null));
    const pool = pools?.find((g) => g.udn === udn);
    const album = pool ? albumOfTrack(track, pool) : null;
    if (!album)
      return showNotice(`Couldn't find "${track.album ?? "that album"}" in this library.`);
    await playAt(udn, album.id, album.title, { from: { track }, titlePath: album.titlePath });
  };

  // Throws on failure so the shared panel stays open; closes the picker itself
  // on success. A custom name rides along via presetRename (the firmware names
  // media presets from content otherwise).
  const savePreset = async (node: MediaNode, slot: number, name: string | null): Promise<void> => {
    const udn = nodeUdn(node);
    if (!udn) return;
    try {
      await tt.mediaPresetSave(udn, node.id, slot);
      if (name) await nameSavedPreset(slot, name);
    } catch {
      showNotice("Couldn't save the preset.");
      throw new Error("preset save failed");
    }
    // Record the artist locally (settings.presetArtists): /presets/list has
    // no artist field and firmware-derived names are just the album title —
    // this is what lets the Presets filter match by artist. Read fresh so
    // back-to-back saves can't clobber each other's keys.
    const { albumNode, albumArtist } = d.late.current;
    const artist = node === albumNode ? (albumArtist ?? node.artist) : node.artist;
    void saveSettings(
      savedSlotFacts(systemInfo?.udn, slot, { artist }, useStore.getState().settings),
    );
    setPresetPicker(null);
    // unlike queue-adds there's no in-place flash — the effect lives on Presets
    showToast({
      kind: "success",
      text: `Saved “${name ?? node.title}” to preset ${slot}`,
      action: { label: "View", screen: "presets" },
    });
  };

  return { act, playContainer, queueFolder, playAlbumFrom, savePreset };
}
