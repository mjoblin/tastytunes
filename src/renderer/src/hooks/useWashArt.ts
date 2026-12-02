import { useStore } from "@/store";
import { deriveNowPlaying } from "@/lib/format";
import { useBestArt } from "@/lib/bestArt";
import { useRadioCover } from "@/lib/radioCover";
import { useDecodedArt } from "@/hooks/useDecodedArt";

/**
 * THE WASH'S PICTURE (one home, 0.18.0): what the ambient wash behind a surface draws, the window's
 * and a second screen's Liner Notes alike. The same best-art rule as the hero (lib/bestArt), the
 * song's own cover on the radio included (lib/radioCover), and the last DECODED picture, so a slow
 * remote cover never blanks the wash while it downloads (useDecodedArt). `artActive` is the
 * playing art the caller lets show (none while disconnected or in standby, in the window).
 */
export function useWashArt(artActive: string | null): string | null | undefined {
  const playState = useStore((s) => s.playState);
  const nowPlaying = useStore((s) => s.nowPlaying);
  const meta = deriveNowPlaying(playState, nowPlaying);
  const best = useRadioCover(
    artActive ? meta : null,
    useBestArt(
      artActive,
      !meta.isRadio && meta.title
        ? { title: meta.title, artist: meta.subtitle ?? null, album: meta.album ?? null }
        : null,
    ),
  );
  return useDecodedArt(best).art;
}
