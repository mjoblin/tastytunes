import { join } from "node:path";
import { app } from "electron";
import { isRecord } from "@shared/guards";
import { favoriteContentKey, type FavoriteMedia } from "@shared/model";
import { jsonFileStore } from "../data/jsonStore";
import { checkFavorites } from "../data/savedChecks";

/**
 * WHAT LISTENBRAINZ COULDN'T BE TOLD OF (0.20.0): the listens (lookups/scrobbler) and hearts
 * (lookups/lbHearts) still to be sent, in a file, so they outlast the app: kept in memory alone, a
 * quit while ListenBrainz was out of reach lost them. Each is put here before it is sent and let go
 * once it is told or refused for good. Sent twice (a quit before its answer came), a listen is
 * counted once, by its time and song.
 */
export interface Listen {
  /** Epoch seconds when the track started. */
  listened_at: number;
  track_metadata: Record<string, unknown>;
}

export interface WaitingHeart {
  track: FavoriteMedia;
  loved: boolean;
}

interface Waiting {
  listens: readonly Listen[];
  hearts: readonly WaitingHeart[];
}

/** The most of each kept, the newest: as many listens as ListenBrainz takes in one request. */
export const WAITING_MAX = 1000;

const isListenRow = (v: unknown): v is Listen =>
  isRecord(v) &&
  typeof v.listened_at === "number" &&
  isRecord(v.track_metadata) &&
  typeof v.track_metadata.artist_name === "string" &&
  typeof v.track_metadata.track_name === "string";

const store = jsonFileStore<Waiting>({
  pathOf: () => join(app.getPath("userData"), "listenbrainz-waiting.json"),
  scope: "what waits for ListenBrainz",
  load(parsed, setAside) {
    const file = isRecord(parsed) ? parsed : {};
    const rows = (of: unknown): unknown[] => (Array.isArray(of) ? of : []);
    return {
      listens: rows(file.listens).filter((row, i): row is Listen => {
        if (!isListenRow(row)) setAside.push(`listens[${i}] wasn't a listen, left out`);
        return isListenRow(row);
      }),
      hearts: rows(file.hearts).flatMap((h) => {
        if (!isRecord(h) || typeof h.loved !== "boolean") return [];
        // the track by the favorites' own checks (data/savedChecks)
        const [track] = checkFavorites([h.track], setAside);
        return track?.kind === "track" ? [{ track, loved: h.loved }] : [];
      }),
    };
  },
});

const set = (next: Partial<Waiting>): void => {
  store.set({ ...store.get(), ...next });
};

export const listensWaiting = (): readonly Listen[] => store.get().listens;
export const heartsWaiting = (): readonly WaitingHeart[] => store.get().hearts;

export function holdListen(listen: Listen): void {
  set({ listens: [...listensWaiting(), listen].slice(-WAITING_MAX) });
}

export function letListensGo(gone: readonly Listen[]): void {
  const out = new Set(gone);
  set({ listens: listensWaiting().filter((l) => !out.has(l)) });
}

const isOf =
  (track: FavoriteMedia) =>
  (h: WaitingHeart): boolean =>
    favoriteContentKey(h.track) === favoriteContentKey(track);

/** Keeps a heart, in place of the last word on the same track. */
export function holdHeart(heart: WaitingHeart): void {
  const others = heartsWaiting().filter((h) => !isOf(heart.track)(h));
  set({ hearts: [...others, heart].slice(-WAITING_MAX) });
}

/** Lets go of what waits to be said of a track. */
export function letHeartGo(track: FavoriteMedia): void {
  if (heartsWaiting().some(isOf(track)))
    set({ hearts: heartsWaiting().filter((h) => !isOf(track)(h)) });
}

export function letHeartsGo(): void {
  if (heartsWaiting().length > 0) set({ hearts: [] });
}

export const anyWaiting = (): boolean => listensWaiting().length + heartsWaiting().length > 0;

/** The account went (its token removed, or another's in its place): what waited was for it. */
export function letAllGo(): void {
  if (anyWaiting()) store.set({ listens: [], hearts: [] });
}
