import { useEffect, useState } from "react";
import { playingTrackKey } from "@shared/smoip";
import { useStore } from "@/store";

/**
 * Scrub-and-hold state for a seek slider, shared by the playback bar and the
 * tray panel.
 *
 * Two problems, one hook. While DRAGGING, the thumb must track the pointer
 * rather than the streamer's ~1s-late pushes (`scrub`). And after RELEASE, the
 * thumb must hold the seek target until the device's playhead catches up
 * (`seekHold`) — otherwise it snaps back to the stale position, then jumps
 * forward when the seek lands. The bar solved the snap-back long ago; the
 * panel shipped without it and had the visible snap until this was extracted.
 *
 * The hold clears when the playhead arrives within 2s of the target, or after
 * 3s regardless — a seek the device ignored must not pin the display forever —
 * or at once when the track changes (a seek into a track's last second goes to
 * the next one: main/device/commandFrames seekLanding), told by the track
 * itself, never its length (two neighbors may share one).
 *
 * A DRAG BELONGS TO THE TRACK IT BEGAN IN: let go after that track has given
 * way to the next, it seeks nothing, since the spot was chosen in the other
 * (as a second screen's bar does, components/media/Waveform).
 */
export function useSeekScrub(
  position: number,
  duration: number | null,
  seek: (positionSecs: number) => void,
): {
  /** What the readout and slider should show right now. */
  shownPosition: number;
  /** Wire these straight onto the Slider. */
  slider: {
    onScrub(v: number): void;
    onCancel(): void;
    onCommit(v: number): void;
  };
} {
  /** Where the drag is, and the track it began in. */
  const [scrub, setScrub] = useState<{ at: number; track: string } | null>(null);
  const track = useStore((s) => playingTrackKey(s.playState));
  /** The seek's target, and the track it was made in. */
  const [seekHold, setSeekHold] = useState<{ at: number; track: string } | null>(null);

  useEffect(() => {
    if (seekHold == null) return;
    if (Math.abs(position - seekHold.at) < 2 || track !== seekHold.track) setSeekHold(null);
  }, [seekHold, position, track]);
  // timed by the seek alone: the position moves four times a second while a track plays, and a
  // timer started again with each move would never run out
  useEffect(() => {
    if (seekHold == null) return;
    const t = setTimeout(() => setSeekHold(null), 3000);
    return () => clearTimeout(t);
  }, [seekHold]);
  const held = seekHold != null && track === seekHold.track ? seekHold.at : null;

  return {
    shownPosition: scrub != null && duration ? scrub.at * duration : (held ?? position),
    slider: {
      onScrub: (v: number) => setScrub((s) => ({ at: v, track: s?.track ?? track })),
      onCancel: () => setScrub(null),
      onCommit: (v: number) => {
        setScrub(null);
        // (a key's step has no drag before it, and seeks the track playing)
        if (scrub != null && scrub.track !== track) return;
        if (duration) {
          setSeekHold({ at: v * duration, track });
          seek(v * duration);
        }
      },
    },
  };
}
