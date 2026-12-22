import type { StreamerCommand } from "@shared/ipc";
import type { MediaQueueAction } from "@shared/model";
import type { ZonePlayStateState } from "@shared/smoip";

/**
 * WHAT ASKS FOR MUSIC (0.18.0): the commands and queue writes that start something, resume it or
 * move it on, as against the ones that only pause, turn it up or tidy the queue. The Mac's Now
 * Playing waits for one before it shows TastyTunes as playing (app/nowPlayingRules).
 */

const ASKS: ReadonlySet<StreamerCommand["type"]> = new Set([
  "play",
  "nextTrack",
  "previousTrack",
  "seek",
  "playQueueId",
  "recallPreset",
  "resumeHeld",
  "streamRadio",
  "setSource",
]);

const GOING: ReadonlySet<ZonePlayStateState> = new Set(["play", "buffering", "connecting"]);

/** Whether `cmd` asks for music, `state` being the streamer's now: a toggle does unless it pauses,
 *  and the power button does unless it is only for standby. */
export function commandAsksForMusic(
  cmd: StreamerCommand,
  state: ZonePlayStateState | null | undefined,
): boolean {
  if (cmd.type === "togglePlayback") return state == null || !GOING.has(state);
  if (cmd.type === "power") return cmd.power !== "NETWORK";
  return ASKS.has(cmd.type);
}

/** Whether a write to the queue plays what it adds. */
export const queueWritePlays = (action: MediaQueueAction): boolean =>
  action !== "APPEND" && action !== "PLAY_NEXT";
