import { useEffect, useRef, useState } from "react";
import type { AlbumRecord, AlbumReleaseRef, TrackOnCopy } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import type { LinerSubject } from "./useLinerSubject";
import { albumIdentity, copyId, sameAlbum, type AlbumIdentity } from "@/lib/albumIdentity";
import { answeredOrHad, hadNothing, recall } from "@/lib/rememberedAnswers";

/**
 * THE RECORD IN HAND (0.18.0, Liner Notes step 2): the subject's album copy as main knows it, its
 * release (matched on the look when it has none) and that release's scans. undefined while asked,
 * null when the subject is no library copy (a station, a stream) or Liner notes is off. A choice of
 * release (the store's releaseNonce) asks again. The record had before for the copy
 * (lib/rememberedAnswers) shows at once while it is asked again; while another copy of the same
 * album is asked (a play's facts can name the other copy for a beat), or a choice is read, the
 * record shown stands until the new one lands, rather than everything it carries going and coming
 * back (and the page's height with it).
 */
export function useLinerRecord(
  subject: LinerSubject | null,
  copy: TrackOnCopy | null,
  /** The subject has stood long enough to ask about (useSubjectSettled). */
  settled = true,
): AlbumRecord | null | undefined {
  const releaseNonce = useStore((s) => s.releaseNonce);
  // the record is the album's: asked once a copy, the playing track only naming which copy
  const key = copyId(copy);
  // the album itself: another copy of it keeps the record shown while its own is asked, another
  // album of its title never
  const album = albumIdentity(subject, copy);
  const [got, setGot] = useState<{
    key: string;
    album: AlbumIdentity | null;
    record: AlbumRecord | null;
  } | null>(null);
  const latest = useRef({ subject, copy, album });
  // kept current before the ask below runs (effects run in the order they're declared)
  useEffect(() => {
    latest.current = { subject, copy, album };
  });
  useEffect(() => {
    const ref = releaseRefOf(latest.current.subject, latest.current.copy);
    // a skip through albums: shown as asked for, asked once it settles
    if (!key || !ref || !settled) return;
    let stale = false;
    const of = latest.current.album;
    // a failed ask shows the record had, never "nothing" over it (lib/rememberedAnswers)
    void answeredOrHad("album-record", key, tt.albumRecord(ref)).then((r) => {
      if (!stale) setGot({ key, album: of, record: r });
    });
    return () => {
      stale = true;
    };
  }, [key, releaseNonce, settled]);
  if (!key || !releaseRefOf(subject, copy)) return null;
  if (got?.key === key) return got.record;
  const had = recall<AlbumRecord>("album-record", key);
  if (had !== undefined) return had;
  if (hadNothing("album-record", key)) return null;
  return got != null && sameAlbum(got.album, album) ? got.record : undefined;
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
  // a held album or artist names no track; a held track is asked by its names as a playing one is
  if (!subject?.artist || !subject.title || (subject.held && subject.held !== "track")) return null;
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
