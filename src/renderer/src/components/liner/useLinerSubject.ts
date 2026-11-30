import { useEffect, useMemo } from "react";
import { copiesOfTrack, type TrackOnCopy } from "@shared/model";
import { useStore } from "@/store";
import { deriveNowPlaying } from "@/lib/format";
import { useIndexPools } from "@/hooks/useIndexPools";

/**
 * WHAT THE LINER NOTES SCREEN IS ABOUT (0.18.0, Liner Notes step 2): the playing track by default.
 * With nothing playing it keeps the last thing played this session, so opening the screen between
 * albums shows the record just heard rather than an empty page. A track the library holds is found
 * on its album's copy by the rule main reads its release with (shared copiesOfTrack), so the
 * leaves can show the copy's own tracks, measures and plays.
 */
export interface LinerSubject {
  title: string;
  artist: string | null;
  album: string | null;
  artUrl: string | null;
  isRadio: boolean;
  /** Length in seconds, when the streamer says. */
  duration: number | null;
  /** Playing now, or the last thing played. */
  playing: boolean;
}

/** The last subject seen playing this session: what the screen shows once nothing plays. */
let lastPlayed: LinerSubject | null = null;

export function useLinerSubject(): {
  subject: LinerSubject | null;
  /** The library's copy of the subject's album with the subject's place on it, when held. */
  copy: TrackOnCopy | null;
} {
  const playState = useStore((s) => s.playState);
  const nowPlaying = useStore((s) => s.nowPlaying);
  const meta = deriveNowPlaying(playState, nowPlaying);
  const duration = meta.isRadio ? null : (playState?.metadata?.duration ?? null);
  const title = meta.title?.trim() || null;
  const now = useMemo(
    (): LinerSubject | null =>
      title
        ? {
            title,
            artist: meta.subtitle?.trim() || null,
            album: meta.album?.trim() || null,
            artUrl: meta.artUrl ?? null,
            isRadio: meta.isRadio,
            duration,
            playing: true,
          }
        : null,
    [title, meta.subtitle, meta.album, meta.artUrl, meta.isRadio, duration],
  );
  useEffect(() => {
    if (now) lastPlayed = now;
  }, [now]);
  const subject = useMemo(
    () => now ?? (lastPlayed ? { ...lastPlayed, playing: false } : null),
    [now],
  );
  const pools = useIndexPools(subject != null && !subject.isRadio);
  const copy = useMemo(() => {
    if (!subject || subject.isRadio || !subject.artist || !pools) return null;
    return (
      copiesOfTrack(
        {
          artist: subject.artist,
          title: subject.title,
          album: subject.album,
          duration: subject.duration,
        },
        pools,
      )[0] ?? null
    );
  }, [subject, pools]);
  return { subject, copy };
}
