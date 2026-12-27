import { reopenHint } from "@shared/linerHints";
import { IPC } from "@shared/ipc";
import type { AppSettings } from "@shared/model";
import { broadcastSettings } from "../app/broadcast";
import { syncMediaKeys } from "../app/mediaKeys";
import { nowPlayingAsked, nowPlayingRefresh } from "../app/nowPlaying";
import { syncDisplay } from "../app/display";
import { deviceManager, mcpBridge } from "../app/runtime";
import { syncTray } from "../app/tray";
import { checkUpdatesNow } from "../app/updater";
import { fitMiniPlayer, trayDeps } from "../app/windows";
import { getSettings, updateSettings } from "../data/persist";
import { albumMatchPassResume } from "../lookups/albumMatchPass";
import { artistPrefetchResume } from "../lookups/artistPrefetch";
import { handle } from "../app/guard";

/**
 * WHAT A CHANGE TO THE SETTINGS SETS MOVING, whatever made it (a window's patch, a backup
 * restored): `was` before it, `next` after, `patch` the settings it changed.
 */
export function settingsChanged(
  patch: Partial<AppSettings>,
  was: AppSettings,
  next: AppSettings,
): void {
  broadcastSettings(next);
  // the quiet passes that stopped while the lookups were off
  if (patch.artistInfo === true && !was.artistInfo) {
    artistPrefetchResume();
    albumMatchPassResume("lookups");
  }
  // OS-global shortcut churn only when the toggle itself changed — every
  // settings write used to unregister/re-register all four media keys.
  if ("mediaKeys" in patch) syncMediaKeys();
  // which plays the Mac's Now Playing claims (app/nowPlaying), at once
  if ("mediaKeysExternal" in patch) nowPlayingRefresh();
  // the keys turned on by hand are wanted now, not at the next play
  if (patch.mediaKeys || patch.mediaKeysExternal) nowPlayingAsked();
  // the mini player's lyric line keeps its room, so the open mini grows or shrinks with it
  if ("lyricsLineMini" in patch || "lyrics" in patch) fitMiniPlayer();
  // The tray comes and goes live — toggling it is not a restart.
  if ("tray" in patch) syncTray(next.tray, trayDeps);
  mcpBridge.sync(next);
  // Display on other screens follows its switch and port (app/display)
  if ("displayServer" in patch) void syncDisplay(next);
  // Only when the limit itself changed — a volume set above the limit from
  // outside the app (device knob) mustn't be ambushed by unrelated saves.
  if ("volumeLimitPercent" in patch) deviceManager.enforceVolumeLimit();
  // Turning the update check on shouldn't wait up to 4 hours to matter.
  if (patch.updateCheck === true) checkUpdatesNow();
}

/** Settings: the one write path, and what a write sets moving. (Split out of index.ts's registerIpc in the 0.11.0 sweep.) */
export function registerSettingsIpc(): void {
  handle(IPC.getSettings, () => getSettings());
  handle(IPC.setSettings, (_e, sent: Partial<AppSettings>) => {
    // the export folder is set by its dialog alone (app/exportsFolder), never by a window's patch
    const patch = Object.fromEntries(
      Object.entries(sent ?? {}).filter(([k]) => k !== "agentExportFolder"),
    ) as Partial<AppSettings>;
    // Liner notes switched off again brings back its hint, if it was put away (shared/linerHints)
    if (patch.artistInfo === false && getSettings().artistInfo)
      patch.linerHintsHidden = reopenHint(getSettings().linerHintsHidden, "notes-off");
    const was = getSettings();
    const next = updateSettings(patch);
    settingsChanged(patch, was, next);
    return next;
  });
}
