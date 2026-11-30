import { useEffect, useState } from "react";
import { isRadioMetadata } from "@shared/smoip";
import { useStore } from "@/store";
import { usePlayingAnalysis } from "@/components/media/waveformAnalysis";
import { nowPlayingInfoTarget } from "@/lib/mediaInfo";
import { deriveNowPlaying } from "@/lib/format";
import type { SceneNeeds } from "./scenes/types";
import { SCENES_ORDERED } from "./scenes";

/**
 * WHETHER THE SCENES HAVE SOMETHING REAL TO DRAW (the docs say the scenes need
 * local media, but the UI did not make it obvious).
 * The feed marks every frame `real` when an analysis drives it; this is that
 * truth as React state, with the reason when it is not, so the picker can
 * show its tiles still and say why, and a host can caption the wall or the
 * tile with the same words. One home for the words, sceneIdleLine.
 *
 * The reasons, in the order they are told apart:
 *  - `radio`: a station plays (radio never has an analysis);
 *  - `elsewhere`: the source is not the library — AirPlay, a cast, a stream
 *    the library cannot place (nowPlayingInfoTarget's own local test, so this
 *    and the Info modal agree on what "local" means);
 *  - `analyzing`: a library track whose analysis is still being made (the
 *    first play of a track decodes and measures it, a few seconds);
 *  - `unanalyzed`: a library track the app could not read (the server refused
 *    the file, or the decode failed).
 */
export type SceneIdle = "radio" | "elsewhere" | "off" | "analyzing" | "unanalyzed" | "empty";

/** How long a library track's analysis must stay absent before the scenes yield: on a skip
 *  the playing file is resolved again and the analysis passes through absent, then loading,
 *  before the next record arrives — read literally, that dropped the wall to the art for a
 *  moment on every skip. A record turns the scenes on at once; a station or another source
 *  turns them off at once (those are definite); absence turns them off only after this. The
 *  Now Playing tile's own gate reads the same number. */
export const SCENE_ABSENT_MS = 1500;

function readLive(
  playState: ReturnType<typeof useStore.getState>["playState"],
  nowPlaying: ReturnType<typeof useStore.getState>["nowPlaying"],
  analysis: ReturnType<typeof usePlayingAnalysis>,
  analysisOn: boolean,
): { live: boolean; idle: SceneIdle | null } {
  if (isRadioMetadata(playState?.metadata)) return { live: false, idle: "radio" };
  if (nowPlayingInfoTarget(playState, nowPlaying)?.localQuery == null)
    return { live: false, idle: "elsewhere" };
  // the Audio analysis switch (Settings › Appearance) is the scenes' switch too: off
  // reads nothing, and the scenes used to analyze regardless (2026-09-17)
  if (!analysisOn) return { live: false, idle: "off" };
  if (analysis === "loading") return { live: false, idle: "analyzing" };
  if (analysis == null) return { live: false, idle: "unanalyzed" };
  return { live: true, idle: null };
}

/** `needs`: a scene that draws the deck (SceneNeeds "any") is live whenever something is
 *  loaded, a station or a cast included; the rest need the analysis. */
export function useSceneLive(
  enabled: boolean,
  needs: SceneNeeds = "analysis",
): { live: boolean; idle: SceneIdle | null } {
  const playState = useStore((s) => s.playState);
  const nowPlaying = useStore((s) => s.nowPlaying);
  const analysisOn = useStore((s) => s.settings.waveforms);
  const analysis = usePlayingAnalysis(enabled && analysisOn && needs === "analysis");
  const loaded = deriveNowPlaying(playState, nowPlaying).title != null;
  const raw =
    needs === "any"
      ? loaded
        ? { live: true, idle: null }
        : { live: false, idle: "empty" as const }
      : readLive(playState, nowPlaying, analysis, analysisOn);
  const definite =
    raw.idle === "radio" || raw.idle === "elsewhere" || raw.idle === "off" || raw.idle === "empty";
  // the settled truth: live at once on a record, off at once for a station or another
  // source, off after the grace when a library track's analysis is merely absent
  const [held, setHeld] = useState(raw.live);
  useEffect(() => {
    if (raw.live || definite) {
      setHeld(raw.live);
      return;
    }
    const t = setTimeout(() => setHeld(false), SCENE_ABSENT_MS);
    return () => clearTimeout(t);
  }, [raw.live, definite]);
  if (raw.live) return raw;
  if (definite) return raw;
  return held ? { live: true, idle: null } : raw;
}

/** Whether the playing track can drive the scenes that need an analysis: true while one
 *  is being made, false once it is definite that none will come (a station, another
 *  source, the switch off, a track the app could not read). Shuffle draws from it. */
export function useAnalyzable(enabled: boolean): boolean {
  const { live, idle } = useSceneLive(enabled, "analysis");
  return live || idle === "analyzing";
}

/** The picker's notice, in the row between the Sleeve and Shuffle tiles (a line in the
 *  footer was too easy to miss): what the scenes need, and what is playing instead.
 *  Hi-Fi and Turntable draw for anything, so the notice names them. */
/** The scenes that draw for anything loaded, named in the picker's order ("Gallery, Hi-Fi and
 *  Turntable"): from the registry, so a new one is named without a word changed here. */
const ALWAYS_RENDER = ((names: string[]): string =>
  names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`)(
  SCENES_ORDERED.filter((s) => s.needs === "any").map((s) => s.label),
);

export function sceneIdleNotice(idle: SceneIdle): { head: string; body: string } {
  switch (idle) {
    case "empty":
      return { head: "Nothing is playing.", body: "The scenes draw once something plays." };
    case "analyzing":
      return { head: "Analyzing the track…", body: "The scenes draw once it's done." };
    case "unanalyzed":
      return {
        head: "This track couldn't be analyzed.",
        body: "The scenes need a local library track the app can read.",
      };
    case "off":
      return {
        head: "Audio analysis is off.",
        body: "Turn it on in Settings › Appearance and the scenes will draw.",
      };
    case "radio":
      return {
        head: "Most scenes need a local library track.",
        body: `A station is playing. ${ALWAYS_RENDER} always render.`,
      };
    default:
      return {
        head: "Most scenes need a local library track.",
        body: `This track isn't from your library. ${ALWAYS_RENDER} always render.`,
      };
  }
}

/** The one line that says why a scene is not drawing, in the register: the scene by name,
 *  the reason in plain words — the wall's
 *  caption and the tile chip's tip. */
export function sceneIdleLine(label: string, idle: SceneIdle): string {
  switch (idle) {
    case "analyzing":
      return "Analyzing the track…";
    case "unanalyzed":
      return `${label} couldn't analyze this track.`;
    case "off":
      return "Audio analysis is off (Settings › Appearance).";
    case "empty":
      return "Nothing is playing.";
    default:
      return `${label} needs a local library track.`;
  }
}
