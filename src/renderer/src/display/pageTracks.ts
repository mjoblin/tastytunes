import type { MediaNode } from "@shared/model";
import type { PageLibraryApi } from "@shared/pageLibrary";
import type { TrackOrder } from "@shared/trackOrder";

/**
 * THE LIBRARY'S TRACKS, ON A SECOND SCREEN (0.20.0): a list as long as the library, of which the page
 * holds the stretches it has shown. How long it is and where each letter starts come with the first
 * stretch; a row with no track yet asks for the stretch it is in as it is drawn. A new order or
 * new words are asked for while the list before them stands (usePageTracks asks).
 */
export interface TracksHeld {
  /** What it is of: the builds it was read from, its words and its order. */
  view: string;
  find: string;
  order: TrackOrder;
  /** The library's tracks, and how many of them the words match. */
  all: number;
  total: number;
  letters: ReadonlyMap<string, number> | null;
  stretches: ReadonlyMap<number, readonly MediaNode[]>;
}

/** Tracks asked for at once: several screens of rows, and a small answer. */
export const STRETCH = 100;
/** The stretches read again when the library is rebuilt under the list: where the reader is. */
const AGAIN = 3;

export class PageTracks {
  private held: TracksHeld | null = null;
  private wanted = "";
  /** Each stretch on its way, by its list and its place: every row that needs it waits for the one
   *  ask, and hears if it failed. */
  private readonly asked = new Map<string, Promise<void>>();
  private readonly listeners = new Set<() => void>();
  /** The stretches asked for, the last the latest. */
  private lately: number[] = [];

  constructor(private readonly read: PageLibraryApi["libraryTracks"]) {}

  readonly now = (): TracksHeld | null => this.held;

  readonly subscribe = (heard: () => void): (() => void) => {
    this.listeners.add(heard);
    return () => this.listeners.delete(heard);
  };

  /** Turns the list to these words in this order; rejects when the read failed. */
  async show(sig: string, find: string, order: TrackOrder): Promise<void> {
    const view = `${sig}\n${order}\n${find}`;
    this.wanted = view;
    if (this.held?.view === view) return;
    const same = this.held?.find === find && this.held.order === order;
    const first = same ? [...new Set([0, ...this.lately.slice(-AGAIN)])] : [0];
    const got = await Promise.all(first.map((n) => this.stretch(find, order, n)));
    if (this.wanted !== view) return;
    this.asked.clear();
    this.lately = first;
    const [{ all, total, letters }] = got;
    this.hold({
      view,
      find,
      order,
      all,
      total,
      letters: letters && new Map(letters),
      stretches: new Map(first.map((n, i) => [n, got[i].tracks])),
    });
  }

  /** The track at a place, once its stretch is in. */
  at(i: number): MediaNode | null {
    return this.held?.stretches.get(Math.floor(i / STRETCH))?.[i % STRETCH] ?? null;
  }

  /** Has the stretch a place is in; rejects when the read failed. */
  need(i: number): Promise<void> {
    const list = this.held;
    const n = Math.floor(i / STRETCH);
    if (!list || list.stretches.has(n)) return Promise.resolve();
    const id = `${list.view}\n${n}`;
    const asked = this.asked.get(id);
    if (asked) return asked;
    const ask = this.ask(list, n).finally(() => this.asked.delete(id));
    this.asked.set(id, ask);
    return ask;
  }

  private async ask(list: TracksHeld, n: number): Promise<void> {
    this.lately = [...this.lately.filter((x) => x !== n), n];
    const { tracks } = await this.stretch(list.find, list.order, n);
    const now = this.held;
    if (now?.view === list.view)
      this.hold({ ...now, stretches: new Map(now.stretches).set(n, tracks) });
    // the list turned meanwhile (the library rebuilt): the rows still waiting want it of this one
    else if (now && n * STRETCH < now.total) await this.need(n * STRETCH);
  }

  private stretch(
    find: string,
    order: TrackOrder,
    n: number,
  ): ReturnType<PageLibraryApi["libraryTracks"]> {
    return this.read({ find, order, from: n * STRETCH, count: STRETCH });
  }

  private hold(next: TracksHeld): void {
    this.held = next;
    for (const heard of this.listeners) heard();
  }
}
