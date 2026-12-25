import { app, globalShortcut, shell, systemPreferences } from "electron";
import type { MediaKeysState, StreamerCommand } from "@shared/ipc";
import { getSettings } from "../data/persist";
import { deviceManager } from "./runtime";
import { nowPlayingRunning, syncNowPlaying } from "./nowPlaying";

/**
 * The OS media keys, bound while the setting is on (split out of index.ts in the 0.11.0 sweep).
 * Called at startup and when the setting itself changes.
 *
 * ON macOS THE KEYS NEED ACCESSIBILITY PERMISSION: without it, registering them fails and the keys
 * do nothing, while the setting reads on. The register result is kept, so Settings can say why and
 * open the right pane. macOS says nothing when the permission is granted, so the keys are bound
 * again when the window comes back to the front or the row is shown. The check never asks: the
 * prompting form shows a system dialog, which a test run must never raise.
 *
 * WITH THE SYSTEM'S NOW PLAYING (app/nowPlaying) the helper carries the keys from its hello on; the
 * shortcuts hold them until then, while it is down between restarts, and once it is given up on,
 * so a helper slow to start or failing never leaves the keys dead. The helper says each change
 * (its hello before it claims anything), the shortcuts are let go at the hello and bound again
 * when it goes down, and ones already bound are kept: a key is never bound twice, and a press
 * never reaches both.
 *
 * NOT SO ON macOS, WHERE A KEY ONCE BOUND IS NEVER GIVEN BACK (Electron 45): with the Accessibility
 * permission granted, the first media key registered starts a system-wide listener that
 * unregisterAll and unregister both leave running, and until the app quits it swallows every press
 * of the keys it was given, for the helper and for every other app. So on a Mac nothing is bound
 * while the helper may still come: the shortcuts are for when it is given up on, or isn't there.
 *
 * NOR ON LINUX UNDER X11, WHERE BOTH STAND: a desktop that sends the media keys to the player it
 * shows (GNOME, KDE) holds the keys itself, so the shortcuts don't bind there; a window manager
 * that does nothing with them leaves them to the shortcuts, which would be the only way left for
 * them to arrive. X11 gives a key to one holder, so a press never reaches both. Under Wayland,
 * where nothing says who has a key, the shortcuts are let go as everywhere else.
 */

const KEYS: Array<[string, StreamerCommand]> = [
  ["MediaPlayPause", { type: "togglePlayback" }],
  ["MediaNextTrack", { type: "nextTrack" }],
  ["MediaPreviousTrack", { type: "previousTrack" }],
  ["MediaStop", { type: "stop" }],
];

/** Whether any shortcut is bound. */
let bound = false;
/** Whether the system's own Now Playing is the keys' route (a helper here, not given up on): it
 *  carries them while it is up, the shortcuts otherwise. */
let system = false;

/** Whether the shortcuts stay bound beside the system's Now Playing (above). */
const besideTheSystem = (): boolean =>
  process.platform === "linux" && process.env["XDG_SESSION_TYPE"] === "x11";

/** macOS without the Accessibility permission the keys need (never asks: no dialog). */
function lacksPermission(): boolean {
  return process.platform === "darwin" && !systemPreferences.isTrustedAccessibilityClient(false);
}

export function syncMediaKeys(): void {
  const on = getSettings().mediaKeys;
  // the system's Now Playing through the helper carries the keys while it is up; it says when it
  // comes up, goes down or is given up on (it couldn't run here), and this runs again then
  system = syncNowPlaying(on, () => syncMediaKeys());
  if (!on || (system && nowPlayingRunning() && !besideTheSystem())) {
    globalShortcut.unregisterAll();
    bound = false;
    return;
  }
  // already bound: kept, never bound twice
  if (bound) return;
  // on a Mac the keys could not be given to the helper afterwards (above)
  if (system && process.platform === "darwin") return;
  for (const [accelerator, cmd] of KEYS) {
    try {
      if (globalShortcut.register(accelerator, () => deviceManager.fire(cmd))) bound = true;
    } catch {
      // Media keys can be unavailable on some platforms; not fatal.
    }
  }
}

/** The setting, whether the keys are bound (the helper up, or the shortcuts), and why not. */
export function mediaKeysState(): MediaKeysState {
  const on = getSettings().mediaKeys;
  const keys = on && (bound || (system && nowPlayingRunning()));
  const needsPermission = on && !system && !keys && lacksPermission();
  return { on, bound: keys, needsPermission, system };
}

/** Binds the keys again when they are on, unbound, and could now be bound (the permission granted
 *  since); then says where they stand. */
export function refreshMediaKeys(): MediaKeysState {
  if (!system && getSettings().mediaKeys && !bound && !lacksPermission()) syncMediaKeys();
  return mediaKeysState();
}

/** System Settings' Accessibility pane, where the keys' permission is given. */
export function openAccessibilitySettings(): Promise<void> {
  if (process.platform !== "darwin") return Promise.resolve();
  return shell.openExternal(
    "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
  );
}

/** The window coming back to the front is when a permission granted meanwhile is picked up. */
export function watchMediaKeys(): void {
  app.on("browser-window-focus", () => void refreshMediaKeys());
}
