import { useEffect, useRef, useState } from "react";
import type { AlbumRecord, AlbumReleaseRef, TrackOnCopy } from "@shared/model";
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
  const latest = useRef({ subject, copy });
  // kept current before the ask below runs (effects run in the order they're declared)
  useEffect(() => {
    latest.current = { subject, copy };
  });
  useEffect(() => {
    const ref = releaseRefOf(latest.current.subject, latest.current.copy);
    if (!key || !ref) {
      setRecord(null);
      return;
    }
    let stale = false;
    setRecord(undefined);
    void tt
      .albumRecord(ref)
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

/** How main is asked about the subject's album copy: a page's album by its server and id, as the
 *  Library's menu asks; a track by its names, as the panel asks. */
export function releaseRefOf(
  subject: LinerSubject | null,
  copy: TrackOnCopy | null,
): AlbumReleaseRef | null {
  if (subject?.held === "album") {
    const udn = copy?.album.serverUdn;
    return copy && udn ? { album: { serverUdn: udn, id: copy.album.id } } : null;
  }
  if (!subject?.artist || !subject.title || subject.held) return null;
  return {
    playing: {
      artist: subject.artist,
      title: subject.title,
      album: subject.album,
      duration: subject.duration,
    },
  };
}
