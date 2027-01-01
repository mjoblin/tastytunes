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
import type { AppSettings, DisplayScene, MediaNode } from "@shared/model";
import type { DisplayControlAnswer, DisplayLibraryAsk } from "@shared/displayControl";
import ReactDOM from "react-dom/client";
import { tt } from "@/api";
import { useStore } from "@/store";
import { useTheme } from "@/hooks/useTheme";
import { useBackSignals } from "@/hooks/useBackSignals";
import { useDisplayFont } from "@/hooks/useDisplayFont";
import { useMotionPreference } from "@/hooks/useMotionPreference";
import { useAccentChoice } from "@/hooks/useAccentChoice";
import { useArtAccent } from "@/hooks/useArtAccent";
import { DEFAULT_SETTINGS } from "@shared/model";
import { deriveNowPlaying } from "@/lib/format";
import { DisplayMode } from "@/components/playback/DisplayMode";
import { trackInputModality } from "@/lib/inputModality";
import { holdStages } from "@/components/display/SceneCanvas";
import { askAgainForStored, storedNow } from "@/components/media/waveformAnalysis";
import {
  hearControl,
  hearHearts,
  hearVolume,
  joined,
  playAlbum,
  playTrack,
  pressed,
  queueAlbum,
  queueHeld,
  queueTrack,
  seekTo,
  setHeart,
  steer,
  touchScreen,
  useControl,
  useLibraryHearts,
  useVolumeHere,
  wasDone,
} from "./control";
import { offerAdd, offerPlay, playWhy, type PlayHeard } from "@/lib/pagePlay";
import { offerHearts } from "@/lib/pageHeart";
import { offerSeek } from "@/lib/pageSeek";
import { offerQueueJump, queueRowFor } from "@/lib/queueJump";
import { followApp } from "./live";
import { useUpright } from "./upright";
import {
  drawsScenes,
  forgetOwn,
  forThisPage,
  keepOwn,
  listeningAllowedHere,
  ownSettings,
  type OwnKey,
} from "./pageSettings";
import { PageTransport, SleepControls } from "./PageTransport";
import { useCornerList } from "./PageCornerList";
import { useSheetQueue } from "./PageSheetQueue";
import { ControlsSetting } from "./ControlsSetting";
import { useKeepAwakeSetting, useLocked, useRemoteLayout } from "./controlSettings";
import { ScenePanel } from "./ScenePanel";
import { PageLiner, PageLinerButtons } from "./PageLiner";
import { useBarPlace } from "./sheetBar";
import { saidPress, sayLine } from "./pagePress";
import { reloadSoon } from "./reload";
import { musicGoing, REST_FADE_MS, REST_OPACITY, useRest } from "./rest";
import { installFastTap } from "./fastTap";
import { installLongPress } from "./longPress";
import { installTapTip } from "./tapTip";
import { useSheetInUse } from "./sheetUse";
import { staysOpen } from "./layers";
import { useTouchShown, useWakingTouch } from "./touch";
import { cueShows, holdsAwake } from "./awake";
import { darkCloses } from "./dark";
import { useKeepAwake } from "./useKeepAwake";
import { AwakeCue, AwakeSetting } from "./PageAwake";
import { HomeScreenHint } from "./HomeScreenHint";
import { LeavingCard } from "./leaving";
import { browserBack, type BrowserBack } from "./browserBack";
import { overPage, stepsWithin, swipeStep } from "./sheetSwipe";
import { usePageLayers } from "./usePageLayers";
import { closableModals, closeTopModal, onHoldersChange } from "@/lib/keyboardOwner";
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

/** An album or a track of the library asked of the app, and what came of it as Liner Notes says it. */
const askedOf = (
  { serverUdn, id }: MediaNode,
  ask: (of: DisplayLibraryAsk) => Promise<DisplayControlAnswer | null>,
): Promise<PlayHeard> =>
  serverUdn
    ? pressed(() => ask({ server: serverUdn, id })).then((a) =>
        a == null
          ? "unheard"
          : "done" in a
            ? "done"
            : a.refused === "away"
              ? { away: a.library }
              : "refused",
      )
    : Promise.resolve("refused");

/** What an album that didn't join the queue says. */
const ALBUM_NOT_ADDED = {
  refused: "TastyTunes couldn't add this album.",
  late: "The album wasn't added.",
};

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
    () => appSettings?.displayScene ?? DEFAULT_SETTINGS.displayScene,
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
        volume: hearVolume,
        hearts: hearHearts,
        measured: storedNow,
      }),
    [],
  );
  const settings = useStore((s) => s.settings);
  const powered = useStore((s) => s.systemPower?.power === "ON");
  const connected = useStore((s) => s.connection.phase === "connected");
  const awake = heard && connected && powered;
  // what waited for the app, or went unanswered, is asked for again as it is heard (lib/backAgain)
  useBackSignals(heard);
  const going = useStore((s) => musicGoing(s.playState?.state));
  // WHAT IS OPEN OVER THE PAGE, one home (display/layers): the page's own layers (the scene panel,
  // the list, the sleep timer's sheet, the volume ring), one at a time, held open; and the screens
  // over it (Liner Notes, the Library, Radio, on the window's one history: the page's store shows
  // one of them while it is open). Liner Notes is open until closed: someone reading it is at the
  // screen, and the page's own buttons under it can't be seen, so no tap there is swallowed
  // (display/touch, covered); its booklet opens from the Album tab's cover. So is the list. A minute
  // with nobody at the screen closes the other layers (display/touch), the buttons going as after any
  // touch
  const layers = usePageLayers();
  const { layer, sheet, setLayer, closeLayers, closeAll, closeSheet } = layers;
  const panelOpen = layer === "panel";
  const queueOpen = layer === "list";
  const setQueueOpen = useCallback((open: boolean) => setLayer("list", open), [setLayer]);
  const linerOpen = sheet != null;
  // and so does the screen going dark: the sleeping screen has no panel to close, and a list
  // carried into it would hold the buttons up all night. A SHORT LOSS CLOSES NOTHING, of the app (a
  // phone unlocked, its timers frozen while it slept; the Wi-Fi blinking) or of the streamer by the
  // app: what was open is open again when it answers. The streamer going to sleep closes at once, a
  // loss that lasts too (display/dark darkCloses)
  const lostLong = useLasting(!(heard && connected), LOSS_CLOSES_MS);
  const goneDark = darkCloses({ heard, connected, powered, lost: lostLong });
  useEffect(() => {
    if (goneDark) closeAll();
  }, [goneDark, closeAll]);
  // A SCREEN OVER THE PAGE THAT FAILED closes, and the page says so for a moment (its boundary,
  // PageLiner): the window's toast isn't drawn on a page, and the screen had simply vanished
  const [failedLine, setFailedLine] = useState<string | null>(null);
  useEffect(() => {
    if (!failedLine) return;
    const t = setTimeout(() => setFailedLine(null), SHEET_FAILED_MS);
    return () => clearTimeout(t);
  }, [failedLine]);
  // THE BROWSER'S BACK (display/browserBack): what is open over the page holds an entry of the
  // browser's history for each step, so Back steps back within the screens over the page as a
  // swipe does (display/sheetSwipe), or closes what is open, and never leaves the page. The steps:
  // a layer is one, the queue over a screen too; a screen over the page one, and one more for each step forward within the
  // screens over it (the steps a swipe back walks before it closes them); and one for each modal
  // open over them (the booklet, the card before a link leaves: lib/keyboardOwner), which Back
  // closes first, the newest first
  const sheetSteps = useStore((s) =>
    overPage({ screen: s.screen }) ? 1 + stepsWithin(s.navBackStack) : 0,
  );
  const modals = useSyncExternalStore(onHoldersChange, closableModals);
  const steps = sheetSteps + (layer != null ? 1 : 0) + modals;
  const back = useRef<BrowserBack | null>(null);
  // the page's buttons put away (display/touch, below): a layer closed by Back comes back to the
  // plain display, as its X and a tap beside it do
  const putAwayRef = useRef<(() => void) | null>(null);
  const layerRef = useRef(layer);
  layerRef.current = layer;
  useEffect(() => {
    const b = browserBack(window, () => {
      if (closeTopModal()) return;
      const s = useStore.getState();
      const over = overPage({ screen: s.screen });
      if (!over || layerRef.current != null) {
        // closed now, so a second Back before the page is drawn again steps from there
        layerRef.current = null;
        closeLayers();
        if (!over) putAwayRef.current?.();
      } else if (swipeStep(1, s.navBackStack.at(-1), undefined) === "back") s.goBack();
      else {
        s.setScreen("now-playing");
        putAwayRef.current?.();
      }
    });
    back.current = b;
    return () => {
      b.stop();
      back.current = null;
    };
  }, [closeLayers]);
  useEffect(() => back.current?.update(steps), [steps]);
  // the playback buttons, where this screen may have them (display/PageTransport)
  const control = useControl();
  // whether there is a volume here, never its level: the root isn't drawn again at a step
  const hasVolume = useVolumeHere();
  const [locked] = useLocked();
  // the listening record only where the app allowed this screen (pageSettings): its surfaces drawn
  // again as that changes, absent until the line says so
  const listening = control.state === "allowed";
  useEffect(() => {
    listeningAllowedHere(listening);
    if (appSettings)
      useStore.getState().applyPush({ kind: "settings", settings: forThisPage(appSettings) });
  }, [listening]);
  // an album or a track played from Liner Notes, where the app lets this screen start music
  // (lib/pagePlay: the screen's components read the offer, never the page's control)
  useEffect(() => {
    const may = control.albums && !locked;
    offerPlay(may ? (of) => askedOf(of, of.isContainer ? playAlbum : playTrack) : null);
    offerAdd(
      may
        ? async (of) => {
            const had = queueHeld();
            const heard = await askedOf(of, of.isContainer ? queueAlbum : queueTrack);
            const came = heard !== "done" || (await joined(of, had)) ? heard : "late";
            if (of.isContainer) sayLine(playWhy(came, ALBUM_NOT_ADDED) ?? "Added to queue");
            return came;
          }
        : null,
    );
    return () => {
      offerPlay(null);
      offerAdd(null);
    };
  }, [control.albums, locked]);
  // what plays, and the album or track Liner Notes shows, made favorites or taken off them, where
  // the app lets this screen control (lib/pageHeart: the controls' heart and Liner Notes' read it)
  const libraryHearts = useLibraryHearts();
  const heartKey = control.heart?.key ?? null;
  const heartOn = control.heart?.on === true;
  const heartAlbum = control.heart?.album ?? null;
  useEffect(() => {
    offerHearts(
      control.state === "allowed" && !locked
        ? {
            playing: heartKey == null ? null : { key: heartKey, on: heartOn, album: heartAlbum },
            library: libraryHearts,
            give: (on, ask) => saidPress(() => setHeart(on, ask)).then(wasDone),
          }
        : null,
    );
  }, [control.state, heartKey, heartOn, heartAlbum, libraryHearts, locked]);
  useEffect(() => () => offerHearts(null), []);
  // a track of the playing album moves to its row in the queue, where the app lets this screen
  // steer (the Queue tab's own verb; lib/queueJump): Liner Notes' track rows
  useEffect(() => {
    const rows = control.queue;
    const playing = rows?.find((r) => r.playing)?.id ?? null;
    offerQueueJump(
      control.state === "allowed" && !locked && rows
        ? (track) => {
            const id = queueRowFor(rows, playing, track);
            return id == null ? null : () => void saidPress(() => steer("playQueue", id));
          }
        : null,
    );
    return () => offerQueueJump(null);
  }, [control.state, control.queue, locked]);
  // a lyric line touched goes to where it is sung, where the app lets this screen steer (the seek
  // bar's own verb; lib/pageSeek)
  useEffect(() => {
    offerSeek(
      control.state === "allowed" && !locked ? (secs) => void saidPress(() => seekTo(secs)) : null,
    );
    return () => offerSeek(null);
  }, [control.state, locked]);
  // What is open closes as this screen is no longer offered it (below), but not for a break between
  // the app and the streamer: the control line offers next to nothing while it lasts, and comes back
  // a moment after the streamer does
  const offering = useLasting(connected, OFFERS_BACK_MS) && connected;
  // Radio is there only while this screen may play a station: it closes when that ends (the switch
  // off, the app's directory off, the screen locked)
  const radioHere = control.radio === true && !locked;
  useEffect(() => {
    if (offering && !radioHere && useStore.getState().screen === "radio") closeSheet();
  }, [offering, radioHere, closeSheet]);
  const transport =
    !locked &&
    (control.state === "ask" || control.state === "asking" || control.state === "allowed");
  // THE PHONE REMOTE (0.18.0): upright, an allowed screen with the remote layout on keeps its buttons
  // up, the tiles over them (display/PageTransport), the cover smaller to make room (styles.css)
  const [remoteOn] = useRemoteLayout();
  const upright = useUpright();
  const remote = remoteOn && upright && control.state === "allowed" && !locked;
  // the list's button in the corner beside Liner Notes, on every screen but the phone remote
  const cornerList = useCornerList(layers, remote);
  // THE LIST AS A SCREEN LIKE THE OTHERS (display/PageListScreen), where their bar has its place; a
  // phone has it as a panel over the buttons (display/PageTransport)
  const barPlace = useBarPlace();
  const listScreen = queueOpen && barPlace;
  const closeList = (): void => {
    setQueueOpen(false);
    if (!linerOpen) putAwayRef.current?.();
  };
  // and the queue's button over the screens on the page, the phone remote's too
  const sheetQueue = useSheetQueue(layers, closeList);
  // the list stays open with nobody there, as the screens over the page do (display/layers); not over
  // the sleeping screen's black, which it would light all night
  const listStays = awake && staysOpen(layer);
  // the page's own buttons at a touch (display/touch): standing in the remote layout, a first tap
  // on one is meant, not swallowed
  const { shown, putAway } = useTouchShown(
    layer != null,
    () => {
      if (!listStays) closeLayers();
    },
    linerOpen || listScreen,
    remote,
  );
  putAwayRef.current = putAway;
  const transportShown = transport && (shown || remote) && !panelOpen && !listScreen;
  // the list closes when there is nothing to show (another source with no presets, the controls
  // off or locked)
  const listHere =
    transport &&
    (control.queue != null ||
      control.presets != null ||
      control.playlists != null ||
      control.favorites != null);
  useEffect(() => {
    if (offering && !listHere) setQueueOpen(false);
  }, [offering, listHere, setQueueOpen]);
  // and the sleep timer's sheet when the timer isn't offered (the streamer not on, the switch off)
  const sleepHere = transport && control.sleep != null;
  useEffect(() => {
    if (offering && !sleepHere) setLayer("sleep", false);
  }, [offering, sleepHere, setLayer]);
  // and the volume ring when the volume isn't offered (its switch off, no level to change)
  const volumeHere = transport && hasVolume;
  useEffect(() => {
    if (offering && !volumeHere) setLayer("volume", false);
  }, [offering, volumeHere, setLayer]);
  // IN USE, which keeps the page awake, so a resting screen can be set up: a touch in the last few
  // seconds, or a small layer open, which closes itself after a minute with nobody at the screen
  // (display/touch). A screen open over the page and the list stay open, a phone's buttons up with the
  // list, so they count only for a while after the last touch (display/sheetUse)
  const sheetInUse = useSheetInUse(linerOpen || listStays);
  const inUse = sheetInUse || (!listStays && (shown || layer != null));
  // a screen left on: dimmed and drifting while the music is stopped and nobody is at it
  // (display/rest)
  const { resting, offset, dark, still } = useRest(going || inUse);
  useWakingTouch(resting, linerOpen || listStays);
  // the screen held on while the music plays and the page hasn't rested, unless this screen's
  // switch is off (display/awake; a tablet otherwise dims and locks in the middle of an album)
  const [awakeOn] = useKeepAwakeSetting();
  const awakeHow = useKeepAwake(holdsAwake({ on: awakeOn, resting, dark: goneDark }));
  // and its scene holds its last picture rather than drawing every frame behind the dimming, once
  // a light page's turn to dark has been drawn (a held scene keeps the picture it last drew)
  // and while Liner Notes or the Library covers it, so a tablet draws one picture at a time
  const covered = linerOpen || listScreen;
  useEffect(() => holdStages(still || covered), [still, covered]);
  // a light page turns dark once its dimming is done (display/rest), and the black screen is dark
  // too, so its mark and its line read on black
  const theme = useTheme(dark || !awake ? "dark" : settings.theme);
  useDisplayFont(settings.displayFont);
  const reduced = useMotionPreference(settings.motion);
  // the owner's accent, From album art included, as the window wears it (its progress line)
  const artUrl = useStore((s) => deriveNowPlaying(s.playState, s.nowPlaying).artUrl);
  useAccentChoice(settings.accent);
  useArtAccent(settings.accent === "art" && heard, artUrl ?? null, theme);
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
      data-page-awake={awakeHow ?? undefined}
      data-controls-shown={transportShown || undefined}
      data-page-remote={remote || undefined}
      // the corner buttons up (a touch): the phone remote's head fades under them (styles.css)
      data-page-corners={shown || undefined}
      // the screen's own edges, never a height: an iPad turned upright lays the page out at its new
      // height before the view showing it has grown, and a page taller than its view for that
      // moment was scrolled and pulled back, a shudder as it turned (a fit to what a browser
      // shows, as the visible height was, since the edges are what shows)
      className="fixed inset-0 overflow-hidden"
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
          {/* the phone remote over the cover's wash alone, whatever the scene (DisplayMode
              faceOnly); turned on its side, or the layout off, the scene comes back */}
          <DisplayMode faceOnly={remote} />
          {/* the hold waiting for a tap while the music plays: said on a touch screen till the
              first (display/awake cueShows) */}
          {cueShows(awakeHow, going, touchScreen()) && <AwakeCue />}
          <PageTransport
            shown={transportShown}
            layers={layers}
            listScreen={listScreen}
            remote={remote}
            putAway={putAway}
          />
          <ScenePanel
            own={own}
            appScene={appScene}
            onPick={pickScene}
            onAppSettings={backToApp}
            scenes={SCENES_HERE}
            remote={remote}
            shown={shown}
            open={panelOpen}
            // closed (its X, or a tap beside it), back to the plain display, the buttons put away
            onOpen={(open) => {
              setLayer("panel", open);
              if (!open) putAway();
            }}
            extra={
              <>
                <ControlsSetting />
                <AwakeSetting how={awakeHow} />
              </>
            }
          />
          {/* the phone remote's tiles open all of these, so its corner has none of them */}
          {!remote && (
            <PageLinerButtons
              shown={shown && !panelOpen && !listScreen}
              onLiner={() => layers.openSheet("liner-notes")}
              onLibrary={() => layers.openSheet("library")}
              radio={radioHere}
              onRadio={() => layers.openSheet("radio")}
              onSearch={() => layers.openSheet("search")}
              list={cornerList}
            />
          )}
          {/* with the buttons, while nothing is open over the page; in the phone remote, whose
              buttons fill the page, it stands among them (display/PageTransport) */}
          {!remote && (
            <HomeScreenHint
              place={transport ? "corners" : "low"}
              shown={shown && layer == null && !linerOpen}
            />
          )}
          {(linerOpen || listScreen) && (
            <PageLiner
              list={listScreen ? closeList : null}
              queue={sheetQueue}
              // CLOSED, BACK TO THE DISPLAY AT REST (0.18.0): its X, a swipe or Back closing Liner
              // Notes, the Library or Radio comes back to the display playing, not to the buttons
              // the touch that opened it brought up
              onClose={() => {
                layers.closeSheet();
                putAway();
              }}
              onFail={(failed) => {
                if (failed === "list") closeLayers();
                else layers.closeSheet();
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
          <SleepControls
            heard={heard}
            shown={shown}
            listOpen={queueOpen}
            onList={setQueueOpen}
            putAway={putAway}
          />
        </div>
      )}
    </div>
  );
}

/** How long the app may go unheard, or the streamer unheard by it, before what was open closes (a
 *  phone's unlock, a blink of the network, is seconds; an app quit or a laptop asleep, longer). */
const LOSS_CLOSES_MS = 60_000;

/** How long after the app has the streamer again its control line is taken to say what it offers. */
const OFFERS_BACK_MS = 1_000;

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

// before the first render: Display mode reads it as it mounts (it asks for full screen only in
// the app's window)
document.documentElement.classList.add("display-page");
// a finger's tap pressed by the page itself, never held back for a second (display/fastTap), and
// a tap on a tipped thing with no action of its own shows its tip (display/tapTip)
installFastTap(document, installTapTip().tapped);
// and a finger left resting brings up no browser menu over the page (display/longPress)
installLongPress();
// Tab marks the page as the window marks itself, so its rows of covers and lists take the arrows
// and a focused thing shows its ring (a laptop, a tablet with a keyboard)
trackInputModality();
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
