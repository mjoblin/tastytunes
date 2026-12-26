import { app, Menu, shell, type MenuItemConstructorOptions } from "electron";
import type { MenuCommand, StreamerCommand } from "@shared/ipc";
import { AGENTS_GUIDE_URL, REPO_URL } from "@shared/ipc";

export interface MenuDeps {
  /** Streamer commands go straight to the DeviceManager (safe no-op offline). */
  command(cmd: StreamerCommand): void;
  toggleMini(): void;
  /** The main window larger (1), smaller (-1) or at its own size (0). */
  zoom(by: 1 | -1 | 0): void;
  /** Deliver a MenuCommand to the main window, creating/focusing it first. */
  sendToMain(command: MenuCommand): void;
  /** The renderer's undo-stack top, for the Undo item's label. */
  undoLabel(): string | null;
}

// Item ids exist for the test harness (Menu.getMenuItemById().click()).
// No accelerators on transport/typing-adjacent items: keys like Space, F and
// the arrows belong to the renderer, which can tell inputs from shortcuts —
// a menu accelerator would steal them app-wide. The renderer's shortcut set
// is documented in the shortcuts overlay; the menu is the discoverable mirror.
// every screen, in the nav's order and with the nav's names (Recently Played became History
// in 0.8.0 and Playlists, Favorites and Radio had never been listed; the terminology pass,
// 2026-09-17); the Go menu lists them and tastytunes://screen/<name> goes to them (app/urlActions)
export const MENU_SCREENS: ReadonlyArray<readonly [screen: string, label: string]> = [
  ["now-playing", "Now Playing"],
  ["liner-notes", "Liner Notes"],
  ["queue", "Queue"],
  ["search", "Search"],
  ["library", "Library"],
  ["presets", "Presets"],
  ["playlists", "Playlists"],
  ["favorites", "Favorites"],
  ["radio", "Radio"],
  ["recently-played", "History"],
  ["device", "Device"],
];

const zoomKey = (key: string): { accelerator: string } => ({ accelerator: `CmdOrCtrl+${key}` });

export function installAppMenu(deps: MenuDeps): void {
  const isMac = process.platform === "darwin";

  const settingsItem: MenuItemConstructorOptions = {
    id: "menu-settings",
    label: isMac ? "Settings…" : "Settings",
    accelerator: "CmdOrCtrl+,",
    click: () => deps.sendToMain({ id: "screen", screen: "settings" }),
  };

  // where each platform's people look for it: the app menu on macOS, Help elsewhere; Settings ›
  // Updates opens and asks the feed at once
  const checkUpdatesItem: MenuItemConstructorOptions = {
    id: "menu-check-updates",
    label: "Check for Updates…",
    click: () => deps.sendToMain({ id: "updates", check: true }),
  };

  const appMenu: MenuItemConstructorOptions = {
    label: app.name,
    submenu: [
      {
        id: "menu-about",
        label: "About TastyTunes",
        click: () => deps.sendToMain({ id: "about" }),
      },
      checkUpdatesItem,
      { type: "separator" },
      settingsItem,
      { type: "separator" },
      { role: "services" },
      { type: "separator" },
      { role: "hide" },
      { role: "hideOthers" },
      { role: "unhide" },
      { type: "separator" },
      { role: "quit" },
    ],
  };

  const fileMenu: MenuItemConstructorOptions = {
    label: "File",
    submenu: [settingsItem, { type: "separator" }, { role: "quit" }],
  };

  const editMenu: MenuItemConstructorOptions = {
    label: "Edit",
    submenu: [
      // ONE owner for Cmd-Z (the bare-F lesson, inverted: this key MUST be
      // an accelerator, because a role's native undo would fire before the
      // renderer could see the key). The renderer routes it: text fields
      // get native undo, everything else the app's undo stack. The label
      // names its target — "Undo Move 3 Tracks" — the Music.app pattern;
      // main rebuilds the menu when the top of the stack changes.
      {
        id: "menu-undo",
        label: deps.undoLabel() != null ? `Undo ${deps.undoLabel()}` : "Undo",
        accelerator: "CmdOrCtrl+Z",
        click: () => deps.sendToMain({ id: "undo" }),
      },
      { role: "redo" },
      { type: "separator" },
      { role: "cut" },
      { role: "copy" },
      { role: "paste" },
      { role: "selectAll" },
    ],
  };

  const playbackMenu: MenuItemConstructorOptions = {
    label: "Playback",
    submenu: [
      {
        id: "menu-play-pause",
        label: "Play / Pause",
        click: () => deps.command({ type: "togglePlayback" }),
      },
      { id: "menu-next", label: "Next Track", click: () => deps.command({ type: "nextTrack" }) },
      {
        id: "menu-prev",
        label: "Previous Track",
        click: () => deps.command({ type: "previousTrack" }),
      },
      { type: "separator" },
      {
        id: "menu-vol-up",
        label: "Volume Up",
        click: () => deps.command({ type: "volumeStepChange", delta: 1 }),
      },
      {
        id: "menu-vol-down",
        label: "Volume Down",
        click: () => deps.command({ type: "volumeStepChange", delta: -1 }),
      },
      { type: "separator" },
      {
        id: "menu-power",
        label: "Power On / Standby",
        click: () => deps.command({ type: "power", power: "toggle" }),
      },
    ],
  };

  const viewSubmenu: MenuItemConstructorOptions[] = [
    // Info for what is in front of you, the Mac's Get Info key (0.12.0; the renderer's
    // lib/infoHotkey decides what, and its own ⌘I handler serves keys the menu never sees)
    {
      id: "menu-info",
      label: "Get Info",
      accelerator: "CmdOrCtrl+I",
      click: () => deps.sendToMain({ id: "info" }),
    },
    { type: "separator" },
    {
      id: "menu-mini",
      label: "Mini Player",
      accelerator: "CmdOrCtrl+Shift+M",
      click: () => deps.toggleMini(),
    },
    {
      id: "menu-display",
      // "Full-Screen Now Playing", not the in-app "display mode" name: this
      // sits two rows above the native "Toggle Full Screen" role, and two
      // items that both say full screen/fullscreen-ish need labels that say
      // WHICH full screen. The app keeps calling the
      // feature display mode; menus describe.
      label: "Full-Screen Now Playing",
      // NO ACCELERATOR, ON ANY PLATFORM. The renderer owns F. This item once
      // carried `accelerator: 'F', registerAccelerator: false` on macOS to
      // DISPLAY the key (2026-08-06) — but registerAccelerator is Linux/Windows
      // only (Electron docs; on macOS the Cocoa menu controller sets the key
      // equivalent unconditionally), so a bare F fired this command AND the
      // renderer's handler: display mode toggled on and straight back off,
      // and the window flashed into full screen and out. A menu key
      // equivalent on macOS is always live — there is
      // no display-only mode — so the hint is not shown here.
      click: () => deps.sendToMain({ id: "displayMode" }),
    },
    {
      id: "menu-toggle-nav",
      label: "Toggle Sidebar",
      click: () => deps.sendToMain({ id: "toggleNav" }),
    },
    { type: "separator" },
    // Back / Forward walk the app's ONE navigation history (store: NavEntry).
    // macOS: ⌘[ / ⌘] are LIVE here — the menu owns them and the renderer owns
    // ⌘←/→, two routes that never overlap. Windows/Linux: the native back/
    // forward keys are Alt+←/→, which the renderer already owns, so the items
    // only DISPLAY them — registerAccelerator: false is honoured on those
    // platforms (not on macOS, see the display-mode note above).
    {
      id: "menu-back",
      label: "Back",
      accelerator: isMac ? "Cmd+[" : "Alt+Left",
      ...(isMac ? {} : { registerAccelerator: false }),
      click: () => deps.sendToMain({ id: "navBack" }),
    },
    {
      id: "menu-forward",
      label: "Forward",
      accelerator: isMac ? "Cmd+]" : "Alt+Right",
      ...(isMac ? {} : { registerAccelerator: false }),
      click: () => deps.sendToMain({ id: "navForward" }),
    },
    { type: "separator" },
    // the main window's own (app/windowZoom), not Electron's roles, which zoom every window of
    // the app at once, the mini player's fixed size included
    { id: "menu-zoom-reset", label: "Actual Size", ...zoomKey("0"), click: () => deps.zoom(0) },
    { id: "menu-zoom-in", label: "Zoom In", ...zoomKey("Plus"), click: () => deps.zoom(1) },
    // the same key without Shift, and the number pad's
    { label: "Zoom In", visible: false, ...zoomKey("="), click: () => deps.zoom(1) },
    { label: "Zoom In", visible: false, ...zoomKey("numadd"), click: () => deps.zoom(1) },
    { id: "menu-zoom-out", label: "Zoom Out", ...zoomKey("-"), click: () => deps.zoom(-1) },
    { label: "Zoom Out", visible: false, ...zoomKey("numsub"), click: () => deps.zoom(-1) },
    { type: "separator" },
    { role: "togglefullscreen" },
  ];
  if (!app.isPackaged) {
    viewSubmenu.push(
      { type: "separator" },
      { role: "reload" },
      { role: "forceReload" },
      { role: "toggleDevTools" },
    );
  }
  const viewMenu: MenuItemConstructorOptions = { label: "View", submenu: viewSubmenu };

  const goMenu: MenuItemConstructorOptions = {
    label: "Go",
    submenu: [
      {
        id: "menu-palette",
        label: "Command Palette…",
        accelerator: "CmdOrCtrl+K",
        click: () => deps.sendToMain({ id: "palette" }),
      },
      { type: "separator" },
      ...MENU_SCREENS.map(([screen, label]): MenuItemConstructorOptions => ({
        id: `menu-screen-${screen}`,
        label,
        click: () => deps.sendToMain({ id: "screen", screen }),
      })),
    ],
  };

  const helpMenu: MenuItemConstructorOptions = {
    role: "help",
    submenu: [
      {
        id: "menu-shortcuts",
        label: "Keyboard Shortcuts",
        click: () => deps.sendToMain({ id: "shortcuts" }),
      },
      {
        id: "menu-tips",
        label: "Tips",
        click: () => deps.sendToMain({ id: "tips" }),
      },
      {
        id: "menu-agents-guide",
        label: "AI Agents Setup Guide",
        click: () => void shell.openExternal(AGENTS_GUIDE_URL),
      },
      ...(isMac ? [] : [{ type: "separator" } as MenuItemConstructorOptions, checkUpdatesItem]),
      { type: "separator" },
      {
        id: "menu-github",
        label: "TastyTunes on GitHub",
        click: () => void shell.openExternal(REPO_URL),
      },
    ],
  };

  // macOS's File menu carries Close Window (⌘W), the Mac's own way to close the window in front;
  // the app menu holds settings and quit there, so this File menu holds only that
  const macFileMenu: MenuItemConstructorOptions = { label: "File", submenu: [{ role: "close" }] };

  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [appMenu, macFileMenu] : [fileMenu]),
    editMenu,
    playbackMenu,
    viewMenu,
    goMenu,
    ...(isMac ? [{ role: "windowMenu" } as MenuItemConstructorOptions] : []),
    helpMenu,
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
