import { useEffect } from "react";
import { useStore } from "@/store";
import { playingQuery, useBestArt } from "@/lib/bestArt";
import { deriveNowPlaying } from "@/lib/format";
import { Lru } from "@/lib/lru";
import { artAccent } from "@/lib/artAccent";
import { coverPixels } from "@/lib/coverPixels";
import { heardFrom, picturesFrom, whenBack } from "@/lib/backAgain";
import { fetchArtSoon } from "@/lib/fetchArtSoon";

// Per-album accent: the color of the current art (lib/artAccent) retints the app's
// accent by overriding --accent-rgb on :root. Art is fetched through the main
// process (data URL) so the canvas isn't CORS-tainted.
//
// The art is the cover the app shows (lib/bestArt), past a dead streamer address too, asking no
// files as the other small pictures do; on the radio it is the station's logo, so the color stays
// the station's from song to song.

const cache = new Lru<string, string | null>(80); // theme|artUrl -> "r g b" | null

export function useArtAccent(
  on: boolean,
  playingArt: string | null,
  theme: "dark" | "light" = "dark",
): void {
  const playState = useStore((s) => s.playState);
  const nowPlaying = useStore((s) => s.nowPlaying);
  const artUrl = useBestArt(
    on ? playingArt : null,
    on ? playingQuery(deriveNowPlaying(playState, nowPlaying)) : null,
    false,
  );
  useEffect(() => {
    const root = document.documentElement;
    const apply = (rgb: string | null): void => {
      if (rgb) root.style.setProperty("--accent-rgb", rgb);
      else root.style.removeProperty("--accent-rgb");
    };

    if (!artUrl) {
      apply(null);
      return;
    }
    const key = `${theme}|${artUrl}`;
    if (cache.has(key)) {
      apply(cache.get(key) ?? null);
      return;
    }

    let cancelled = false;
    let leave = (): void => {};
    const ask = async (waited = false): Promise<void> => {
      let rgb: string | null = null;
      // a cover main could not fetch is asked again, and kept as no answer (fetchArtSoon), then
      // once its server is back (lib/backAgain)
      const art = await fetchArtSoon(artUrl, () => !cancelled);
      if (cancelled) return;
      if (!art) {
        apply(null);
        leave = whenBack(picturesFrom(artUrl), () => void ask(true));
        return;
      }
      if (waited) heardFrom(picturesFrom(artUrl));
      try {
        rgb = await dominantColor(art.dataUrl, theme);
      } catch {
        rgb = null;
      }
      // (a picture in hand, main's kept copy, is worked out again rather than kept as its own key)
      if (!artUrl.startsWith("data:")) cache.set(key, rgb);
      if (!cancelled) apply(rgb);
    };
    void ask();

    return () => {
      cancelled = true;
      leave();
    };
  }, [artUrl, theme]);
}

/** The cover's 32 × 32 pixels (lib/coverPixels), its accent worked out by artAccent. */
async function dominantColor(dataUrl: string, theme: "dark" | "light"): Promise<string | null> {
  const data = await coverPixels(dataUrl, 32);
  if (!data) return null;
  const rgb = artAccent(data, theme);
  return rgb ? rgb.join(" ") : null;
}
