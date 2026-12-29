import { useEffect, useRef, useState } from "react";
import type { NotesUnanswered } from "@shared/model";
import type { LinerSubject } from "./useLinerSubject";
import { useSubjectSettled } from "./useSubjectSettled";
import { askWhileShown, wentUnanswered, type Asked } from "@/lib/askAgain";
import { hadNothing, recall } from "@/lib/rememberedAnswers";

/** What the screen shows of an ask: its value as useSettledAsk gives it, and whether MusicBrainz
 *  never answered it, or answered only in part (lib/askAgain). */
export interface SettledAnswer<T> {
  value: T | null | undefined;
  unanswered: Asked<T>["unanswered"];
  partial: Asked<T>["partial"];
}

/**
 * ONE WAY TO ASK MAIN ABOUT WHAT THE SCREEN SHOWS, ONCE IT HAS SETTLED (0.18.0): skipping through
 * albums with the screen open must not set off a lookup for each (the settle, useSubjectSettled),
 * and the settle is this hook's, not a step each asker must remember. Asked once a key (the album's
 * copy, the artist's name) after the subject has stood, and again while it is shown when the ask
 * went unanswered (lib/askAgain); the answer kept for the key it was asked for, so another album's
 * never shows. An answer had before for the key (lib/rememberedAnswers, under `kind`) shows at once
 * while it is asked again, and so does one MusicBrainz last left unanswered, said so. The value is
 * undefined while asked with none had (Arriving's placeholder), null when main had none, last time
 * included (hadNothing), or there is nothing to ask (no key).
 */
export function useSettledAnswer<T>(
  /** What is asked, naming its answers in the screen's memory ("artist-albums"). */
  kind: string,
  subject: LinerSubject | null,
  key: string | null,
  ask: () => Promise<T | NotesUnanswered | null>,
): SettledAnswer<T> {
  return useAnswer(kind, useSubjectSettled(subject), key, ask);
}

/** What both ways of asking share: the ask while `ready`, its answer kept for its key, and what was
 *  had or known before one. A turn of `again` asks once more for the same key, the answer shown
 *  standing until the new one lands. */
function useAnswer<T>(
  kind: string,
  ready: boolean,
  key: string | null,
  ask: () => Promise<T | NotesUnanswered | null>,
  again = 0,
): SettledAnswer<T> {
  const [got, setGot] = useState<Asked<T> | null>(null);
  const latest = useRef(ask);
  // kept current before the ask below runs (effects run in the order they're declared)
  useEffect(() => {
    latest.current = ask;
  });
  useEffect(() => {
    if (!key || !ready) return;
    return askWhileShown<T>(kind, key, () => latest.current(), setGot);
  }, [kind, key, ready, again]);
  if (!key) return { value: null, unanswered: null, partial: null };
  if (got?.key === key) return got;
  const had = recall<T>(kind, key);
  return had === undefined && wentUnanswered(kind, key)
    ? { value: null, unanswered: "again", partial: null }
    : { value: had ?? (hadNothing(kind, key) ? null : undefined), unanswered: null, partial: null };
}

/** The answer alone, for a part that shows nothing without one. */
export function useSettledAsk<T>(
  kind: string,
  subject: LinerSubject | null,
  key: string | null,
  ask: () => Promise<T | NotesUnanswered | null>,
): T | null | undefined {
  return useSettledAnswer(kind, subject, key, ask).value;
}

/** THE SAME FOR WHAT THE APP HOLDS ITSELF (the library's credits, the analysis): nothing asks the
 *  world, so there is no settle to wait for. A new `again` asks once more (the analysis measured
 *  another track). */
export function useHeldAsk<T>(
  kind: string,
  key: string | null,
  ask: () => Promise<T | null>,
  again = 0,
): T | null | undefined {
  return useAnswer(kind, true, key, ask, again).value;
}
