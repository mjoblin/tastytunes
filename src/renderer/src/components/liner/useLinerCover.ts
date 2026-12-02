import { useStore } from "@/store";
import { deriveNowPlaying } from "@/lib/format";
import { useBestArt } from "@/lib/bestArt";
import { useRadioCover } from "@/lib/radioCover";
import { useDecodedArt } from "@/hooks/useDecodedArt";
import { useQueueSourceActive } from "@/hooks/useQueueSourceActive";
import { artSrc } from "@/lib/artSrc";
import { onDisplayPage } from "@/lib/onDisplayPage";
import type { LinerSubject } from "./useLinerSubject";

/**
 * THE SUBJECT'S COVER (0.18.0), one rule for the Album tab's sleeve and the Track tab's: while it
 * plays, the hero's own picture (the best art, a station's announced song's cover); held or last
 * played, the subject's. Decoded before it shows.
 */
export function useLinerCover(subject: LinerSubject): string | null | undefined {
  const playState = useStore((s) => s.playState);
  const nowPlaying = useStore((s) => s.nowPlaying);
  const queueSourceActive = useQueueSourceActive();
  const meta = deriveNowPlaying(playState, nowPlaying);
  const heroQuery =
    !meta.isRadio && meta.title
      ? { title: meta.title, artist: meta.subtitle ?? null, album: meta.album ?? null }
      : null;
  const playingArt = useRadioCover(meta, useBestArt(meta.artUrl, heroQuery, queueSourceActive));
  const art = subject.playing ? playingArt : subject.artUrl;
  // on a second screen, a library picture comes through the app's display server (lib/artSrc), as
  // every other cover there does: the library's own address may not be one the tablet can reach
  return useDecodedArt(onDisplayPage() ? artSrc(art, 480) : art).art;
}
