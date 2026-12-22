import { isUnanswered, type NotesUnanswered } from "@shared/model";
import { Lru } from "@/lib/lru";
import { notesRetryIn } from "@/lib/notesRetry";
import { answeredOrHad } from "@/lib/rememberedAnswers";

/**
 * ASKED AGAIN WHILE IT IS SHOWN (0.18.0-rc.5): a lookup MusicBrainz never answered (busy or away,
 * main's NotesUnanswered) is no "nothing on record". Told as nothing, an artist's discography drew
 * as on its way at every visit and went, unexplained, until a visit found MusicBrainz free. The
 * view is told it went unanswered, and it is asked again while the view stays, at the notes' waits
 * (lib/notesRetry), as is an ask that failed on its way (a second screen's lookups busy), which
 * says nothing of MusicBrainz.
 */
export interface Asked<T> {
  key: string;
  /** The answer; what was had before where this ask had none; null with nothing had. */
  value: T | null;
  /** MusicBrainz never answered and nothing was had: "again" while another ask is coming, "spent"
   *  once they are done, the next visit asking again. */
  unanswered: "again" | "spent" | null;
}

/** What MusicBrainz never answered for, until it does: a view back on it says so at once, rather
 *  than drawing it as asked for the first time. */
const silent = new Lru<string, true>(200);
const slot = (kind: string, key: string): string => `${kind}\u0000${key}`;

/** Whether MusicBrainz didn't answer the last time this was asked. */
export const wentUnanswered = (kind: string, key: string): boolean => silent.has(slot(kind, key));

/** What an ask came to, for the next visit: unanswered, or answered (a miss is an answer). An ask
 *  that failed on its way says nothing of MusicBrainz and isn't told here. */
export function heardOf(kind: string, key: string, was: "answered" | "unanswered"): void {
  if (was === "answered") silent.delete(slot(kind, key));
  else silent.set(slot(kind, key), true);
}

/** Asks until it is answered or the waits are spent, showing each answer; returns what stops it. */
export function askWhileShown<T>(
  kind: string,
  key: string,
  ask: () => Promise<T | NotesUnanswered | null>,
  show: (got: Asked<T>) => void,
): () => void {
  let live = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const round = (asked: number): void => {
    let answered = false;
    let unanswered = false;
    const answer = ask().then((v) => {
      if (isUnanswered(v)) {
        unanswered = true;
        throw new Error("unanswered");
      }
      answered = true;
      return v;
    });
    void answeredOrHad(kind, key, answer).then((value) => {
      if (answered || unanswered) heardOf(kind, key, answered ? "answered" : "unanswered");
      if (!live) return;
      const next = answered ? null : notesRetryIn(null, asked);
      const said = unanswered && value == null;
      show({ key, value, unanswered: said ? (next != null ? "again" : "spent") : null });
      if (next != null) timer = setTimeout(() => round(asked + 1), next);
    });
  };
  round(0);
  return () => {
    live = false;
    clearTimeout(timer);
  };
}
