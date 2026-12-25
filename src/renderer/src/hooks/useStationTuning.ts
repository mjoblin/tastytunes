import { useTapWait } from "@/hooks/useTapWait";
import { playStation, type PlayableStation } from "@/lib/radio";
import { nameKey } from "@shared/keys";

/**
 * A station clicked in the window, "tuning in…" until it shows up in play_state (matched against
 * `playingName`, see playingStationName): the wait every tap has (hooks/useTapWait), for Radio,
 * Favorites and Search alike. A refused command clears it at once (the failure itself is said by
 * the api layer).
 */
export function useStationTuning(playingName: string | null): {
  /** URL of the station on its way to playing, or null. */
  tuningUrl: string | null;
  play(st: PlayableStation): Promise<void>;
} {
  const { tapped, tap } = useTapWait<PlayableStation>((st) => playingName === nameKey(st.name));
  const play = async (st: PlayableStation): Promise<void> => {
    await tap(st, () => playStation(st));
  };
  return { tuningUrl: tapped?.url ?? null, play };
}
