import { useEffect, useRef, useState } from "react";
import type { LinerSubject } from "./useLinerSubject";
import { useSubjectSettled } from "./useSubjectSettled";

/**
 * ONE WAY TO ASK MAIN ABOUT WHAT THE SCREEN SHOWS, ONCE IT HAS SETTLED (0.18.0): skipping through
 * albums with the screen open must not set off a lookup for each (the settle, useSubjectSettled),
 * and the settle is this hook's, not a step each asker must remember. Asked once a key (the album's
 * copy, the artist's name) after the subject has stood; the answer kept for the key it was asked
 * for, so another album's never shows. undefined while asked (Arriving's placeholder), null when
 * main had none or there is nothing to ask (no key).
 */
export function useSettledAsk<T>(
  subject: LinerSubject | null,
  key: string | null,
  ask: () => Promise<T | null>,
): T | null | undefined {
  const settled = useSubjectSettled(subject);
  const [got, setGot] = useState<{ key: string; value: T | null } | null>(null);
  const latest = useRef(ask);
  // kept current before the ask below runs (effects run in the order they're declared)
  useEffect(() => {
    latest.current = ask;
  });
  useEffect(() => {
    if (!key || !settled) return;
    let live = true;
    void latest
      .current()
      .catch(() => null)
      .then((value) => {
        if (live) setGot({ key, value });
      });
    return () => {
      live = false;
    };
  }, [key, settled]);
  if (!key) return null;
  return got?.key === key ? got.value : undefined;
}
