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
  /** The subject has stood long enough to ask about (useSubjectSettled). */
  settled = true,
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
    // a skip through albums: shown as asked for, asked once it settles
    if (!settled) {
      setRecord(undefined);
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
  }, [key, releaseNonce, settled]);
  return record;
}

/** How main is asked about the subject's album copy: the copy the screen shows, by its server and
 *  id (as the Library's menu asks), so main reads the same copy; with no copy known, the track by
 *  its names and its play's facts, as the panel asks. */
export function releaseRefOf(
  subject: LinerSubject | null,
  copy: TrackOnCopy | null,
): AlbumReleaseRef | null {
  const udn = copy?.album.serverUdn;
  if (copy && udn) return { album: { serverUdn: udn, id: copy.album.id } };
  if (!subject?.artist || !subject.title || subject.held) return null;
  return {
    playing: {
      artist: subject.artist,
      title: subject.title,
      album: subject.album,
      duration: subject.duration,
      ...(subject.notes.facts ? { facts: subject.notes.facts } : {}),
    },
  };
}
