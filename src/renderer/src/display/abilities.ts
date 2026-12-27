import { useEffect, useState } from "react";
import { transportAbilities, type TransportAbilities } from "@shared/transport";
import { useStore } from "@/store";

/** How long a button the source stops offering stays drawn: a skip passes through the streamer's
 *  buffering for 300 to 600 ms with pause and seek dropped from its controls (docs/streamer.md),
 *  and the page drew the play button and the seek bar out and back in for it. */
const ABILITY_SETTLE_MS = 1_200;
const ABILITIES = [
  "canToggle",
  "canPrev",
  "canNext",
  "canSeek",
  "canShuffle",
  "canRepeat",
  "canStop",
] as const satisfies readonly (keyof TransportAbilities)[];

/** What the buttons are for this source, from its controls list, steady through a change: a button
 *  the source starts offering shows at once, one it stops offering goes only once that has lasted
 *  ABILITY_SETTLE_MS from the last track to come, so several quick skips are one change (a lost one
 *  past it is gone; main refuses a verb the source can't do). */
export function useAbilities(): TransportAbilities {
  const controls = useStore((s) => s.nowPlaying?.controls);
  const duration = useStore((s) => s.playState?.metadata?.duration ?? null);
  const track = useStore((s) => `${s.playState?.queue_index}|${s.playState?.metadata?.title}`);
  const now = transportAbilities(controls, duration);
  const nowKey = ABILITIES.map((k) => (now[k] ? "1" : "0")).join("");
  const [heldKey, setHeldKey] = useState(nowKey);
  useEffect(() => {
    // gains at once, losses later
    setHeldKey((h) => [...nowKey].map((c, i) => (c === "1" || h[i] === "1" ? "1" : "0")).join(""));
    const t = setTimeout(() => setHeldKey(nowKey), ABILITY_SETTLE_MS);
    return () => clearTimeout(t);
  }, [nowKey, track]);
  return Object.fromEntries(
    ABILITIES.map((k, i) => [k, heldKey[i] === "1"]),
  ) as unknown as TransportAbilities;
}
