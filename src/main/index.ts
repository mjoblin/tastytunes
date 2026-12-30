// app/boot runs first: the tt-art scheme, the log-pipe guard, the app's name and userData,
// and the navigation guard, before any other module of main is evaluated.
import "./app/boot";
import { app, BrowserWindow, globalShortcut, powerMonitor } from "electron";
import { IPC } from "@shared/ipc";
import { serveArtProtocol } from "./app/artProtocol";
import { denyPermissionsByDefault, dropWebCache, keepNoCookies } from "./app/permissions";
import { lateStep, startupFailed } from "./app/bootFailure";
import { broadcastSettings, wireListeningPushes } from "./app/broadcast";
import { syncMediaKeys, watchMediaKeys } from "./app/mediaKeys";
import {
  nowPlayingAsked,
  nowPlayingPush,
  nowPlayingRecalled,
  nowPlayingSlept,
} from "./app/nowPlaying";
import { displayServer, displayStreamerConnected, syncDisplay } from "./app/display";
import { installAppMenu } from "./app/menu";
import { connectedHost, deviceManager, mcpBridge } from "./app/runtime";
import { catchUpOnResume, noteSuspend, startScheduler } from "./app/scheduler";
import {
  hasTray,
  refreshTrayMenu,
  syncTray,
  trayIconReachable,
  trayWantsRefresh,
} from "./app/tray";
import { startUpdater } from "./app/updater";
import { announceUpdate, shouldAnnounce } from "./app/updateNotice";
import { serveUrlActions } from "./app/urlActions";
import { takeUrlFromArgv } from "./app/urlInbox";
import {
  createWindow,
  focusMain,
  getMainWindow,
  mainWindowInView,
  markQuitting,
  markWindowStep,
  menuDeps,
  quitting,
  sendMenuCommand,
  showMainWindow,
  trayDeps,
} from "./app/windows";
import { saveWaiting } from "./data/jsonStore";
import { getSettings, moveSecrets, updateSettings } from "./data/persist";
import { LOGIN_ARG, openedAtLogin, startsInTray } from "./app/loginItem";
import { listeningRecord } from "./data/listeningRecord";
import { registerIpc } from "./ipc";
import { removeRetiredFiles } from "./lookups/retiredFiles";
import { artistPrefetchAfterIndex, startArtistPrefetch } from "./lookups/artistPrefetch";
import {
  albumMatchPassAfterIndex,
  albumMatchPassResume,
  startAlbumMatchPass,
} from "./lookups/albumMatchPass";
import { sendHeartsWaiting } from "./lookups/lbHearts";
import { scrobbler } from "./lookups/scrobbler";
import { flushArtThumbs } from "./lookups/artThumbs";
import { flushLookupCaches } from "./lookups/diskCache";
import { remoteStreamers } from "./device/remoteStreamer";
import * as mediaIndex from "./media/mediaIndex";
import { initServerListing, listServersAnew } from "./media/serverListing";
import { deviceLaneReset } from "./media/upnpBrowser";
import { demoHost, stopDemoStreamer } from "./servers/demoStreamer";

// The main process's lifecycle: the single-instance lock, startup in whenReady, the device's
// pushes that main itself acts on, sleep and wake, and quitting. The windows live in
// app/windows, the handlers in ipc/, the services in app/runtime (the 0.11.0 sweep split
// this file, 975 lines, by those seams).

wireListeningPushes();

// MCP tools can mutate settings (schedules) — the renderer must hear about it
mcpBridge.onSettingsMutated = (settings) => broadcastSettings(settings);
mcpBridge.sendCommand = (command) => sendMenuCommand(command);
mcpBridge.windowOpen = () => {
  const w = getMainWindow();
  return w != null && !w.isDestroyed();
};

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    // A tastytunes:// URL on Windows and Linux arrives as a second launch: its verb decides
    // whether a window shows (app/urlActions), so a key press does not pull the app forward.
    if (takeUrlFromArgv(argv)) return;
    // the login item launching an app already running asks for nothing to be shown
    if (argv.includes(LOGIN_ARG)) return;
    // A second launch means "show me the app" — recreate the window if the
    // first instance is running window-less (macOS after close), once start-up has made one.
    const mainWindow = getMainWindow();
    if (!mainWindow) return showMainWindow();
    if (mainWindow.isMinimized()) mainWindow.restore();
    focusMain();
  });

  app
    .whenReady()
    .then(async () => {
      // THE UPDATE CHECK FIRST, in its own try (app/bootFailure): a build that fails further on
      // can still be offered the next one
      try {
        startUpdater((state) => {
          getMainWindow()?.webContents.send(IPC.push, { kind: "updateState", state });
          // the menu bar or tray menu offers it too
          if (hasTray()) refreshTrayMenu();
          // and someone running from the menu bar or tray, the window out of view, hears it once
          if (state.version && shouldAnnounce(state, getSettings(), mainWindowInView())) {
            const version = state.version;
            if (announceUpdate(version, () => sendMenuCommand({ id: "updates" }))) {
              updateSettings({ updateNotified: version });
            }
          }
        });
      } catch (e) {
        console.error("the update check couldn't start:", e);
      }
      removeRetiredFiles();
      // the tokens into the secrets store before any window opens, so none ever receives one
      await moveSecrets();
      denyPermissionsByDefault();
      keepNoCookies();
      dropWebCache();
      serveArtProtocol();
      registerIpc();
      installAppMenu(menuDeps);
      // OPEN AT LOGIN (app/loginItem): with the menu bar icon on, a launch at login starts in
      // the tray, no window, as closing the window leaves it; the window opens on demand from the
      // tray or the Dock. An icon that could not appear opens the window after all. From here a Dock
      // click or a second launch opens the window too (app/windows).
      markWindowStep();
      const inTray = startsInTray(openedAtLogin(), getSettings().tray);
      if (!inTray) createWindow();
      syncMediaKeys();
      watchMediaKeys();
      syncTray(getSettings().tray, trayDeps);
      if (inTray && !hasTray()) createWindow();
      // THE HEAL AHEAD (0.10.0): the USB index heals on its own a few seconds after the
      // streamer wakes, or after connecting to one already awake (see
      // mediaIndex.healAhead); a standby or a lost connection cancels what was scheduled.
      // The connection and the first power push arrive in either order, so each checks the other.
      let aheadHost: string | null = null;
      let lastPower: string | null = null;
      // The tray's menu is a native snapshot the OS holds — it can't read state
      // on open the way the renderer does, so device movement has to push it.
      deviceManager.onPush = (msg) => {
        if (msg.kind === "connection") {
          const was = aheadHost;
          aheadHost = msg.state.phase === "connected" ? msg.state.host : null;
          if (!aheadHost) {
            lastPower = null;
            mediaIndex.cancelHealAhead();
          } else if (!was && lastPower === "ON") mediaIndex.scheduleHealAhead(aheadHost);
        }
        if (msg.kind === "systemPower") {
          const was = lastPower;
          lastPower = msg.data.power ?? null;
          if (lastPower !== "ON") mediaIndex.cancelHealAhead();
          else if (was !== "ON" && aheadHost) mediaIndex.scheduleHealAhead(aheadHost);
        }
        if (trayWantsRefresh(msg.kind)) refreshTrayMenu();
        // the Mac's Now Playing follows the streamer (app/nowPlaying)
        nowPlayingPush(msg);
        // and every screen showing Display on other screens (app/display)
        displayServer.push(msg);
        // the agents' address and the second screen's, on the streamer's network once one
        // connects (servers/mcpServer, app/display)
        if (msg.kind === "connection" && msg.state.phase === "connected") {
          mcpBridge.streamerConnected();
          albumMatchPassResume("streamer");
          void displayStreamerConnected();
        }
        // INDEX AT CONNECT: the media indexes used to
        // build only when the Library screen first listed servers, so on a
        // fresh install the Queue's album links and Open in Library could "not
        // find" an album the app had simply never looked for. The same
        // fire-and-forget freshness pass now runs the moment a streamer
        // connects; ensureFresh is idempotent (fresh indexes are skipped, the
        // auto toggle is honoured) and the Library's own listing still re-runs
        // it. Completion off-screen is what the indexing toast reports.
        if (msg.kind === "connection" && msg.state.phase === "connected") {
          const host = msg.state.host;
          // the device announced itself: its media server's cool-off ends and the
          // listing memo drops, so this session's first listing is a fresh one
          deviceLaneReset();
          listServersAnew(host);
        }
      };
      // and every preset recall the app sends, the same preset again included (app/nowPlaying)
      deviceManager.onRecallSent = (_presetId, lit, station) => nowPlayingRecalled(lit, station);
      deviceManager.onMusicAsked = () => nowPlayingAsked();
      // EACH LATE STEP IN ITS OWN TRY (app/bootFailure lateStep): with the window or the menu bar
      // icon up, a step that throws costs itself, never the steps after it
      lateStep("the agents' server", () => mcpBridge.sync(getSettings()));
      lateStep("Second screen", () => void syncDisplay(getSettings()));
      initServerListing({
        host: connectedHost,
        tell: (servers) => deviceManager.setMediaServers(servers),
      });
      lateStep("connecting", () => deviceManager.startup());
      // tastytunes:// URLs, those that arrived before ready first (app/urlInbox)
      lateStep("links", () => serveUrlActions());
      lateStep("schedules", () => startScheduler(deviceManager));
      lateStep("artist pictures", () => startArtistPrefetch());
      // every album matched to its release, quietly; the files' tags read through the connected
      // streamer, never the built-in demo's library
      lateStep("album matches", () =>
        startAlbumMatchPass(
          () => {
            const host = connectedHost();
            return host && host !== demoHost() ? host : null;
          },
          (text) => deviceManager.log("info", "matches", text),
        ),
      );
      lateStep("the library index", () =>
        mediaIndex.init((statuses) => {
          deviceManager.setMediaIndex(statuses);
          artistPrefetchAfterIndex();
          albumMatchPassAfterIndex();
        }),
      );
      // the listens and hearts the last run couldn't tell ListenBrainz of (lookups/lbWaiting), once
      // the start has settled: a heart's recording is read from the library
      lateStep("what waits for ListenBrainz", () => {
        setTimeout(() => {
          scrobbler.sendWaiting();
          sendHeartsWaiting();
        }, 10_000);
      });

      // Node timers stall during system sleep. The sleep timer fires what came
      // due a few minutes ago and drops what is later (device/sleepCountdown);
      // the SCHEDULER offers it instead (an alarm minutes late is a
      // question, not an instruction) — see scheduler.ts for the three rules.
      lateStep("the sleep handlers", () => {
        powerMonitor.on("suspend", () => {
          // a sleep timer asks at the wake how long the sleep was (device/sleepCountdown)
          deviceManager.suspended();
          remoteStreamers.suspended();
          nowPlayingSlept();
          noteSuspend();
          // a station's session waits for the wake to say whether it played through (data/listeningRecord)
          listeningRecord.noteSleep();
        });
        powerMonitor.on("resume", () => {
          deviceManager.healthCheck();
          deviceManager.checkSleepTimer();
          // an agent's connections to other streamers, and their sleep timers, as the window's
          remoteStreamers.resumed();
          catchUpOnResume(deviceManager);
        });
      });
    })
    // a failure anywhere in start-up says so, and points at the latest version; with the window or
    // the tray up, the app stays (app/bootFailure)
    .catch((e: unknown) => startupFailed(e, getMainWindow() != null || hasTray()));

  // Dock-icon click, outside the start-up chain so a failure in it leaves the icon working; before
  // start-up reaches its window step it does nothing (app/windows).
  // Asking for the MAIN window rather than "are there zero windows" matters now that a hidden
  // tray panel can be the only window there is: counting windows would make the dock icon do
  // nothing.
  app.on("activate", () => showMainWindow());

  app.on("before-quit", () => {
    markQuitting();
  });

  app.on("window-all-closed", () => {
    if (quitting()) return;
    // A tray icon is a promise that the app is still reachable, so closing the
    // last window stops being a quit while one exists. Without a tray the old
    // rule stands exactly as it was — an app that can't be quit by closing it
    // and shows nothing anywhere is the thing to never ship. (The notice that
    // goes with this lives on the main window's 'closed'; see the note there.)
    if (hasTray()) {
      // …and on Linux an icon the desktop has no tray to show keeps no promise: the old rule
      // again, unless a window has opened while the desktop was asked
      void trayIconReachable().then((reachable) => {
        if (!reachable && !quitting() && BrowserWindow.getAllWindows().length === 0) app.quit();
      });
      return;
    }
    if (process.platform !== "darwin") app.quit();
  });

  app.on("will-quit", () => {
    globalShortcut.unregisterAll();
    mcpBridge.stop();
    remoteStreamers.shutdown();
    deviceManager.shutdown();
    stopDemoStreamer();
    flushLookupCaches();
    flushArtThumbs();
    // Quitting mid-track: the open play's accumulated time reaches the
    // record (synchronous append; see listeningRecord).
    listeningRecord.flush({ quitting: true });
    saveWaiting();
  });
  // A TERMINATION SIGNAL IS A QUIT (2026-09-15): a dev restart or a kill ends the process
  // without will-quit, and whatever the caches had not yet written was lost — an AirPlay
  // cover captured seconds before the restart among it. Turn the signal into the ordinary
  // quit so the same flushes run; a second signal while quitting is left to the OS.
  for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const) {
    process.on(signal, () => {
      if (quitting()) return;
      app.quit();
    });
  }
}
