import "@fontsource-variable/instrument-sans";
import "@fontsource/spline-sans-mono/400.css";
import "@fontsource/spline-sans-mono/500.css";
import "@fontsource-variable/fraunces";
import "@fontsource-variable/unbounded";
import "@fontsource-variable/newsreader";
import "@fontsource-variable/hanken-grotesk";
import "@fontsource/instrument-serif/400.css";
import "@fontsource-variable/schibsted-grotesk";
import "../styles.css";

import { Component, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { AppSettings, DisplayScene } from "@shared/model";
import ReactDOM from "react-dom/client";
import { tt } from "@/api";
import { useStore } from "@/store";
import { useTheme } from "@/hooks/useTheme";
import { useDisplayFont } from "@/hooks/useDisplayFont";
import { useMotionPreference } from "@/hooks/useMotionPreference";
import { useAccentChoice } from "@/hooks/useAccentChoice";
import { useArtAccent } from "@/hooks/useArtAccent";
import { deriveNowPlaying } from "@/lib/format";
import { DisplayMode } from "@/components/playback/DisplayMode";
import { holdStages } from "@/components/display/SceneCanvas";
import { askAgainForStored, storedNow } from "@/components/media/waveformAnalysis";
import { hearControl, playAlbum, seekTo, steer, useControl } from "./control";
import { offerAlbumPlay } from "@/lib/pageAlbumPlay";
import { offerSeek } from "@/lib/pageSeek";
import { offerQueueJump, queueRowFor } from "@/lib/queueJump";
import { followApp } from "./live";
import {
  drawsScenes,
  forgetOwn,
  forThisPage,
  keepOwn,
  listeningAllowedHere,
  ownSettings,
  type OwnKey,
} from "./pageSettings";
import {
  ControlsSetting,
  PageTransport,
  SleepControls,
  useLocked,
  useRemoteLayout,
} from "./PageTransport";
import { ScenePanel } from "./ScenePanel";
import { PageLiner, PageLinerButtons } from "./PageLiner";
import { reloadSoon } from "./reload";
import { musicGoing, REST_FADE_MS, REST_OPACITY, useRest } from "./rest";
import { useTouchShown } from "./touch";
import { LeavingCard } from "./leaving";
import { browserBack, type BrowserBack } from "./browserBack";
import { overPage, stepsWithin, swipeStep } from "./sheetSwipe";
import { sheetFailedLine } from "./sheetClose";

/**
 * DISPLAY ON OTHER SCREENS, THE PAGE (0.17.0): the app's own Display mode, full screen, always on,
 * for a tablet or another computer. It follows the streamer through the display server's live
 * channel (display/live), which opens with what is playing now and opens again by itself after a
 * restart or a wake. The window's corner controls are hidden; at a touch the page shows its own
 * (display/ScenePanel: a scene, settings, full screen), which change this screen alone. With the
 * app's Playback controls on, the same touch shows previous, play or pause and next
 * (display/PageTransport), which steer the streamer once the app has allowed this screen. While
 * the streamer sleeps, or the app hasn't been heard for a few seconds, the page goes dark, and a
 * touch says why (display/dark). A touch wakes a resting page, so a screen can be set up in
 * silence. A render error reloads the page after a wait (display/reload), since a screen left on
 * has nobody to press reload.
 *
 * A SCREEN LEFT ON: with the music stopped for a while, the page dims and drifts, a light page
 * turning dark once dimmed (display/rest).
 *
 * SCENES WHERE THEY CAN RUN (stage 2): the owner's scene is drawn where the browser has WebGL2
 * on its GPU, the Sleeve's face everywhere else (asked once, by the browser itself, never by a
 * GPU's name).
 * A scene draws from the playing track's stored analysis, which the page is handed and never
 * measures, and takes its colors from the cover, as in the window (display/webBridge's fetchArt).
 * The owner's accent is worn here too. A screen may show a scene of its own, chosen on it
 * (display/ScenePanel) with the scenes' display-wide settings, all kept in its browser
 * (display/pageSettings).
 */

/** Whether this browser can draw the scenes: a WebGL2 context it will hand out, and not one it
 *  would draw in software (the browser itself refuses that, asked so; no GPU is named), where a
 *  scene would crawl. */
function canDrawScenes(): boolean {
  try {
    const gl = document
      .createElement("canvas")
      .getContext("webgl2", { failIfMajorPerformanceCaveat: true });
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return gl != null;
  } catch {
    return false;
  }
}

const SCENES_HERE = canDrawScenes();
drawsScenes(SCENES_HERE);

/** A track's first play: the window measures it as it plays, and the app says when it has stored
 *  it (display/live's measured); besides, a page that found nothing stored asks again at these
 *  times from its first none, for a word missed while its line was down
 *  (components/media/waveformAnalysis). */
const ASK_AGAIN_MS = [20_000, 60_000, 180_000] as const;
askAgainForStored(ASK_AGAIN_MS);

/** The app's settings as last heard, for the scene it shows (this screen may show another). */
let appSettings: AppSettings | null = null;
const appHeard = new Set<() => void>();
const hearApp = (s: AppSettings): void => {
  appSettings = s;
  for (const l of appHeard) l();
};
const useAppScene = (): DisplayScene =>
  useSyncExternalStore(
    (l) => {
      appHeard.add(l);
      return () => appHeard.delete(l);
    },
    () => appSettings?.displayScene ?? "sleeve",
  );

function Page(): React.JSX.Element {
  const [heard, setHeard] = useState(false);
  useEffect(
    () =>
      followApp({
        snapshot: (snap) => {
          hearApp(snap.settings);
          useStore.getState().init({ ...snap, settings: forThisPage(snap.settings) });
        },
        reachable: setHeard,
        control: hearControl,
        measured: storedNow,
      }),
    [],
  );
  const settings = useStore((s) => s.settings);
  const powered = useStore((s) => s.systemPower?.power === "ON");
  const connected = useStore((s) => s.connection.phase === "connected");
  const awake = heard && connected && powered;
  const going = useStore((s) => musicGoing(s.playState?.state));
  // the page's own buttons, at a touch (display/touch), held while the panel is open
  const [panelOpen, setPanelOpen] = useState(false);
  // the queue view and the sleep timer's sheet (display/PageTransport), held open like the panel;
  // one of the three at a time, opening one closing the others
  const [opened, setOpened] = useState<"list" | "sleep" | "volume" | null>(null);
  const queueOpen = opened === "list";
  const sleepOpen = opened === "sleep";
  const volumeOpen = opened === "volume";
  const setQueueOpen = useCallback(
    (open: boolean): void => setOpened((was) => (open ? "list" : was === "list" ? null : was)),
    [],
  );
  const setSleepOpen = useCallback(
    (open: boolean): void => setOpened((was) => (open ? "sleep" : was === "sleep" ? null : was)),
    [],
  );
  const setVolumeOpen = useCallback(
    (open: boolean): void => setOpened((was) => (open ? "volume" : was === "volume" ? null : was)),
    [],
  );
  const closeBoth = useCallback((): void => {
    setPanelOpen(false);
    setOpened(null);
  }, []);
  // a minute with nobody at the screen closes them (display/touch), the buttons going as after
  // any touch
  // THE LINER NOTES SCREEN over the page (display/PageLiner), open until closed: someone reading it
  // is at the screen, and the page's own buttons under it can't be seen, so no tap there is
  // swallowed (display/touch, covered); its booklet opens from the Album tab's cover
  // (and THE LIBRARY, display/PageLibrary, on the same history: the page's store shows one of
  // them while it is open, the screen held this screen's alone)
  const sheet = useStore((s) =>
    s.screen === "liner-notes" || s.screen === "library" || s.screen === "radio" ? s.screen : null,
  );
  const linerOpen = sheet != null;
  // and so does the screen going dark: the sleeping screen has no panel to close, and a list
  // carried into it would hold the buttons up all night. A SHORT LOSS OF THE APP CLOSES NOTHING (a
  // phone unlocked, its timers frozen while it slept; the Wi-Fi blinking): what was open is open
  // again when the app answers. The streamer going to sleep closes at once, a loss that lasts too
  const lostLong = useLasting(!heard, LOSS_CLOSES_MS);
  const goneDark = !awake && (heard || lostLong);
  useEffect(() => {
    if (goneDark) closeBoth();
  }, [goneDark, closeBoth]);
  const openPanel = (open: boolean): void => {
    setPanelOpen(open);
    if (open) setOpened(null);
  };
  const openSheet = (screen: "liner-notes" | "library" | "radio"): void => {
    useStore.getState().setScreen(screen);
    closeBoth();
  };
  const closeLiner = (): void => {
    useStore.getState().setScreen("now-playing");
  };
  // A SCREEN OVER THE PAGE THAT FAILED closes, and the page says so for a moment (its boundary,
  // PageLiner): the window's toast isn't drawn on a page, and the screen had simply vanished
  const [failedLine, setFailedLine] = useState<string | null>(null);
  useEffect(() => {
    if (!failedLine) return;
    const t = setTimeout(() => setFailedLine(null), SHEET_FAILED_MS);
    return () => clearTimeout(t);
  }, [failedLine]);
  useEffect(() => {
    if (!goneDark) return;
    if (useStore.getState().screen !== "now-playing") useStore.getState().setScreen("now-playing");
  }, [goneDark]);
  // THE BROWSER'S BACK (display/browserBack): what is open over the page holds an entry of the
  // browser's history for each step, so Back steps back within the screens over the page as a
  // swipe does (display/sheetSwipe), or closes what is open, and never leaves the page. The steps:
  // a layer is one; a screen over the page one, and one more for each step forward within the
  // screens over it (the steps a swipe back walks before it closes them)
  const sheetSteps = useStore((s) =>
    overPage({ screen: s.screen }) ? 1 + stepsWithin(s.navBackStack) : 0,
  );
  const steps = sheetSteps || (panelOpen || opened != null ? 1 : 0);
  const back = useRef<BrowserBack | null>(null);
  useEffect(() => {
    const b = browserBack(window, () => {
      const s = useStore.getState();
      if (!overPage({ screen: s.screen })) closeBoth();
      else if (swipeStep(1, s.navBackStack.at(-1), undefined) === "back") s.goBack();
      else s.setScreen("now-playing");
    });
    back.current = b;
    return () => {
      b.stop();
      back.current = null;
    };
  }, [closeBoth]);
  useEffect(() => back.current?.update(steps), [steps]);
  // the playback buttons, where this screen may have them (display/PageTransport)
  const control = useControl();
  const [locked] = useLocked();
  // the listening record only where the app allowed this screen (pageSettings): its surfaces drawn
  // again as that changes, absent until the line says so
  const listening = control.state === "allowed";
  useEffect(() => {
    listeningAllowedHere(listening);
    if (appSettings)
      useStore.getState().applyPush({ kind: "settings", settings: forThisPage(appSettings) });
  }, [listening]);
  // an album played from the Liner Notes Album tab, where the app lets this screen start music
  // (lib/pageAlbumPlay: the screen's components read the offer, never the page's control)
  useEffect(() => {
    offerAlbumPlay(
      control.albums && !locked
        ? (album, from) =>
            album.serverUdn
              ? playAlbum({
                  server: album.serverUdn,
                  id: album.id,
                  ...(from != null ? { from } : {}),
                }).then((a) => (a == null ? "unheard" : "done" in a ? "done" : "refused"))
              : Promise.resolve("refused")
        : null,
    );
    return () => offerAlbumPlay(null);
  }, [control.albums, locked]);
  // a track of the playing album moves to its row in the queue, where the app lets this screen
  // steer (the Queue tab's own verb; lib/queueJump): Liner Notes' track rows
  useEffect(() => {
    const rows = control.queue;
    const playing = rows?.find((r) => r.playing)?.id ?? null;
    offerQueueJump(
      control.state === "allowed" && !locked && rows
        ? (track) => {
            const id = queueRowFor(rows, playing, track);
            return id == null ? null : () => void steer("playQueue", id);
          }
        : null,
    );
    return () => offerQueueJump(null);
  }, [control.state, control.queue, locked]);
  // a lyric line touched goes to where it is sung, where the app lets this screen steer (the seek
  // bar's own verb; lib/pageSeek)
  useEffect(() => {
    offerSeek(control.state === "allowed" && !locked ? (secs) => void seekTo(secs) : null);
    return () => offerSeek(null);
  }, [control.state, locked]);
  // Radio is there only while this screen may play a station: it closes when that ends (the switch
  // off, the app's directory off, the screen locked)
  const radioHere = control.radio === true && !locked;
  useEffect(() => {
    if (!radioHere && useStore.getState().screen === "radio")
      useStore.getState().setScreen("now-playing");
  }, [radioHere]);
  const transport =
    !locked &&
    (control.state === "ask" || control.state === "asking" || control.state === "allowed");
  // THE PHONE REMOTE (0.18.0): upright, an allowed screen with the remote layout on keeps its buttons
  // up, the tiles over them (display/PageTransport), the cover smaller to make room (styles.css)
  const [remoteOn] = useRemoteLayout();
  const upright = useUpright();
  const remote = remoteOn && upright && control.state === "allowed" && !locked;
  // the page's own buttons at a touch (display/touch): standing in the remote layout, a first tap
  // on one is meant, not swallowed
  const shown = useTouchShown(panelOpen || opened != null, closeBoth, linerOpen, remote);
  const transportShown = transport && (shown || remote) && !panelOpen;
  // the list closes when there is nothing to show (another source with no presets, the controls
  // off or locked)
  const listHere =
    transport &&
    (control.queue != null ||
      control.presets != null ||
      control.playlists != null ||
      control.favorites != null);
  useEffect(() => {
    if (!listHere) setQueueOpen(false);
  }, [listHere, setQueueOpen]);
  // and the sleep timer's sheet when the timer isn't offered (the streamer not on, the switch off)
  const sleepHere = transport && control.sleep != null;
  useEffect(() => {
    if (!sleepHere) setSleepOpen(false);
  }, [sleepHere, setSleepOpen]);
  // and the volume ring when the volume isn't offered (its switch off, no level to change)
  const volumeHere = transport && control.volume != null;
  useEffect(() => {
    if (!volumeHere) setVolumeOpen(false);
  }, [volumeHere, setVolumeOpen]);
  // the panel in use (a touch in the last few seconds, or open) keeps the page awake, so a
  // resting screen can be set up; so does a touch or an open list on the sleeping screen, where
  // the panel isn't drawn
  const [panelInUse, setPanelInUse] = useState(false);
  const inUse = panelInUse || shown || opened != null || linerOpen;
  // a screen left on: dimmed and drifting while the music is stopped and nobody is at it
  // (display/rest)
  const { resting, offset, dark, still } = useRest(going || inUse);
  // and its scene holds its last picture rather than drawing every frame behind the dimming, once
  // a light page's turn to dark has been drawn (a held scene keeps the picture it last drew)
  // and while Liner Notes or the Library covers it, so a tablet draws one picture at a time
  const covered = linerOpen;
  useEffect(() => holdStages(still || covered), [still, covered]);
  // a light page turns dark once its dimming is done (display/rest), and the black screen is dark
  // too, so its mark and its line read on black
  const theme = useTheme(dark || !awake ? "dark" : settings.theme);
  useDisplayFont(settings.displayFont);
  const reduced = useMotionPreference(settings.motion);
  // the owner's accent, From album art included, as the window wears it (its progress line)
  const artUrl = useStore((s) => deriveNowPlaying(s.playState, s.nowPlaying).artUrl);
  useAccentChoice(settings.accent);
  useArtAccent(settings.accent === "art" && heard ? (artUrl ?? null) : null, theme);
  // a scene for this screen, and its own scene settings: kept in this browser, the app never told
  const appScene = useAppScene();
  const [own, setOwn] = useState<DisplayScene | null>(() => ownSettings().displayScene ?? null);
  const redraw = (): void => {
    if (appSettings)
      useStore.getState().applyPush({ kind: "settings", settings: forThisPage(appSettings) });
  };
  const pickScene = (id: DisplayScene | null): void => {
    if (id == null) forgetOwn(["displayScene"]);
    else keepOwn({ displayScene: id });
    setOwn(id);
    redraw();
  };
  const backToApp = (keys: readonly OwnKey[]): void => {
    forgetOwn(keys);
    redraw();
  };
  return (
    <div
      data-display-scenes={SCENES_HERE ? "on" : "off"}
      data-display-resting={resting || undefined}
      data-controls-shown={transportShown || undefined}
      data-page-remote={remote || undefined}
      className="h-dvh w-screen overflow-hidden"
      style={{
        opacity: resting ? REST_OPACITY : 1,
        transform: `translate(${offset[0]}px, ${offset[1]}px)`,
        // the drift glides while resting (stepping under reduced motion); woken, the picture is
        // back in its place at once while the dimming lifts
        transition:
          resting && !reduced
            ? `opacity ${REST_FADE_MS}ms ease, transform 40s linear`
            : `opacity ${REST_FADE_MS}ms ease`,
      }}
    >
      {awake ? (
        <>
          <DisplayMode />
          <PageTransport
            shown={transportShown}
            queueOpen={queueOpen}
            onQueue={setQueueOpen}
            sleepOpen={sleepOpen}
            onSleep={setSleepOpen}
            remote={remote}
            onSheet={openSheet}
            volumeOpen={volumeOpen}
            onVolume={setVolumeOpen}
          />
          <ScenePanel
            own={own}
            appScene={appScene}
            onPick={pickScene}
            onAppSettings={backToApp}
            scenes={SCENES_HERE}
            shown={shown}
            open={panelOpen}
            onOpen={openPanel}
            onAwake={setPanelInUse}
            extra={<ControlsSetting />}
          />
          <PageLinerButtons
            shown={shown && !panelOpen}
            onLiner={() => openSheet("liner-notes")}
            onLibrary={() => openSheet("library")}
            radio={radioHere}
            onRadio={() => openSheet("radio")}
          />
          {linerOpen && (
            <PageLiner
              onClose={closeLiner}
              onFail={(failed) => {
                closeLiner();
                setFailedLine(sheetFailedLine(failed));
              }}
            />
          )}
          {failedLine && (
            <div
              role="status"
              data-page-sheet-failed
              className="pointer-events-none absolute left-1/2 top-[calc(env(safe-area-inset-top,0px)+1.5rem)] z-[61] -translate-x-1/2 whitespace-nowrap rounded-full bg-panel/75 px-3 py-0.5 text-[13px] text-dim ring-1 ring-edge backdrop-blur"
            >
              {failedLine}
            </div>
          )}
          <LeavingCard />
        </>
      ) : (
        <div data-display-asleep className="relative h-full w-full bg-black">
          <SleepControls heard={heard} shown={shown} listOpen={queueOpen} onList={setQueueOpen} />
        </div>
      )}
    </div>
  );
}

/** How long the app may go unheard before what was open closes (a phone's unlock, a blink of the
 *  network, is seconds; an app quit or a laptop asleep, longer). */
const LOSS_CLOSES_MS = 60_000;

/** How long the page says a screen over it failed. */
const SHEET_FAILED_MS = 4_000;

/** Whether `on` has held for `ms` (false again the moment it doesn't). */
function useLasting(on: boolean, ms: number): boolean {
  const [lasted, setLasted] = useState(false);
  useEffect(() => {
    if (!on) {
      setLasted(false);
      return;
    }
    const t = setTimeout(() => setLasted(true), ms);
    return () => clearTimeout(t);
  }, [on, ms]);
  return lasted;
}

/** An upright phone, the remote layout's place (styles.css's upright phone, the same query). */
const UPRIGHT = "(max-width: 520px) and (orientation: portrait)";
function useUpright(): boolean {
  return useSyncExternalStore(
    (l) => {
      const q = window.matchMedia(UPRIGHT);
      q.addEventListener("change", l);
      return () => q.removeEventListener("change", l);
    },
    () => window.matchMedia(UPRIGHT).matches,
  );
}

// before the first render: Display mode reads it as it mounts (it asks for full screen only in
// the app's window)
document.documentElement.classList.add("display-page");
tt.onPush((msg) => {
  if (msg.kind === "settings") hearApp(msg.settings);
  useStore
    .getState()
    .applyPush(msg.kind === "settings" ? { ...msg, settings: forThisPage(msg.settings) } : msg);
});
/** The page's last resort: a render error leaves the screen black for a few seconds and reloads it
 *  once the app answers, saying it can't reach the app while it doesn't (display/reload), where
 *  the window's surfaces each say so with Try again and Reload. */
class ReloadBoundary extends Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: Error): void {
    reloadSoon(error);
  }

  render(): React.ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <ReloadBoundary>
    <Page />
  </ReloadBoundary>,
);
