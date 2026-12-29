import { useEffect, useSyncExternalStore, useState } from "react";
import type { ArtistChoice, ChosenPicture, MediaNode } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { useReadyIndexSig } from "@/hooks/useIndexPools";
import { Lru } from "@/lib/lru";
import { undoable } from "@/lib/undoStep";
import { nameKey } from "@shared/keys";

/**
 * ARTIST PICTURES for rows and cards (0.11.0), in place of the grey square with a
 * disc. A row never looks an artist up (MusicBrainz answers one
 * request a second, and a library has hundreds of artists): every name asked for in one frame
 * goes to main in one artistPictures request, which answers a photo already known (the artist
 * page and About the artist look them up) or a cover from the artist's own albums, behind the
 * server's own picture when that is a real one (main tells them apart). Kept for the session; a
 * miss is asked again when the index changes, and a photo that lands on the artist page sends
 * every row back to main at once (refreshArtistPicture).
 */
const cache = new Lru<string, string | null>(3000);
const pending = new Map<string, string>();
/** A failed ask is asked again once, after RETRY_MS, before it is kept as "no picture" (a second
 *  screen's read fails while its app restarts or the network blinks). */
const failures = new Map<string, number>();
const RETRY_MS = 5_000;
const listeners = new Set<() => void>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
/** The index status the misses were answered from (module-wide: one change, one re-ask). */
let seenIndex: unknown = null;

const emit = (): void => {
  for (const l of listeners) l();
};
const subscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

function flush(): void {
  flushTimer = null;
  const asked = [...pending.values()];
  pending.clear();
  if (asked.length === 0) return;
  void tt.artistPictures(asked).then(
    (m) => {
      for (const n of asked) {
        cache.set(nameKey(n), m[n] ?? null);
        failures.delete(nameKey(n));
      }
      emit();
    },
    () => {
      const again: string[] = [];
      for (const n of asked) {
        const k = nameKey(n);
        if ((failures.get(k) ?? 0) >= 1) {
          failures.delete(k);
          // a picture asked again (refreshArtistPicture) stays the one it was
          if (!cache.has(k)) cache.set(k, null);
        } else {
          failures.set(k, 1);
          again.push(n);
        }
      }
      if (again.length)
        setTimeout(() => {
          // (one answered since by another ask has no failure left)
          for (const n of again) if (failures.has(nameKey(n))) pending.set(nameKey(n), n);
          flushTimer ??= setTimeout(flush, 0);
        }, RETRY_MS);
      emit();
    },
  );
}

function want(name: string): void {
  const k = nameKey(name);
  // a name waiting out its retry (flush's failure) is asked by the retry alone
  if (!k || cache.has(k) || pending.has(k) || failures.has(k)) return;
  pending.set(k, name);
  flushTimer ??= setTimeout(flush, 0);
}

/** Main knows more now (the artist page's lookup found a photo, a picture was chosen or reset):
 *  the artist is asked for again, every row showing them takes main's answer as it lands (a real
 *  server picture still outranks the photo), and the window's chosen pictures are read again. The
 *  picture had stands until then: let go as the ask began, it gave way to an empty box, then the
 *  new one (0.20.0). */
export function refreshArtistPicture(name: string): void {
  const k = nameKey(name);
  if (k) {
    pending.set(k, name);
    flushTimer ??= setTimeout(flush, 0);
  }
  loadArtistChoices();
}

/** How long a page waits for the lookup that may bring an artist's photo (MusicBrainz takes one
 *  request a second), rather than draw one of their covers and swap it a moment later. */
const LOOKUP_WAIT_MS = 6000;

/** THE PHOTO A PAGE'S OWN LOOKUP BRINGS (the artist's page in the Library, Liner Notes' Artist
 *  tab): main learns of it there, so every row showing the artist asks again; and whether the page
 *  still waits for it before settling on a cover. */
export function usePhotoLookup(name: string, looking: boolean, photo: string | null): boolean {
  const [waitedOut, setWaitedOut] = useState<string | null>(null);
  useEffect(() => {
    if (!looking) return;
    const t = setTimeout(() => setWaitedOut(name), LOOKUP_WAIT_MS);
    return () => clearTimeout(t);
  }, [looking, name]);
  useEffect(() => {
    if (photo) refreshArtistPicture(name);
  }, [photo, name]);
  return looking && waitedOut !== name;
}

// ------------------------------------------------------------------ chosen pictures

/** A cover the chooser offers: an album's picture, and which album it is (a choice keeps the
 *  album, so a cover whose address moves is found again). */
export interface CoverOffer {
  url: string;
  album: string;
  serverUdn: string | null;
}

/** The covers of an artist's albums, each picture once. */
export const coverOffers = (albums: readonly MediaNode[]): CoverOffer[] =>
  albums
    .filter((a, i) => a.artUrl && albums.findIndex((b) => b.artUrl === a.artUrl) === i)
    .map((a) => ({ url: a.artUrl as string, album: a.title, serverUdn: a.serverUdn ?? null }));

/**
 * THE CHOSEN PICTURES, one map for the window (0.13.0 rc.3: "Choose a picture" in the
 * artist's menu everywhere): read whole from main, so a menu built anywhere knows at once whether
 * an artist has one, as a heart knows from the favorites. Read again when a picture is chosen or
 * reset here (refreshArtistPicture), when the artist lookups are switched (a Wikipedia image
 * waits for them), and when an index is built (a cover is found again by its album). A read that
 * fails keeps the last map.
 */
let choicesAsked = 0;
export function loadArtistChoices(): void {
  const n = ++choicesAsked;
  const { setArtistChoices } = useStore.getState();
  void tt.artistChoices().then(
    (m) => {
      if (n === choicesAsked) setArtistChoices(m);
    },
    () => {
      if (n === choicesAsked && useStore.getState().artistChoices == null) setArtistChoices({});
    },
  );
}

/** Keeps the window's map current; App mounts it once. */
export function useArtistChoicesKept(): void {
  const lookups = useStore((s) => s.settings.artistInfo);
  const sig = useReadyIndexSig();
  useEffect(() => {
    loadArtistChoices();
  }, [lookups, sig]);
}

/** The picture chosen for an artist as the map has it now, for a menu built outside React. */
export const artistChoiceNow = (name: string): ChosenPicture | null =>
  useStore.getState().artistChoices?.[nameKey(name)] ?? null;

/** The picture chosen for an artist: undefined until the map is first read, null for none. A
 *  read again keeps the last answer until the new one lands. */
export function useArtistChoice(name: string): ChosenPicture | null | undefined {
  const k = nameKey(name);
  return useStore((s) => (s.artistChoices ? (s.artistChoices[k] ?? null) : undefined));
}

/** An artist's picture chosen, or cleared (null) for the usual one, as a step of undo (lint
 *  undo-step); false when main doesn't keep it. Main has what was there before, for the way back. */
export async function chooseArtistPicture(
  name: string,
  choice: ArtistChoice | null,
): Promise<boolean> {
  if (!(await tt.setArtistChoice(name, choice))) return false;
  refreshArtistPicture(name);
  undoable(
    choice ? `Choose a Picture of “${name}”` : `Reset the Picture of “${name}”`,
    async () => {
      if (!(await tt.takeArtistChoiceBack(name).catch(() => false)))
        return { refused: "Couldn't put the picture back." };
      refreshArtistPicture(name);
    },
  );
  return true;
}

/** The picture for an artist row or card: a known photo, else an album cover, else null. */
export function useArtistPicture(name: string | null | undefined): string | null {
  return useArtistPictureAnswer(name) ?? null;
}

/** Main's answer as it stands: undefined while it is being asked (the artist page waits for
 *  it rather than drawing a picture it may replace a moment later), null for none. */
/** The last picture change heard (the store's count), so many hooks ask again once. */
let seenChange = 0;

export function useArtistPictureAnswer(name: string | null | undefined): string | null | undefined {
  const k = name ? nameKey(name) : null;
  const mediaIndex = useStore((s) => s.mediaIndex);
  // a picture changed anywhere (chosen in another window, or on the computer while a second screen
  // shows it): asked again, once however many rows watch
  const change = useStore((s) => s.artistPictureChange);
  useEffect(() => {
    if (!change || seenChange === change.n) return;
    seenChange = change.n;
    refreshArtistPicture(change.name);
  }, [change]);
  useEffect(() => {
    if (seenIndex === mediaIndex) return;
    const changed = seenIndex != null;
    seenIndex = mediaIndex;
    if (!changed) return;
    for (const [key, v] of cache) if (v == null) cache.delete(key);
    emit();
  }, [mediaIndex]);
  const value = useSyncExternalStore(subscribe, () => (k ? cache.get(k) : undefined));
  useEffect(() => {
    if (name && value === undefined) want(name);
  }, [name, value]);
  return value;
}
