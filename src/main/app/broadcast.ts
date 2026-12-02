import { BrowserWindow } from "electron";
import type { DisplayScreens } from "@shared/displayControl";
import { IPC, type DisplayStatus, type PushMessage } from "@shared/ipc";
import type { AlbumDr, AppSettings } from "@shared/model";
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

/** Settings › Integrations' card shows the display server's address as it changes. */
export function broadcastDisplayStatus(status: DisplayStatus): void {
  for (const w of BrowserWindow.getAllWindows())
    w.webContents.send(IPC.push, { kind: "displayStatus", status });
}

/** The screens that asked to control playback, and the one being asked about: Settings' list and
 *  the window's prompt follow it. */
export function broadcastDisplayScreens(screens: DisplayScreens): void {
  for (const w of BrowserWindow.getAllWindows())
    w.webContents.send(IPC.push, { kind: "displayScreens", screens });
}

/** Every window hears an album DR main recorded from its tracks (a track measured in the mini
 *  player completes the album the main window shows). */
export function broadcastAlbumDrs(found: readonly { key: string; entry: AlbumDr }[]): void {
  if (found.length === 0) return;
  for (const w of BrowserWindow.getAllWindows())
    for (const { key, entry } of found)
      w.webContents.send(IPC.push, { kind: "albumDr", key, entry });
}

/** Every window re-reads the rows' measured facts: the stored analyses' summaries were remade
 *  (refreshAnalysisSummaries, the tempo and key they gained in 0.12.0). */
export function broadcastAnalysisStats(): void {
  for (const w of BrowserWindow.getAllWindows())
    w.webContents.send(IPC.push, { kind: "analysisStats" });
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
  listeningRecord.setEventNotifier((event) => {
    for (const w of BrowserWindow.getAllWindows())
      w.webContents.send(IPC.push, { kind: "playEvent", event });
  });
}

/** Beyond the windows, whatever else hears main's own pushes (Display on other screens' open pages,
 *  app/display, which passes on what a page may hear): wired once, where it is made. */
const pushesHeard: Array<(msg: PushMessage) => void> = [];
export function alsoHearPushes(hear: (msg: PushMessage) => void): void {
  pushesHeard.push(hear);
}

/** An artist's picture changed (chosen, reset, its chosen copy kept): every window and every second
 *  screen asks for it again, so a choice made in one place shows in every other. */
export function broadcastArtistPicture(name: string): void {
  const msg: PushMessage = { kind: "artistPicture", name };
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send(IPC.push, msg);
  for (const hear of pushesHeard) hear(msg);
}
