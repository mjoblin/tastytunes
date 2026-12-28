import type { ContentRef, MediaItemAction, QueueRestoreResult } from "@shared/model";
import type { QueueListItem } from "@shared/smoip";
import { tt } from "@/api";
import { useStore } from "@/store";
import { undoable } from "@/lib/undoStep";

// EVERY EDIT OF THE STREAMER'S QUEUE AND ITS WAY BACK (0.20.0, lint undo-step): what is added to it,
// taken out of it and moved in it, each one step of undo. Only a selection's adds had been, so Undo
// after one "Add to queue" took back the edit before it. Play now and a replaced queue have none: the
// way back from the one takes the playing track away, and from the other the whole queue.

const QUEUE = { queue: true } as const;

/** The queue as this window has it. */
const items = (): QueueListItem[] => useStore.getState().queue?.items ?? [];
const idsNow = (): number[] => items().flatMap((i) => (i.id != null ? [i.id] : []));

/** A TRACK PUT BACK IS A NEW ENTRY to the streamer, with a new id: what it was, and what it is. The
 *  steps before it hold the old one, and are read through here, or undoing a reorder left it where it
 *  was, and undoing its adding missed it. */
const newId = new Map<number, number>();
const idNow = (id: number, there: ReadonlySet<number>): number => {
  let at = id;
  for (let next = newId.get(at); !there.has(at) && next != null; next = newId.get(at)) at = next;
  return at;
};

// ---------------------------------------------------------------------- adding

/** A thing in a library, as the queue takes it. */
export interface QueueTarget {
  serverUdn: string;
  objectId: string;
}

/** What is added, as its step names it: the one thing by its title, several counted. */
export interface QueueAdding {
  title?: string | null;
  /** An album or a folder: how many entries it makes isn't known until they are there. */
  container?: boolean;
}

const named = (n: number, what: QueueAdding): string =>
  n === 1 && what.title
    ? `“${what.title}”`
    : `${n} ${what.container ? "Album" : "Track"}${n === 1 ? "" : "s"}`;

/** The sends in the order the streamer needs them to land as listed: each goes in right after the
 *  playing track, so what follows a played one, or is to play next, is sent last first. */
function sends(
  targets: readonly QueueTarget[],
  action: MediaItemAction,
): Array<[QueueTarget, MediaItemAction]> {
  const as = (
    list: readonly QueueTarget[],
    a: MediaItemAction,
  ): Array<[QueueTarget, MediaItemAction]> => list.map((t) => [t, a]);
  if (action === "APPEND") return as(targets, action);
  if (action === "PLAY_NEXT") return as([...targets].reverse(), action);
  const rest = targets.slice(1);
  return [
    ...as(targets.slice(0, 1), action),
    ...(action === "REPLACE" ? as(rest, "APPEND") : as(rest.reverse(), "PLAY_NEXT")),
  ];
}

/** Added to the queue as one step (a write that fails throws, as the caller says it). */
export async function addToQueue(
  targets: readonly QueueTarget[],
  action: MediaItemAction,
  what: QueueAdding,
): Promise<void> {
  const send = async (): Promise<void> => {
    for (const [t, a] of sends(targets, action)) await tt.mediaQueueAdd(t.serverUdn, t.objectId, a);
  };
  if (action === "PLAY_NOW" || action === "REPLACE") return send();
  await addedAsStep(send, action, targets.length, what);
}

/** One add at a time, the next once this one's entries are there: two at once couldn't be told apart. */
let turn: Promise<unknown> = Promise.resolve();
/** How long the next add waits on a queue that doesn't say what it was given. */
const TURN_MS = 2_000;

/** An add however it is sent (a favorite's is main's), with its step; `added` says whether what
 *  `send` answered put anything there. */
export async function addedAsStep<T>(
  send: () => Promise<T>,
  action: "PLAY_NEXT" | "APPEND",
  count: number,
  what: QueueAdding,
  added: (answer: T) => boolean = () => true,
): Promise<T> {
  const mine = turn;
  let over = (): void => {};
  turn = new Promise<void>((done) => (over = done));
  await mine;
  try {
    const had = new Set(idsNow());
    const answer = await send();
    if (!added(answer)) {
      over();
      return answer;
    }
    const landed = entriesSince(had, what.container ? null : count);
    void landed.then(over);
    setTimeout(over, TURN_MS);
    const name = named(count, what);
    undoable(
      action === "APPEND" ? `Add ${name} to Queue` : `Play ${name} Next`,
      () => landed.then(takeBack),
      QUEUE,
    );
    return answer;
  } catch (e) {
    over();
    throw e;
  }
}

const LANDING_MS = 6_000;
/** A container's entries may come in more than one announcement: they are all there once this passes
 *  with no more. */
const SETTLED_MS = 700;

/**
 * THE ENTRIES AN ADD MADE: those in the queue that weren't before it, by the streamer's own ids, once
 * they are announced. Null when they can't be told from someone else's: more of them than were added,
 * or an album's not all together.
 */
function entriesSince(had: ReadonlySet<number>, count: number | null): Promise<number[] | null> {
  return new Promise((resolve) => {
    let seen = 0;
    let quiet: ReturnType<typeof setTimeout> | undefined;
    const fresh = (): number[] => idsNow().filter((id) => !had.has(id));
    const end = (): void => {
      stop();
      clearTimeout(quiet);
      clearTimeout(cap);
      const now = idsNow();
      const got = fresh();
      const from = now.indexOf(got[0]);
      const together = got.every((id, i) => now[from + i] === id);
      const told = count == null ? got.length > 0 && together : got.length === count;
      resolve(told ? got : null);
    };
    const look = (): void => {
      const n = fresh().length;
      if (n === seen) return;
      seen = n;
      if (count != null) return void (n >= count && end());
      clearTimeout(quiet);
      quiet = setTimeout(end, SETTLED_MS);
    };
    const cap = setTimeout(end, LANDING_MS);
    const stop = useStore.subscribe(look);
    look();
  });
}

async function takeBack(added: number[] | null): Promise<void | { refused: string }> {
  if (!added)
    return { refused: "Couldn't tell which tracks were added, so the queue was left as it is." };
  const there = new Set(idsNow());
  const now = added.map((id) => idNow(id, there)).filter((id) => there.has(id));
  if (now.length === 0) return { refused: "What was added is no longer in the queue." };
  for (const id of now) await tt.command({ type: "queueDelete", id });
}

// ------------------------------------------------------------------ taking out

/** What the Queue screen draws of an edit: its rows as they stand before one, and where a track put
 *  back landed. */
export interface QueueMotion {
  before(): void;
  landed(id: number, position: number): void;
}

/**
 * TAKEN OUT OF THE QUEUE, with the offer to put it back: a row's ×, its menu, an album's run, a
 * selection. No confirm, deliberately: the queue is the app's most-edited list, and playing an album
 * replaces it whole with none. Only a track with a title can be found again, so without one there is
 * nothing to offer.
 */
export function takeFromQueue(
  taken: readonly QueueListItem[],
  step: { label: string; said: string },
  motion: QueueMotion,
): void {
  const saved = taken.flatMap(({ id, position, metadata: md }) =>
    id != null && md?.title
      ? [
          {
            id,
            position: position ?? 0,
            content: { title: md.title, artist: md.artist ?? null, album: md.album ?? null },
          },
        ]
      : [],
  );
  motion.before();
  for (const { id } of taken) if (id != null) void tt.command({ type: "queueDelete", id });
  if (saved.length === 0) return;
  undoable(
    step.label,
    async () => {
      // one at a time, the first first: several at once raced each other's places, and each moves
      // the rows it lands among
      for (const s of saved) {
        motion.before();
        const id = await putBack(s.content, s.position, motion);
        if (id != null) newId.set(s.id, id);
      }
    },
    { ...QUEUE, said: step.said },
  );
}

/** Back in its place, silently: the row coming back says it. Only the ways it can fail are said. */
async function putBack(
  ref: ContentRef,
  position: number,
  motion: QueueMotion,
): Promise<number | null> {
  const result = await tt
    .queueRestore(ref, position)
    .catch((): QueueRestoreResult => ({ status: "failed" }));
  if (result.status === "ok") {
    if (result.id != null) motion.landed(result.id, position);
    return result.id ?? null;
  }
  useStore.getState().showToast({
    kind: "error",
    text:
      result.status === "not-found"
        ? `Couldn't find “${ref.title}” to put back`
        : `Couldn't put “${ref.title}” back`,
  });
  return null;
}

// ----------------------------------------------------------------------- moving

/** One entry from one place to another, as the streamer takes it. */
export interface QueueMove {
  id: number;
  from: number;
  to: number;
}

/** The moves sent, one after another: each one's places are as the one before it left them, and at
 *  once they landed out of order and split a block. A move and its undo keep that order too. */
let moving: Promise<unknown> = Promise.resolve();
const sendMoves = (moves: () => QueueMove[]): Promise<void> => {
  const next = moving.then(async () => {
    for (const m of moves()) await tt.command({ type: "queueMove", ...m });
  });
  moving = next.catch(() => {});
  return next;
};

/** Tracks moved in the queue, `was` the order (by id) before it. */
export function moveInQueue(
  moves: readonly QueueMove[],
  was: readonly number[],
  label: string,
  motion: Pick<QueueMotion, "before">,
): void {
  void sendMoves(() => [...moves]).catch(() => {});
  undoable(
    label,
    () => {
      if (inOrderOf(was).same === 0)
        return { refused: "The queue has changed since, so nothing was moved." };
      motion.before();
      return sendMoves(() => movesTo(inOrderOf(was).order));
    },
    QUEUE,
  );
}

/** The queue as it is now, with what is left of `was` back in that order: one gone since is skipped,
 *  and one that came since keeps its place. */
function inOrderOf(was: readonly number[]): { order: number[]; same: number } {
  const live = idsNow();
  const there = new Set(live);
  const back = was.map((id) => idNow(id, there)).filter((id) => there.has(id));
  const those = new Set(back);
  let k = 0;
  return { order: live.map((id) => (those.has(id) ? back[k++] : id)), same: back.length };
}

/** The moves that make the queue `order`. */
function movesTo(order: readonly number[]): QueueMove[] {
  const work = idsNow();
  return order.flatMap((id, to) => {
    const from = work.indexOf(id);
    if (from === to || from < 0) return [];
    work.splice(to, 0, ...work.splice(from, 1));
    return [{ id, from, to }];
  });
}
