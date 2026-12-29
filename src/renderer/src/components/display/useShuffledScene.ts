import { useEffect, useRef, useState, useEffectEvent } from "react";
import type { DisplayScene } from "@shared/model";
import { titleAlone } from "@shared/smoip";
import { useStore } from "@/store";
import type { NowPlayingMeta } from "@/lib/format";
import { pickShuffled, sceneNeeds, type Shuffleable } from "./scenes";
import { useAnalyzable } from "./useSceneLive";

const DEFAULT_EXCLUDE: readonly string[] = ["sleeve"];

/**
 * The scene a host shows for the playing track: the one its setting names,
 * or when that is Shuffle, the shuffle's draw for this track (never the one
 * before) on the display-wide order, cadence and exclusions. Each host draws
 * for itself: display mode and the Now Playing tile keep separate choices,
 * so separate draws.
 */
export function useShuffledScene(
  chosen: DisplayScene,
  meta: Pick<NowPlayingMeta, "title" | "subtitle" | "album">,
): { shuffled: Shuffleable; active: Shuffleable } {
  const shuffleOrder = useStore((s) => s.settings.displayShuffleOrder);
  const shuffleEvery = useStore((s) => s.settings.displayShuffleEvery);
  const excludeRaw = useStore((s) => s.settings.displayShuffleExclude);
  const shuffleExclude = excludeRaw ?? DEFAULT_EXCLUDE;
  const trackSig = `${meta.title ?? ""}␟${meta.subtitle ?? ""}␟${meta.album ?? ""}`;
  const albumSig = meta.album ?? "";
  // a title on its way without its artist and album is no track yet: counted, it was one more track
  // and one more album at a change within one
  const alone = useStore((s) => titleAlone(s.playState));
  const [shuffled, setShuffled] = useState<Shuffleable>(() =>
    pickShuffled(null, shuffleOrder, shuffleExclude),
  );
  const shuffledRef = useRef(shuffled);
  // whether what plays can drive the analysis scenes: when it cannot, the draw is from the
  // scenes that draw anyway, so Shuffle never lands on one that would only stand the art in
  const analyzable = useAnalyzable(chosen === "shuffle");
  const analyzableRef = useRef(analyzable);
  analyzableRef.current = analyzable;
  // how many tracks the shown scene has had, and the album it began on; the draw is due when
  // the count reaches "every" (or the album changes), and at once when Shuffle is chosen
  const sinceRef = useRef(0);
  const albumRef = useRef(albumSig);
  const wasShuffleRef = useRef(false);
  const countedRef = useRef<string | null>(null);
  const drawShuffled = useEffectEvent(() => {
    if (chosen !== "shuffle") {
      wasShuffleRef.current = false;
      return;
    }
    let due = !wasShuffleRef.current;
    if (!due && (alone || trackSig === countedRef.current)) return;
    countedRef.current = trackSig;
    wasShuffleRef.current = true;
    if (shuffleEvery === "album") {
      if (albumSig !== albumRef.current) due = true;
    } else {
      sinceRef.current += 1;
      if (sinceRef.current >= shuffleEvery) due = true;
    }
    if (!due) return;
    sinceRef.current = 0;
    albumRef.current = albumSig;
    const next = pickShuffled(
      shuffledRef.current,
      shuffleOrder,
      shuffleExclude,
      analyzableRef.current,
    );
    shuffledRef.current = next;
    setShuffled(next);
    // the order and the exclusions ride the refs' values at draw time; only a track or a mode
    // change draws
  });
  useEffect(() => drawShuffled(), [trackSig, alone, chosen]);
  // a scene left out while it is up gives way at once
  const giveWay = useEffectEvent(() => {
    if (chosen !== "shuffle" || !shuffleExclude.includes(shuffledRef.current)) return;
    const next = pickShuffled(shuffledRef.current, shuffleOrder, shuffleExclude);
    shuffledRef.current = next;
    setShuffled(next);
  });
  const excluded = shuffleExclude.join(",");
  useEffect(() => giveWay(), [excluded, chosen]);
  // a scene that needs the analysis gives way once it is definite there will be none (the
  // track turned out unreadable, or a station came on without a track change)
  useEffect(() => {
    if (chosen !== "shuffle" || analyzable || sceneNeeds(shuffledRef.current) === "any") return;
    const next = pickShuffled(shuffledRef.current, shuffleOrder, shuffleExclude, false);
    shuffledRef.current = next;
    setShuffled(next);
  }, [analyzable, chosen, shuffleOrder, shuffleExclude]);
  return { shuffled, active: chosen === "shuffle" ? shuffled : chosen };
}
