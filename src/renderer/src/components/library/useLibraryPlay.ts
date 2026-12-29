// THE LIBRARY'S PLAY VERBS, lifted out of LibraryScreen (0.15.0, the screen's split, its hooks
// first): a queue write with its flash or its notice, Play on a container, Play album from here
// (both main's one album play), and Save as preset with the artist recorded beside
// it. Every write goes through libraryWrite, which says a library that is away. The album shown is derived after the screen calls this; it arrives late-bound.
import {
  albumOfTrack,
  savedSlotFacts,
  type AlbumStart,
  type MediaIndexPools,
  type MediaItemAction,
  type MediaNode,
} from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { nameSavedPreset } from "@/lib/presetEdits";
import { addToQueue } from "@/lib/queueEdits";
import { flashTarget } from "@/lib/scroll";
import type { Crumb } from "@/components/library/libraryPlaces";
import { awayNotice } from "@/components/library/LibraryAway";
import { libraryWrite } from "@/components/library/libraryWrite";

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

  /** "Play" on a container: replace the queue with it and start at its first track. */
  const playContainer = async (node: MediaNode, _el: HTMLElement | null): Promise<void> => {
    const udn = nodeUdn(node);
    if (!udn) return;
    await playAt(udn, node.id, node.title, {
      titlePath: [...path.map((c) => c.title), node.title],
    });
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

  return { act, playContainer, playAlbumFrom, savePreset };
}
