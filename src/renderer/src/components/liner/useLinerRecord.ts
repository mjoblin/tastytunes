import { useEffect, useRef, useState } from "react";
import type { AlbumRecord, TrackOnCopy } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import type { LinerSubject } from "./useLinerSubject";

/**
 * THE RECORD IN HAND (0.18.0, Liner Notes step 2): the subject's album copy as main knows it, its
 * release (matched on the look when it has none) and that release's scans. undefined while asked,
 * null when the subject is no library copy (a station, a stream) or Liner notes is off. A choice of
 * release (the store's releaseNonce) asks again.
 */
export function useLinerRecord(
  subject: LinerSubject | null,
  copy: TrackOnCopy | null,
): AlbumRecord | null | undefined {
  const releaseNonce = useStore((s) => s.releaseNonce);
  const [record, setRecord] = useState<AlbumRecord | null | undefined>(undefined);
  // the record is the album's: asked once a copy, the playing track only naming which copy
  const key = copy?.album.copy?.key ?? null;
  const latest = useRef(subject);
  // kept current before the ask below runs (effects run in the order they're declared)
  useEffect(() => {
    latest.current = subject;
  });
  useEffect(() => {
    const s = latest.current;
    const q =
      s?.artist && s.title
        ? { artist: s.artist, title: s.title, album: s.album, duration: s.duration }
        : null;
    if (!key || !q) {
      setRecord(null);
      return;
    }
    let stale = false;
    setRecord(undefined);
    void tt
      .albumRecord({ playing: q })
      .then((r) => {
        if (!stale) setRecord(r);
      })
      .catch(() => {
        if (!stale) setRecord(null);
      });
    return () => {
      stale = true;
    };
  }, [key, releaseNonce]);
  return record;
}
