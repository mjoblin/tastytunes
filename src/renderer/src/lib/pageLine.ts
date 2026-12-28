import { onDisplayPage } from "@/lib/onDisplayPage";

/**
 * A SECOND SCREEN'S LINE TO THE APP (0.20.0). A browser asks one address at most six things at a time,
 * the live channel one of them, and the rest wait behind: a button's press as much as a picture. What
 * waits on the internet can be out for seconds each, half a minute for a scan, and any row of it filled
 * all six. A Library with forty albums without a cover held an opened album's tracks for 25 s and a
 * press of Pause for 20; an artist's forty covers, with the Cover Art Archive slow, held one for 12. So
 * everything a page may wait long for is asked in turn, here and nowhere else, and what the app
 * answers from what it holds, and every button, always has a way through.
 *
 * Whose turn is next:
 * - `asked`: what the screen shows now, a lookup or a scan turned to, the last asked first;
 * - `picture`: a picture beside it (components/media/ArtImage), one on the screen first;
 * - `ahead`: a scan not yet turned to;
 * - `cover`: a missing cover looked up online (lib/artFallback).
 */
export type LineKind = "asked" | "picture" | "ahead" | "cover";

/** The most out at once, of each and of them together. */
type Most = readonly (readonly [of: readonly LineKind[], most: number])[];

/** On a second screen: four of the six, the live channel being the fifth and the sixth left for a button.
 *  Neither the lookups nor the pictures ever take every place, or a page's covers would wait out its
 *  notes, and its notes a row of covers; and a missing cover, the slowest, leaves the other pictures
 *  theirs. */
export const ON_A_SCREEN: Most = [
  [["asked", "picture", "ahead", "cover"], 4],
  [["asked", "ahead"], 3],
  [["ahead"], 2],
  [["picture", "cover"], 2],
  [["cover"], 1],
];
/** In the window nothing shares a line with its buttons: here it only paces the scans and the covers,
 *  which the archive and MusicBrainz are asked for a few at a time. */
export const IN_THE_WINDOW: Most = [
  [["asked", "ahead"], 3],
  [["cover"], 3],
];

/** A place in the line. */
export interface Turn {
  /** Over, answered or not wanted any more: its place is the next one's. Said twice, it is once. */
  done(): void;
  /** Wanted now, where it was asked for ahead. */
  now(): void;
}

interface Place {
  kind: LineKind;
  go: () => void;
  /** Whether it is on the screen now. */
  seen: () => boolean;
  at: "waiting" | "out" | "over";
}

const ORDER: readonly LineKind[] = ["asked", "picture", "ahead", "cover"];
let waiting: Place[] = [];
const out = new Set<Place>();

const hasRoom = (kind: LineKind): boolean =>
  (onDisplayPage() ? ON_A_SCREEN : IN_THE_WINDOW).every(
    ([of, most]) => !of.includes(kind) || [...out].filter((p) => of.includes(p.kind)).length < most,
  );

function next(): Place | undefined {
  for (const kind of ORDER) {
    const of = waiting.filter((p) => p.kind === kind);
    if (of.length === 0 || !hasRoom(kind)) continue;
    return kind === "asked" ? of[of.length - 1] : (of.find((p) => p.seen()) ?? of[0]);
  }
  return undefined;
}

function move(): void {
  for (let p = next(); p; p = next()) {
    const place = p;
    waiting = waiting.filter((w) => w !== place);
    out.add(place);
    place.at = "out";
    place.go();
  }
}

/** Waits for a turn: `go` is called when it comes, at once when there is a place. */
export function askForTurn(kind: LineKind, go: () => void, seen = (): boolean => false): Turn {
  const place: Place = { kind, go, seen, at: "waiting" };
  waiting.push(place);
  move();
  return {
    done: () => {
      if (place.at === "over") return;
      if (place.at === "out") out.delete(place);
      else waiting = waiting.filter((w) => w !== place);
      place.at = "over";
      move();
    },
    now: () => {
      if (place.at !== "waiting") return;
      place.kind = "asked";
      waiting = [...waiting.filter((w) => w !== place), place];
      move();
    },
  };
}

/** `ask`, once its turn comes; its place is the next one's when it ends, however it does. */
export function inTurn<T>(
  kind: LineKind,
  ask: () => Promise<T>,
  took: (turn: Turn) => void = () => {},
): Promise<T> {
  return new Promise((yes, no) => {
    const turn = askForTurn(kind, () => {
      void ask()
        .then(yes, no)
        .finally(() => turn.done());
    });
    took(turn);
  });
}
