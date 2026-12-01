import { useEffect, useRef, useState } from "react";
import type { AlbumRecord, AlbumReleaseRef, TrackOnCopy } from "@shared/model";
import { useStore } from "@/store";
import type { LinerSubject } from "./useLinerSubject";
import { releaseRefOf } from "./useLinerRecord";

/**
 * ONE WAY TO ASK MAIN ABOUT THE MATCHED RELEASE (0.18.0; the pressing, who played on which track and
 * where it was made each asked it so): asked once the record names a match (and only when `when`
 * says, the pressing needing one that names the pressing), again when the match changes, nothing
 * with Liner notes off; the answer kept for the release it was asked for, so another album's never
 * shows. An answer that may show only so long (`until`: Discogs's six hours) is dropped then and
 * asked again while it is still on screen. undefined while asked (the record itself still on its
 * way, or its release asked and not yet answered: Arriving's placeholder), null when there is
 * nothing to ask or nothing came back (a failed ask included).
 */
export function useMatchedAsk<T>(
  subject: LinerSubject,
  copy: TrackOnCopy | null,
  record: AlbumRecord | null | undefined,
  ask: (ref: AlbumReleaseRef) => Promise<T | null>,
  when: (match: NonNullable<AlbumRecord["state"]["match"]>) => boolean = () => true,
  /** When an answer stops being shown (ms since the epoch); null to keep it. */
  until: (value: T) => number | null = () => null,
): T | null | undefined {
  const notesOn = useStore((s) => s.settings.artistInfo);
  const match = record?.state.match ?? null;
  const release = match?.release && when(match) ? match.release : null;
  const [got, setGot] = useState<{ of: string; value: T | null } | null>(null);
  // a turn of this asks again (an answer past its time)
  const [again, setAgain] = useState(0);
  const latest = useRef({ subject, copy, ask, until });
  // kept current before the ask below runs (effects run in the order they're declared)
  useEffect(() => {
    latest.current = { subject, copy, ask, until };
  });
  useEffect(() => {
    const ref = releaseRefOf(latest.current.subject, latest.current.copy);
    if (!release || !notesOn || !ref) return;
    let stale = false;
    void latest.current
      .ask(ref)
      .then((value) => {
        if (!stale) setGot({ of: release, value });
      })
      .catch(() => {
        // said as none, so the placeholder doesn't stand for good
        if (!stale) setGot({ of: release, value: null });
      });
    return () => {
      stale = true;
    };
  }, [release, notesOn, again]);
  const answered = got?.of === release;
  const value = answered ? got.value : null;
  const ends = value != null ? latest.current.until(value) : null;
  useEffect(() => {
    if (ends == null) return;
    const drop = (): void => {
      setGot(null);
      setAgain((n) => n + 1);
    };
    const wait = ends - Date.now();
    if (wait <= 0) {
      drop();
      return;
    }
    const t = setTimeout(drop, wait);
    return () => clearTimeout(t);
  }, [ends]);
  if (!notesOn) return null;
  return record === undefined || (release != null && !answered) ? undefined : value;
}
