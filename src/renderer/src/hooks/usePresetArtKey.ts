import { useCallback } from "react";
import type { PresetItem } from "@shared/smoip";
import { presetArtKey } from "@shared/savedFaces";
import { useIndexPools } from "@/hooks/useIndexPools";
import { useStore } from "@/store";

/** What a preset's cover is looked for by where its own is gone (shared/savedFaces), on this streamer
 *  or the one named. */
export function usePresetArtKey(): (preset: PresetItem, streamer?: string) => string | null {
  const kept = useStore((s) => s.settings.presetArtists);
  const udn = useStore((s) => s.systemInfo?.udn);
  const pools = useIndexPools();
  return useCallback(
    (p, streamer = udn) => presetArtKey(p, kept, streamer, pools),
    [kept, udn, pools],
  );
}
