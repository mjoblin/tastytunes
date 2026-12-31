import { holdName, sameHold } from "@/lib/linerHold";
import { SCREENS } from "@/lib/screens";
import type { LinerHold, LinerTab, NavEntry } from "@/store";

/** Liner Notes' tabs, by name. */
export const TAB_NAMES: Record<LinerTab, string> = {
  track: "Track",
  album: "Album",
  artist: "Artist",
  gallery: "Gallery",
};

/**
 * WHERE A STEP BACK GOES, NAMED (0.18.0 on a second screen; the window's 0.20.0): another screen by
 * its name, the album, the artist or the track Liner Notes held before by theirs, and a tab of the
 * same one by the tab's.
 */
export function stepName(
  back: NavEntry,
  here: { screen: string; linerHold: LinerHold | null },
): string {
  if (back.screen !== here.screen || back.screen !== "liner-notes" || !back.liner)
    return SCREENS.find((s) => s.id === back.screen)?.label ?? "Back";
  const was = back.liner.hold;
  if (!sameHold(was, here.linerHold)) return was == null ? "Now playing" : holdName(was);
  return TAB_NAMES[back.liner.tab];
}
