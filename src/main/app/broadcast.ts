import { BrowserWindow } from "electron";
import type { DisplayScreens } from "@shared/displayControl";
import { IPC, type DisplayStatus, type PushMessage } from "@shared/ipc";
import type { AlbumDr, AppSettings, PlayStats } from "@shared/model";
import { listeningRecord } from "../data/listeningRecord";

// Pushes every window hears (split out of index.ts in the 0.11.0 sweep). The device's own
// pushes fan out from DeviceManager; these are main's.

/**
 * Every window hears a settings write — the mini player tracks the main window
 * live (display font, theme, ambient art), and an MCP-driven change (schedules)
 * reaches both. The sender re-applies the same object idempotently; the store's
 * 'settings' push just sets state.
 */
export function broadcastSettings(settings: AppSettings): void {
  for (const w of BrowserWindow.getAllWindows()) {
    w.webContents.send(IPC.push, { kind: "settings", settings });
  }
  for (const hear of settingsHeard) hear(settings);
}

/** Beyond the windows, whatever else draws from the settings (Display on other screens' open
 *  pages, app/display): wired once, where it is made, so every write reaches it. */
const settingsHeard: Array<(settings: AppSettings) => void> = [];
export function alsoHearSettings(hear: (settings: AppSettings) => void): void {
  settingsHeard.push(hear);
}

/** Settings › Second screen shows the display server's address as it changes. */
export function broadcastDisplayStatus(status: DisplayStatus): void {
  for (const w of BrowserWindow.getAllWindows())
    w.webContents.send(IPC.push, { kind: "displayStatus", status });
}

/** Settings › Connections says why nothing is being logged at ListenBrainz (lookups/scrobbler). */
export function broadcastLbEmailNeeded(needed: boolean): void {
  for (const w of BrowserWindow.getAllWindows())
    w.webContents.send(IPC.push, { kind: "lbEmailNeeded", needed });
}

/** The screens that asked to control playback, and the one being asked about: Settings' list and
 *  the window's prompt follow it. */
export function broadcastDisplayScreens(screens: DisplayScreens): void {
  for (const w of BrowserWindow.getAllWindows())
    w.webContents.send(IPC.push, { kind: "displayScreens", screens });
}

/** Every window and every second screen hears an album DR main recorded from its tracks (a track
 *  measured in the mini player completes the album the main window shows; the screens' Liner Notes
 *  had the push mapped and never heard it). */
export function broadcastAlbumDrs(found: readonly { key: string; entry: AlbumDr }[]): void {
  if (found.length === 0) return;
  for (const { key, entry } of found) tellAll({ kind: "albumDr", key, entry });
}

/** Every window and every second screen re-reads the rows' measured facts: the stored analyses'
 *  summaries were remade (refreshAnalysisSummaries, the tempo and key they gained in 0.12.0). */
export function broadcastAnalysisStats(): void {
  tellAll({ kind: "analysisStats" });
}

/** How often at most the second screens hear that a track's analysis was stored. */
const SCREENS_MEASURED_MS = 1_500;
let screensMeasured: ReturnType<typeof setTimeout> | null = null;

/** A TRACK MEASURED, TOLD TO THE SECOND SCREENS (0.18.0): each re-reads its rows' measured facts
 *  (a track's DR, its loudness line), as the window that measured it does for itself, so an album
 *  played for the first time fills in on a screen's Liner Notes as it plays, not on the next
 *  visit; at most once every SCREENS_MEASURED_MS, a sweep's tracks coming quick. */
export function tellScreensMeasured(): void {
  if (screensMeasured) return;
  screensMeasured = setTimeout(() => {
    screensMeasured = null;
    for (const hear of pushesHeard) hear({ kind: "analysisStats" });
  }, SCREENS_MEASURED_MS);
}

// The History tab's truth row stays live: every append (or failed append)
// re-reads the stats and pushes them — the recents pattern, at track-boundary
// frequency.
export function broadcastListening(): void {
  void listeningRecord.stats().then((data) => {
    for (const w of BrowserWindow.getAllWindows()) {
      w.webContents.send(IPC.push, { kind: "listening", data });
    }
  });
}

/** Wires the listening record's notifiers to the pushes; once, at startup. */
export function wireListeningPushes(): void {
  listeningRecord.setNotifier(broadcastListening);
  // Each appended line reaches the renderer's play stats as ONE event (the fold
  // is shared with main's builder), so counts and last-played stay live at
  // track boundaries without re-reading the files.
  listeningRecord.setEventNotifier((event) => tellAll({ kind: "playEvent", event }));
}

/** The play stats read afresh, after the record is cleared: every window's counts, and every second
 *  screen's that may have the record (the display server's own check, listeningFor). */
export function broadcastPlayStats(data: PlayStats): void {
  tellAll({ kind: "playStats", data });
}

/** Beyond the windows, whatever else hears main's own pushes (Display on other screens' open pages,
 *  app/display, which passes on what a page may hear): wired once, where it is made. */
const pushesHeard: Array<(msg: PushMessage) => void> = [];
export function alsoHearPushes(hear: (msg: PushMessage) => void): void {
  pushesHeard.push(hear);
}

/** A push every window and every second screen hears. */
function tellAll(msg: PushMessage): void {
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send(IPC.push, msg);
  for (const hear of pushesHeard) hear(msg);
}

/** An artist's picture changed (chosen, reset, its chosen copy kept): every window and every second
 *  screen asks for it again, so a choice made in one place shows in every other. */
export function broadcastArtistPicture(name: string): void {
  tellAll({ kind: "artistPicture", name });
}
