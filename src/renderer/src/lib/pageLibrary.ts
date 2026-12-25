import type { MediaIndexPools } from "@shared/model";
import { nameKey } from "@shared/keys";
import type { LibraryShelf, PageLibraryApi, TitleTracks } from "@shared/pageLibrary";

/**
 * WHAT A SECOND SCREEN HOLDS OF THE LIBRARY (0.20.0, shared/pageLibrary): every album and artist, and
 * the tracks of each album title anything on it has asked for. The window holds every pool whole
 * (hooks/useIndexPools); a page has these, given its reads by its entry (display/page), and the
 * hooks answer from whichever there is.
 */
export interface PageLibrary {
  /** The builds it was read from (useReadyIndexSig). */
  sig: string;
  shelf: LibraryShelf[];
  /** The album titles whose tracks are in, by nameKey. */
  titles: ReadonlySet<string>;
  /** The libraries with those titles' tracks: whole for any question about an album among them, and
   *  only for those. */
  pools: MediaIndexPools[];
}

/** The titles read again with a rebuilt library, the last asked for: more are read when wanted. */
const TITLES_KEPT = 12;

function withTracks(
  lib: PageLibrary,
  keys: readonly string[],
  got: readonly TitleTracks[],
): PageLibrary {
  const of = new Map(got.map((g) => [g.udn, g.tracks]));
  return {
    ...lib,
    titles: new Set([...lib.titles, ...keys]),
    pools: lib.pools.map((p) => {
      const more = of.get(p.udn);
      return more?.length ? { ...p, tracks: [...p.tracks, ...more] } : p;
    }),
  };
}

export class PageShelves {
  private held: PageLibrary | null = null;
  private turning: { sig: string; promise: Promise<void> } | null = null;
  /** The titles on their way, each with its ask: two components wanting one ask once. */
  private readonly asked = new Map<string, Promise<void>>();
  private readonly listeners = new Set<() => void>();

  constructor(readonly reads: PageLibraryApi) {}

  readonly now = (): PageLibrary | null => this.held;

  readonly subscribe = (heard: () => void): (() => void) => {
    this.listeners.add(heard);
    return () => this.listeners.delete(heard);
  };

  /** Has these builds' albums and artists in, and the tracks of `titles`; rejects when a read
   *  failed, for the caller to ask again. */
  async want(sig: string, titles: readonly string[] = []): Promise<void> {
    await this.shelf(sig);
    const lib = this.held;
    // a newer build was asked for meanwhile: whoever wanted this one asks again for that
    if (lib?.sig !== sig) return;
    const keys = [...new Set(titles.map(nameKey))].filter((k) => k && !lib.titles.has(k));
    const fresh = keys.filter((k) => !this.asked.has(k));
    if (fresh.length > 0) {
      const ask = this.reads
        .libraryTitleTracks(fresh)
        .then((got) => {
          if (this.held?.sig === sig) this.hold(withTracks(this.held, fresh, got));
        })
        .finally(() => {
          for (const k of fresh) if (this.asked.get(k) === ask) this.asked.delete(k);
        });
      for (const k of fresh) this.asked.set(k, ask);
    }
    await Promise.all(keys.flatMap((k) => this.asked.get(k) ?? []));
  }

  /** THE LAST BUILD STANDS until the next one is in with the tracks of what is being read, so
   *  nothing on the screen goes and comes back as a library is rebuilt. */
  private shelf(sig: string): Promise<void> {
    if (this.turning?.sig === sig) return this.turning.promise;
    if (!this.turning && this.held?.sig === sig) return Promise.resolve();
    const again = [...(this.held?.titles ?? [])].slice(-TITLES_KEPT);
    const shelves = this.reads.libraryShelf();
    const tracks =
      again.length > 0 ? this.reads.libraryTitleTracks(again) : Promise.resolve<TitleTracks[]>([]);
    const promise = Promise.all([shelves, tracks])
      .then(([shelf, got]) => {
        if (this.turning?.promise !== promise) return;
        this.asked.clear();
        const pools = shelf.map((p) => ({ ...p, tracks: [] }));
        this.hold(withTracks({ sig, shelf, titles: new Set(), pools }, again, got));
      })
      .finally(() => {
        if (this.turning?.promise === promise) this.turning = null;
      });
    this.turning = { sig, promise };
    return promise;
  }

  private hold(lib: PageLibrary): void {
    this.held = lib;
    for (const heard of this.listeners) heard();
  }
}

let here: PageShelves | null = null;

/** The page's entry gives its reads, before anything is drawn. */
export function givePageLibrary(reads: PageLibraryApi): void {
  here = new PageShelves(reads);
}

/** What this page holds of the library; null in the window. */
export const pageShelves = (): PageShelves | null => here;
