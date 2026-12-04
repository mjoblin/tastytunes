/**
 * THE ANSWERS A VIEW HAS ALREADY HAD (0.18.0): a part shown again (back to an artist from one of
 * their albums, a tab turned back to, an album played again) draws the answer it last had at once,
 * rather than its placeholder and then the answer easing in, and asks main again for anything
 * newer. Answers only: main remembers misses, and a miss kept here would turn one bad second into
 * "nothing found" for the session (useArtistAbout's rule). Bounded (lib/lru), the oldest let go
 * first.
 *
 * Every asking hook of the Liner Notes screen reads it through its own home (useSettledAsk,
 * useMatchedAsk, useLinerRecord, the notes' useNotesAsk, useArtistAbout), each under its own kind,
 * and keeps an answer only through answeredOrHad: a failed ask is never kept as "nothing".
 */

import { Lru } from "@/lib/lru";

/** Answers are small (a list of albums, a record's facts, a few notes); 400 covers a long
 *  evening's wander through artists and albums. */
const memory = new Lru<string, unknown>(400);

const slot = (kind: string, key: string): string => `${kind}\u0000${key}`;

/** The answer last had for this, or undefined when none was. */
export function recall<T>(kind: string, key: string | null | undefined): T | undefined {
  if (key == null || key === "") return undefined;
  // read while drawing: a peek, which leaves the order alone (a remember is the use)
  return memory.peek(slot(kind, key)) as T | undefined;
}

/** Keep an answer (the newest last); nothing found lets the one held go. */
function remember<T>(kind: string, key: string, value: T | null | undefined): void {
  const at = slot(kind, key);
  if (value == null) memory.delete(at);
  else memory.set(at, value);
}

/**
 * What a view shows once it has asked: the answer, kept (nothing found letting the one held go);
 * or, when the ask failed (the app restarting, a second screen's lookups busy, a handler that
 * threw), what was had before, kept as it was. A failure is never remembered as "nothing" over an
 * answer the view had, and the next visit asks again.
 */
export function answeredOrHad<T>(
  kind: string,
  key: string,
  ask: Promise<T | null>,
): Promise<T | null> {
  return ask.then(
    (value) => {
      remember(kind, key, value);
      return value;
    },
    () => recall<T>(kind, key) ?? null,
  );
}
