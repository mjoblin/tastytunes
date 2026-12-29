import { useEffect, useRef, useState } from "react";
import type { AlbumRecord, AlbumReleaseRef, TrackOnCopy } from "@shared/model";
import { useStore } from "@/store";
import type { LinerSubject } from "./useLinerSubject";
import { releaseRefOf } from "./useLinerRecord";
import { albumIdentity, sameAlbum, type AlbumIdentity } from "@/lib/albumIdentity";
import { answeredOrHad, hadNothing, recall } from "@/lib/rememberedAnswers";

/**
 * ONE WAY TO ASK MAIN ABOUT THE MATCHED RELEASE (0.18.0; the pressing, who played on which track and
 * where it was made each asked it so): asked once the record names a match (and only when `when`
 * says, the pressing needing one that names the pressing), again when the match changes, nothing
 * with Liner notes off; the answer kept for the release it was asked for, so another album's never
 * shows. An answer that may show only so long (`until`: Discogs's six hours) is dropped then and
 * asked again while it is still on screen. The answer had before for the release
 * (lib/rememberedAnswers, under `kind`) shows at once while it is asked again, and while another
 * copy of the same album is asked (its play's facts naming the other copy for a beat) the answer
 * shown stands until the new one lands, rather than the part going and coming back. undefined
 * while asked with nothing to show (the record itself still on its way, or its release asked and
 * not yet answered: Arriving's placeholder), null when there is nothing to ask or nothing came
 * back (a failed ask included).
 */
export function useMatchedAsk<T>(
  /** What is asked, naming its answers in the screen's memory ("album-credits"). */
  kind: string,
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
  // named with the disc a copy is, when it is one disc of a set: another disc of the same release
  // has its own answer
  const release =
    match?.release && when(match)
      ? match.release + (match.medium != null ? `#${match.medium}` : "")
      : null;
  // the album it was asked for: another copy of it keeps the answer shown while asked, another
  // album of its title never
  const album = albumIdentity(subject, copy);
  const [got, setGot] = useState<{
    of: string;
    album: AlbumIdentity | null;
    value: T | null;
  } | null>(null);
  // a turn of this asks again (an answer past its time)
  const [again, setAgain] = useState(0);
  const latest = useRef({ subject, copy, ask, until, album });
  // kept current before the ask below runs (effects run in the order they're declared)
  useEffect(() => {
    latest.current = { subject, copy, ask, until, album };
  });
  useEffect(() => {
    const ref = releaseRefOf(latest.current.subject, latest.current.copy);
    if (!release || !notesOn || !ref) return;
    let stale = false;
    const of = latest.current.album;
    // a failed ask shows what was had, else none, so the placeholder doesn't stand for good
    // (lib/rememberedAnswers)
    void answeredOrHad(kind, release, latest.current.ask(ref)).then((value) => {
      if (!stale) setGot({ of: release, album: of, value });
    });
    return () => {
      stale = true;
    };
  }, [kind, release, notesOn, again]);
  const answered = got?.of === release;
  // not answered yet: the answer had for this release, else the same album's shown so far
  const had = !answered && release != null ? recall<T>(kind, release) : undefined;
  const fresh = (v: T): boolean => {
    const end = latest.current.until(v);
    return end == null || end > Date.now();
  };
  const held =
    had !== undefined && fresh(had)
      ? had
      : !answered && release != null && got != null && sameAlbum(got.album, album)
        ? got.value
        : undefined;
  const value = answered ? got.value : (held ?? null);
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
  if (held !== undefined) return held;
  if (record === undefined) return undefined;
  return release != null && !answered && !hadNothing(kind, release) ? undefined : value;
}
