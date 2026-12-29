import { isUnanswered, type NotesUnanswered } from "@shared/model";
import { heardFrom, whenBack } from "@/lib/backAgain";
import { Lru } from "@/lib/lru";
import { notesRetryIn } from "@/lib/notesRetry";
import { answeredOrHad } from "@/lib/rememberedAnswers";

/**
 * ASKED AGAIN WHILE IT IS SHOWN (0.18.0-rc.5): a lookup MusicBrainz never answered (busy or away,
 * main's NotesUnanswered) is no "nothing on record". Told as nothing, an artist's discography drew
 * as on its way at every visit and went, unexplained, until a visit found MusicBrainz free. The
 * view is told it went unanswered, and it is asked again while the view stays, at the notes' waits
 * (lib/notesRetry), as is an ask that failed on its way (a second screen's lookups busy), which
 * says nothing of MusicBrainz. An answer that came in part (main marks it incomplete, as it does
 * the notes) is shown and asked again the same way. The waits spent, it is asked once MusicBrainz is
 * heard from again (lib/backAgain), the view saying meanwhile what it says when they are.
 */
export interface Asked<T> {
  key: string;
  /** The answer; what was had before where this ask had none; null with nothing had. */
  value: T | null;
  /** MusicBrainz never answered and nothing was had: "again" while another ask is coming, "spent"
   *  once they are done, the next visit asking again. */
  unanswered: "again" | "spent" | null;
  /** The answer shown is missing what MusicBrainz didn't answer for: "again" while another ask is
   *  coming, "spent" once they are done. */
  partial: "again" | "spent" | null;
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

/** Whether an answer came in part. */
const inPart = (v: unknown): boolean =>
  typeof v === "object" && v != null && (v as { incomplete?: unknown }).incomplete === true;

/** What one ask came to. */
export interface Heard<T> {
  /** The answer, or what was had before where this ask had none. */
  value: T | null;
  /** Main answered (a miss is an answer): neither MusicBrainz's silence nor an ask that failed on
   *  its way. */
  answered: boolean;
  /** MusicBrainz never answered this ask. */
  unanswered: boolean;
}

/**
 * ONE ASK OF MAIN, ITS SILENCE READ IN ONE PLACE: MusicBrainz not answering is a failed ask, so
 * what was had before stands and is never kept as "nothing" (lib/rememberedAnswers), and the next
 * visit is told of it (heardOf). A track's and an album's notes (components/notes/useNotes), an
 * artist's (lib/artistAnswers) and the lookups asked while shown (below) all ask through it.
 */
export async function askOnce<T>(
  kind: string,
  key: string,
  ask: () => Promise<T | NotesUnanswered | null>,
): Promise<Heard<T>> {
  let answered = false;
  let unanswered = false;
  const answer = ask().then((v) => {
    if (isUnanswered(v)) {
      unanswered = true;
      heardOf(kind, key, "unanswered");
      throw new Error("unanswered");
    }
    answered = true;
    heardOf(kind, key, "answered");
    return v;
  });
  const value = await answeredOrHad(kind, key, answer);
  if (answered && !inPart(value)) heardFrom("musicbrainz");
  return { value, answered, unanswered };
}

/** What a view says of notes MusicBrainz never answered for, where it has none to show. */
export const saidUnanswered = (unanswered: boolean, coming: boolean): "again" | "spent" | null =>
  !unanswered ? null : coming ? "again" : "spent";

/** Asks until it is answered, showing each answer; returns what stops it. */
export function askWhileShown<T>(
  kind: string,
  key: string,
  ask: () => Promise<T | NotesUnanswered | null>,
  show: (got: Asked<T>) => void,
): () => void {
  let live = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let leave = (): void => {};
  const round = (asked: number): void => {
    void askOnce(kind, key, ask).then(({ value, answered, unanswered }) => {
      if (!live) return;
      const part = inPart(value);
      const next = notesRetryIn(answered ? { incomplete: part } : null, asked);
      show({
        key,
        value,
        unanswered: saidUnanswered(unanswered && value == null, next != null),
        partial: saidUnanswered(part, next != null),
      });
      if (next != null) timer = setTimeout(() => round(asked + 1), next);
      else if (!answered || part) leave = whenBack("musicbrainz", () => round(asked + 1));
    });
  };
  round(0);
  return () => {
    live = false;
    clearTimeout(timer);
    leave();
  };
}
