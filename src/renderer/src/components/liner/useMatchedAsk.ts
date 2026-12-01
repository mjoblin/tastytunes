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
 * shows.
 */
export function useMatchedAsk<T>(
  subject: LinerSubject,
  copy: TrackOnCopy | null,
  record: AlbumRecord | null | undefined,
  ask: (ref: AlbumReleaseRef) => Promise<T | null>,
  when: (match: NonNullable<AlbumRecord["state"]["match"]>) => boolean = () => true,
): T | null {
  const notesOn = useStore((s) => s.settings.artistInfo);
  const match = record?.state.match ?? null;
  const release = match?.release && when(match) ? match.release : null;
  const [got, setGot] = useState<{ of: string; value: T | null } | null>(null);
  const latest = useRef({ subject, copy, ask });
  // kept current before the ask below runs (effects run in the order they're declared)
  useEffect(() => {
    latest.current = { subject, copy, ask };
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
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [release, notesOn]);
  return got?.of === release ? got.value : null;
}
