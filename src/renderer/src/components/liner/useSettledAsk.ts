import { useEffect, useRef, useState } from "react";
import type { NotesUnanswered } from "@shared/model";
import type { LinerSubject } from "./useLinerSubject";
import { useSubjectSettled } from "./useSubjectSettled";
import { askWhileShown, wentUnanswered, type Asked } from "@/lib/askAgain";
import { recall } from "@/lib/rememberedAnswers";

/** What the screen shows of an ask: its value as useSettledAsk gives it, and whether MusicBrainz
 *  never answered it (lib/askAgain). */
export interface SettledAnswer<T> {
  value: T | null | undefined;
  unanswered: Asked<T>["unanswered"];
}

/**
 * ONE WAY TO ASK MAIN ABOUT WHAT THE SCREEN SHOWS, ONCE IT HAS SETTLED (0.18.0): skipping through
 * albums with the screen open must not set off a lookup for each (the settle, useSubjectSettled),
 * and the settle is this hook's, not a step each asker must remember. Asked once a key (the album's
 * copy, the artist's name) after the subject has stood, and again while it is shown when the ask
 * went unanswered (lib/askAgain); the answer kept for the key it was asked for, so another album's
 * never shows. An answer had before for the key (lib/rememberedAnswers, under `kind`) shows at once
 * while it is asked again, and so does one MusicBrainz last left unanswered, said so. The value is
 * undefined while asked with none had (Arriving's placeholder), null when main had none or there is
 * nothing to ask (no key).
 */
export function useSettledAnswer<T>(
  /** What is asked, naming its answers in the screen's memory ("artist-albums"). */
  kind: string,
  subject: LinerSubject | null,
  key: string | null,
  ask: () => Promise<T | NotesUnanswered | null>,
): SettledAnswer<T> {
  const settled = useSubjectSettled(subject);
  const [got, setGot] = useState<Asked<T> | null>(null);
  const latest = useRef(ask);
  // kept current before the ask below runs (effects run in the order they're declared)
  useEffect(() => {
    latest.current = ask;
  });
  useEffect(() => {
    if (!key || !settled) return;
    return askWhileShown<T>(kind, key, () => latest.current(), setGot);
  }, [kind, key, settled]);
  if (!key) return { value: null, unanswered: null };
  if (got?.key === key) return got;
  const had = recall<T>(kind, key);
  return had === undefined && wentUnanswered(kind, key)
    ? { value: null, unanswered: "again" }
    : { value: had, unanswered: null };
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
