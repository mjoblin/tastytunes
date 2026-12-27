import { networkInterfaces } from "node:os";
import { IPC } from "@shared/ipc";
import { BrowserWindow, shell } from "electron";
// as the log file reads it (app/appLog)
import { version as appVersion } from "../../../package.json";
import { hasLocalNetworkPrivacy } from "../app/localNetwork";
import { revealLog } from "../app/appLog";
import { diagnosticsText } from "../app/diagnosticsText";
import { loginItemState, setOpenAtLogin } from "../app/loginItem";
import { openAccessibilitySettings, refreshMediaKeys } from "../app/mediaKeys";
import { displayStatus, newDisplayAddress, screenBook } from "../app/display";
import { chooseExportFolder, exportFolderStatus, revealExportFolder } from "../app/exportsFolder";
import { deviceManager, mcpBridge } from "../app/runtime";
import { getSettings } from "../data/persist";
import { checkUpdatesOnDemand, downloadUpdate, installUpdate } from "../app/updater";
import {
  getMainWindow,
  sendMenuCommand,
  setUndoMenuLabel,
  showMainWindow,
  toggleMiniPlayer,
} from "../app/windows";
import { handle, listen } from "../app/guard";

/** The app itself: links out, updates, the windows, the undo label and the display mode. (Split out of index.ts's registerIpc in the 0.11.0 sweep.) */
export function registerAppIpc(): void {
  handle(IPC.openExternal, (_e, url: string) => {
    if (/^https?:/i.test(url)) return shell.openExternal(url);
    return Promise.resolve();
  });
  // Open at login: the system's login item, read fresh for each showing of the row
  handle(IPC.getLoginItem, () => Promise.resolve(loginItemState()));
  // the media keys: bound again when they can be now, then where they stand (app/mediaKeys)
  handle(IPC.getMediaKeys, () => Promise.resolve(refreshMediaKeys()));
  handle(IPC.openAccessibilitySettings, () => openAccessibilitySettings());
  // Display on other screens: its status and a new address (app/display)
  handle(IPC.getDisplayStatus, () => displayStatus());
  handle(IPC.displayNewAddress, async () => {
    const made = await newDisplayAddress();
    // the agents' token was in the same unreadable file: a running agents' server makes its own now
    if (made.keysSetAside) mcpBridge.keysSetAside();
    return made;
  });
  // the screens that may control playback (app/display's screenBook)
  handle(IPC.getDisplayScreens, () => Promise.resolve(screenBook.list()));
  handle(IPC.displayScreenAllow, (_e, id: unknown, allowed: unknown) => {
    if (typeof id === "string" && typeof allowed === "boolean") screenBook.answer(id, allowed);
    return Promise.resolve(screenBook.list());
  });
  handle(IPC.displayScreenRemove, (_e, id: unknown) => {
    if (typeof id === "string") screenBook.remove(id);
    return Promise.resolve(screenBook.list());
  });
  // where the agent tools' exports go: set only by this dialog (app/exportsFolder)
  handle(IPC.getExportFolder, () => Promise.resolve(exportFolderStatus()));
  handle(IPC.chooseExportFolder, (e) =>
    chooseExportFolder(BrowserWindow.fromWebContents(e.sender)),
  );
  handle(IPC.revealExportFolder, () => revealExportFolder());
  handle(IPC.revealLogFile, () => {
    // a line first, so the file is there to show even before anything else was logged
    deviceManager.log("info", "app", "the log file was shown");
    revealLog();
    return Promise.resolve();
  });
  handle(IPC.diagnosticsText, () =>
    Promise.resolve(
      diagnosticsText({
        app: appVersion,
        system: `${process.platform === "darwin" ? "macOS" : process.platform === "win32" ? "Windows" : "Linux"} ${process.getSystemVersion()} (${process.arch})`,
        at: new Date(),
        interfaces: networkInterfaces(),
        known: getSettings().knownDevices,
        ...deviceManager.diagnostics(),
      }),
    ),
  );
  handle(IPC.setLoginItem, (_e, on: boolean) => Promise.resolve(setOpenAtLogin(on === true)));
  handle(IPC.localNetworkPrivacy, () =>
    Promise.resolve(hasLocalNetworkPrivacy(process.platform, process.getSystemVersion())),
  );
  // a surface that failed to render says so in the diagnostics log (SurfaceBoundary)
  handle(IPC.reportRenderError, (_e, surface: string, message: string) => {
    deviceManager.log(
      "error",
      "renderer",
      `${String(surface).slice(0, 40)} failed to render: ${String(message).slice(0, 300)}`,
    );
    return Promise.resolve();
  });
  handle(IPC.updateDownload, () => downloadUpdate());
  handle(IPC.updateInstall, () => installUpdate());
  handle(IPC.updateCheckNow, () => checkUpdatesOnDemand());
  // the renderer's display mode, for the MCP bridge (2026-09-14)
  listen(IPC.displayModeReport, (_e, on: boolean) => mcpBridge.reportDisplayMode(on === true));
  handle(IPC.toggleMini, () => toggleMiniPlayer());
  // A named screen goes through sendMenuCommand, which already creates the
  // window if it's gone, waits for the load, restores/focuses it and then
  // navigates — the exact sequence the tray menu's own items rely on.
  handle(IPC.showMain, (_e, screen?: string) =>
    screen ? sendMenuCommand({ id: "screen", screen }) : showMainWindow(),
  );
  handle(IPC.showLyrics, () => sendMenuCommand({ id: "lyrics" }));
  // the main window's top entry is the one Cmd+Z runs, so it alone names the Edit menu's Undo
  // (0.16.0: the tray panel's heart renamed it to an entry Cmd+Z then didn't run)
  handle(IPC.undoLabelSet, (e, label: string | null) => {
    if (e.sender === getMainWindow()?.webContents) setUndoMenuLabel(label);
  });
}
