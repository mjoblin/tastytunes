import { useCallback } from "react";
import { tt } from "@/api";
import { useStore } from "@/store";
import { onDisplayPage } from "@/lib/onDisplayPage";
import { queueRowFor, useQueueJumpHere, type JumpTrack } from "./queueJump";

/** A track of the playing album to move to in the queue: a function that does it, or null where
 *  the queue doesn't hold it (or a second screen may not steer). The window plays the queue's row
 *  (playQueueId); a second screen asks its page (lib/queueJump's offer). */
export function useTrackJump(): (track: JumpTrack) => (() => void) | null {
  const items = useStore((s) => s.queue?.items ?? null);
  const playId = useStore((s) => s.effectivePlayId);
  const pageJump = useQueueJumpHere();
  return useCallback(
    (track) => {
      if (onDisplayPage()) return pageJump ? pageJump(track) : null;
      const rows = (items ?? []).map((it) => ({
        id: it.id as number,
        title: it.metadata?.title ?? null,
        album: it.metadata?.album ?? null,
        artist: it.metadata?.artist ?? null,
        duration: it.metadata?.duration ?? null,
      }));
      const id = queueRowFor(rows, playId, track);
      return id == null ? null : () => void tt.command({ type: "playQueueId", queueId: id });
    },
    [items, playId, pageJump],
  );
}
