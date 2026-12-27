import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Hand, Moon, Pause, Play, Power, SkipBack, SkipForward, Square } from "lucide-react";
import { transportAbilities, type TransportAbilities } from "@shared/transport";
import { cx } from "@/lib/format";
import { useFadePresence } from "@/hooks/useFadePresence";
import { onScreenKey, spacePresses } from "@/lib/keyboardOwner";
import { FACT_SEP } from "@/lib/mediaFacts";
import { useStore } from "@/store";
import { TtMark } from "@/components/chrome/TtMark";
import { PageSeekBar } from "@/components/media/Waveform";
import { seekTo, steer, useControl, useVolume, wasDone, type ButtonVerb } from "./control";
import { HomeScreenHint } from "./HomeScreenHint";
import type { PageLayers } from "./layers";
import { whyDark } from "./dark";
import { musicGoing } from "./rest";
import { VolumeRing } from "./VolumeRing";
import { onControl } from "./touch";
import { useLocked, useVolumeSide } from "./controlSettings";
import {
  Disc,
  HoldHint,
  MuteDisc,
  PASSING_LINE_MS,
  saidPress,
  useLine,
  usePressLine,
  useVerbPress,
  type DiscSize,
} from "./pagePress";
import { VolumeCapsule, VolumeRow } from "./PageVolume";
import { useUpright } from "./upright";
import { HeartBeside, useHeartPlace } from "./PageHeartDisc";
import { PageModeDisc } from "./PageModeDisc";
import { PowerDisc } from "./PagePower";
import { SleepBadge, SleepSheet, useSheetOverSide, useSheetPlace } from "./PageSleep";
import { ListPanel, askListTab, listTabs, PresetsIcon } from "./PageList";
import { RemoteControls, RemoteDial, RemoteHead, RemoteTiles } from "./PageRemote";
import { useFaderScreen, useSideVolume, VolumeFader } from "./VolumeFader";
import { PowerCorner } from "./PowerCorner";

/**
 * CONTROLS ON THE OTHER SCREENS, THE PAGE'S HALF (0.17.0): previous, play or pause, and next, low
 * in the centre, shown at the same touch and for the same four seconds as the corner buttons
 * (display/touch: the first touch only shows them). They sit over the picture and never move it:
 * the picture dims a little while they show, a little more under them, so the discs read on any
 * scene and the screen says it is listening; the Sleeve's lyric line and its details (the title,
 * the artist and album, the chips) step back until they go, the cover staying (styles.css,
 * .display-page[data-controls-shown]).
 *
 * - A screen draws only what it may do: nothing while the app's switch is off or this screen was
 *   turned down, and only the buttons the source offers (shared/transport, the window's own
 *   rule); Stop in pause's place where a source can stop and not pause. A screen not yet allowed
 *   draws them, and its first tap asks in the app; while asked, it says it is waiting.
 * - The volume, with its own switch in the app: minus and plus, one step for one tap, sent on
 *   release and never repeated on a timer; drawn only where the streamer has a volume to change.
 * - Keys act with the buttons hidden: Space plays or pauses, Left and Right (and a presentation
 *   clicker's Page Up and Page Down) go back and on. A TV remote's play and pause keys too, where
 *   its browser passes them on. No single-letter keys, no volume keys, a held key never repeats.
 * - Locked (this screen's Settings), a touch shows only the corner buttons, and keys do nothing.
 * - THE QUEUE VIEW (step two, view and select): while the queue is what plays, a list button in the
 *   corner beside Liner Notes (PageCornerList), and the next track's line, open the queue around the playing track (the
 *   display server sends allowed screens a window of it); a tap on a row plays that track. Nothing
 *   here adds, removes, reorders or clears. It opens only from its button, never from a swipe (a
 *   tap on a row jumps the music), and holds the buttons up while it is open.
 * - PRESETS AND WAKE (step three, with their own switch in the app): the presets beside the queue,
 *   as tabs in the one list (Presets alone where there is no queue, a station playing or the
 *   streamer asleep); a tap plays that preset, shows it tuning, and the row says so when the
 *   recall came to nothing. While the streamer sleeps the page is black, and a touch brings up,
 *   low where the buttons always are, a line saying why, Wake, the presets, and "Pick up where
 *   you left off" when there is something to return to, with the TastyTunes mark faint in the
 *   middle (SleepControls). Wake only where a wake can work; in Eco standby the line says so.
 * - SEEK (step four), on an allowed screen where the source can seek: above the buttons, Display's
 *   strip raised from the bottom edge to a finger's height (components/media/Waveform's
 *   PageSeekBar), one seek for each lift of a finger; at rest it is a picture.
 * - STANDBY AND THE SLEEP TIMER (with Presets, playlists and power, while the streamer is on): a
 *   moon and a power disc at the end of the row, as in the window's playback bar. Power puts the
 *   streamer in standby only for a press held STANDBY_HOLD_MS (display/hold), a ring filling round
 *   it over the hold, and sent as the finger lifts; a shorter press says how, in a line above the
 *   buttons, and a press that ends any other way sends nothing. No key does it. The
 *   moon opens a sheet above it to set the app's own sleep timer (display/sleepTimer); armed, the
 *   moon is lit with the minutes left over it. The sheet and the list are never open together.
 *
 * This file is the strip, its keys and the sleeping screen's controls; its pieces have files of
 * their own along their seams: the discs and a press's word (display/pagePress), the power disc
 * (PagePower), the sleep timer (PageSleep), the phone remote's tiles (PageRemote), the list and its
 * rows (PageList), and this screen's control settings as hooks (controlSettings).
 */

/** The dim's fade down as the buttons show, and back up as they go (the comment where it is drawn). */
export const DIM_IN = "opacity 600ms cubic-bezier(0.4, 0, 0.2, 1)";
export const DIM_OUT = "opacity 800ms cubic-bezier(0.65, 0, 0.35, 1)";

/** A TV remote's media keys, by the codes their browsers send. */
const TOGGLE_CODES = new Set([179, 10252]);
const PLAY_CODES = new Set([415]);
const PAUSE_CODES = new Set([19]);

function keyVerb(e: KeyboardEvent): ButtonVerb | null {
  if (e.metaKey || e.ctrlKey || e.altKey) return null;
  // a key a control has used (an arrow on the volume steps it, and skipped the track as well), or
  // is about to (Space on a focused button), is the control's
  if (e.defaultPrevented || spacePresses(e)) return null;
  // a key typed into a field is the field's (a space in the Library's search, an arrow moving the
  // caret), never the transport's
  const t = e.target instanceof Element ? e.target : null;
  if (t?.closest("input, textarea, select, [contenteditable='true']")) return null;
  if (e.key === " " || e.key === "MediaPlayPause" || TOGGLE_CODES.has(e.keyCode)) return "toggle";
  if (e.key === "MediaPlay" || PLAY_CODES.has(e.keyCode)) return "play";
  if (e.key === "MediaPause" || PAUSE_CODES.has(e.keyCode)) return "pause";
  if (e.key === "ArrowLeft" || e.key === "PageUp") return "previous";
  if (e.key === "ArrowRight" || e.key === "PageDown") return "next";
  return null;
}

/** THE ROW KEPT TO THE BOTTOM on a screen the fader can stand on (Volume side: Bottom): the list's
 *  button is in the corner (useCornerList) and power and the sleep timer in the bottom-right corner
 *  (PowerCorner), so the volume and mute stand at the left edge, mute under Liner Notes, and play
 *  in the middle under the seek bar, in two columns of one width either side of the transport. The
 *  volume is 232 (mute 56, a gap of 8, the capsule 168), the transport 200: two columns of 232, the
 *  transport and two gaps of 24 are 712, with the strip's 16 either side 744, an iPad mini held
 *  upright; from 776 the row's usual gap of 40. The row spans the strip, or its columns shrink to
 *  their contents and the volume stands beside the transport. Narrower than 744 (a small tablet
 *  upright), the transport on its own line and the volume under it. */
const BOTTOM_ROW =
  "flex flex-wrap items-center justify-center gap-x-6 gap-y-2 min-[744px]:grid min-[744px]:w-full min-[744px]:grid-cols-[1fr_auto_1fr] min-[776px]:gap-x-10";

/** How long a button the source stops offering stays drawn: a skip passes through the streamer's
 *  buffering for 300 to 600 ms with pause and seek dropped from its controls (docs/streamer.md),
 *  and the page drew the play button and the seek bar out and back in for it. */
const ABILITY_SETTLE_MS = 1_200;
const ABILITIES = [
  "canToggle",
  "canPrev",
  "canNext",
  "canSeek",
  "canShuffle",
  "canRepeat",
  "canStop",
] as const satisfies readonly (keyof TransportAbilities)[];

/** What the buttons are for this source, from its controls list, steady through a change: a button
 *  the source starts offering shows at once, one it stops offering goes only once that has lasted
 *  ABILITY_SETTLE_MS from the last track to come, so several quick skips are one change (a lost one
 *  past it is gone; main refuses a verb the source can't do). */
export function useAbilities(): TransportAbilities {
  const controls = useStore((s) => s.nowPlaying?.controls);
  const duration = useStore((s) => s.playState?.metadata?.duration ?? null);
  const track = useStore((s) => `${s.playState?.queue_index}|${s.playState?.metadata?.title}`);
  const now = transportAbilities(controls, duration);
  const nowKey = ABILITIES.map((k) => (now[k] ? "1" : "0")).join("");
  const [heldKey, setHeldKey] = useState(nowKey);
  useEffect(() => {
    // gains at once, losses later
    setHeldKey((h) => [...nowKey].map((c, i) => (c === "1" || h[i] === "1" ? "1" : "0")).join(""));
    const t = setTimeout(() => setHeldKey(nowKey), ABILITY_SETTLE_MS);
    return () => clearTimeout(t);
  }, [nowKey, track]);
  return Object.fromEntries(
    ABILITIES.map((k, i) => [k, heldKey[i] === "1"]),
  ) as unknown as TransportAbilities;
}

export function PageTransport({
  shown,
  layers,
  remote = false,
  putAway,
}: {
  /** The page's buttons show (display/touch). */
  shown: boolean;
  /** What is open over the page (display/layers): the list, the sleep timer's sheet and the volume
   *  ring are three of its layers, one at a time; a tile's Library or Radio opens over the page. */
  layers: PageLayers;
  /** The phone remote layout (display/page): the tiles over the buttons, which stay up. */
  remote?: boolean;
  /** Put the page's buttons away at once (display/touch): the list closed by its X, or a tap
   *  beside it, comes back to the plain display, as the Settings panel does. */
  putAway?: () => void;
}): React.JSX.Element | null {
  const queueOpen = layers.layer === "list";
  const sleepOpen = layers.layer === "sleep";
  const volumeOpen = layers.layer === "volume";
  const { setLayer } = layers;
  const onQueue = useCallback((open: boolean) => setLayer("list", open), [setLayer]);
  const onSleep = useCallback((open: boolean) => setLayer("sleep", open), [setLayer]);
  const onVolume = useCallback((open: boolean) => setLayer("volume", open), [setLayer]);
  // a phone held upright: the volume, sleep timer and power in one row of the controls bar's size
  const phone = useUpright();
  const onSheet = layers.openSheet;
  const control = useControl();
  const [lockedHere] = useLocked();
  const can = useAbilities();
  // pause stays pause through a skip's buffering (the music is still going: display/rest)
  const playing = useStore((s) => musicGoing(s.playState?.state));
  const usable = !lockedHere && (control.state === "ask" || control.state === "allowed");
  // the buttons' height, which the list keeps above: two rows on a phone, the volume wrapping
  const strip = useRef<HTMLDivElement | null>(null);
  const stripH = useHeightWhile(strip, queueOpen || sleepOpen);
  // the sleep timer's sheet, above the moon it opens from, rising and dropping as the list does
  const moon = useRef<HTMLButtonElement | null>(null);
  const sheetAt = useSheetPlace(moon, strip, sleepOpen);
  const sleepFade = useFadePresence(sleepOpen && control.sleep != null, { rise: true });
  // the volume on its own line (display/control): drawn again at a step, the page's root not
  const vol = useVolume();
  const volumeFade = useFadePresence(volumeOpen && vol != null, { rise: true });
  // ON A SCREEN TALL ENOUGH (0.18.0-rc.5, display/VolumeFader useSideVolume): the volume stands
  // at one side as a fader on the side this screen keeps, mute under it; the row the transport alone.
  // Kept to the bottom, the volume and mute are the row's, at its left edge. Either way power and the
  // sleep timer stand in the bottom-right corner (PowerCorner)
  const [side] = useVolumeSide();
  const faderSide = side === "left" ? "left" : "right";
  const sideVolume = useSideVolume(remote ?? false);
  const faderScreen = useFaderScreen(remote ?? false);
  // kept to the bottom on a fader's screen: the volume at the row's left edge (BOTTOM_ROW)
  const keptBottom = faderScreen && !sideVolume;
  const heartAt = useHeartPlace(control.state === "allowed" && can.canSeek, keptBottom);
  // the sleep timer's sheet over the moon beside power in the corner, growing toward the middle
  const overSideAt = useSheetOverSide(moon, sleepOpen && faderScreen, "right");
  // the line above the buttons: what a press on power is doing, and a press, a standby or a sleep
  // timer choice the app didn't do
  const [hint, say] = usePressLine();
  // power's own line where it stands in the corner (PowerCorner), said beside it where there is
  // the room (POWER_NOTE_ROOM), else over the buttons as every other line is
  const [powerHint, sayPower] = useLine();
  const overSheet = queueOpen || sleepOpen;
  // the phone remote laid out top to bottom while nothing is open over its buttons
  const remoteFull = remote && !queueOpen && !sleepOpen;
  const hintH = useHeightWhile(strip, hint != null && !remoteFull);
  // the list fades in rising and out dropping, as a panel seen from across a room does
  const listFade = useFadePresence(queueOpen && listTabs(control).length > 0, { rise: true });
  // the keys, with the buttons hidden too; the arrows skip tracks only with nothing open over the
  // page (a sheet, the list, the sleep timer, the ring), where they are the open thing's (a skip
  // under an open panel was a key meant for it; display/layers, the scene panel aside)
  const clear = layers.arrowsFree;
  useEffect(() => {
    if (!usable) return;
    return onScreenKey((e) => {
      const verb = keyVerb(e);
      if (!verb) return;
      if (!clear && (verb === "previous" || verb === "next")) return;
      e.preventDefault();
      if (e.repeat) return;
      void saidPress(() => steer(verb));
    });
  }, [usable, clear]);
  if (lockedHere || control.state === "off" || control.state === "declined") return null;
  const asking = control.state === "asking";
  const showing = shown ? "opacity-100" : "pointer-events-none opacity-0";
  const queue = control.queue;
  const list = listTabs(control).length > 0;
  const sleep = control.sleep;
  // over a scene a little higher (styles.css, --page-transport-lift)
  const bottom = "calc(env(safe-area-inset-bottom, 0px) + var(--page-transport-lift, 0.75rem))";
  // the sleep timer's button, at its row's size (the phone's row is the controls bar's)
  const moonDisc = (size: DiscSize): React.ReactNode =>
    sleep && (
      <Disc
        label={sleepOpen ? "Close the sleep timer" : "Sleep timer"}
        size={size}
        active={sleepOpen}
        lit={sleepOpen || sleep.armed != null}
        onPress={() => onSleep(!sleepOpen)}
        buttonRef={moon}
        attrs={{ "data-page-sleep-button": "" }}
      >
        <Moon size={size === "bar" ? 18 : 22} />
        {sleep.armed && (
          <SleepBadge key={String(sleep.armed.firesAt)} firesAt={sleep.armed.firesAt} />
        )}
      </Disc>
    );
  return (
    <>
      {/* the picture dims while the buttons show, deepest under them; black in either theme (a
          light page dimmed toward its paper only washed out). Above Display mode's own layer (its
          root is fixed at z-40; drawn after it, the dim sits over it and under the buttons). The
          whole screen moves, so it moves
          slower than the app's small fades (140 to 300ms), which on a surface this size read as
          a blink: down over 0.6s from a gentle start; back up over 0.8s, after the buttons have
          gone, as a light coming back would */}
      <div
        aria-hidden
        data-page-dim
        className={cx(
          "pointer-events-none absolute inset-0 z-40",
          // even over the whole phone remote, whose buttons reach from top to foot
          remote ? "bg-black/45" : "bg-gradient-to-t from-black/45 via-black/25 to-black/20",
          shown ? "opacity-100" : "opacity-0",
        )}
        style={{ transition: shown ? DIM_IN : DIM_OUT }}
      />
      {list && listFade.mounted && (
        <ListPanel
          lines={control}
          modes={control.modes ?? null}
          bottom={`calc(${bottom} + ${stripH + 12}px)`}
          open={queueOpen}
          faded={listFade.faded}
          onClose={() => {
            onQueue(false);
            putAway?.();
          }}
        />
      )}
      {vol && volumeFade.mounted && (
        <VolumeRing
          level={vol.percent}
          limit={vol.limit ?? null}
          open={volumeOpen}
          faded={volumeFade.faded}
          onClose={() => onVolume?.(false)}
        />
      )}
      {vol && sideVolume && (
        // steps aside while the list is open (on a narrow screen held upright, it reached across
        // the column); stays while the sleep timer's sheet is, which opens over its moon there
        <VolumeFader
          vol={vol}
          side={faderSide}
          shown={shown && !queueOpen}
          standby={control.standby === true}
        />
      )}
      {faderScreen && (
        // power and the sleep timer bottom-right whichever side the volume keeps, out of the row
        <PowerCorner
          shown={shown}
          sleep={sleep ? moonDisc("side") : null}
          power={control.standby ? <PowerDisc live={shown} say={sayPower} /> : null}
          powerNote={powerHint}
        />
      )}
      {sleep && sleepFade.mounted && (
        <SleepSheet
          sleep={sleep}
          bottom={`calc(${bottom} + ${stripH + 12}px)`}
          at={faderScreen ? overSideAt : sheetAt}
          open={sleepOpen}
          faded={sleepFade.faded}
          onClose={() => onSleep(false)}
          onRefused={(text) => say(text, PASSING_LINE_MS)}
        />
      )}
      {/* THE LINE JUST ABOVE THE BUTTONS, out of their flow, so nothing moves for it, and out of the
          strip: over the edge of an open list or sheet, which hid it (0.18.0), and seen when the
          buttons have gone (0.20.0), since a press the app never answers is given up as they go
          (control's POST_MS, touch's SHOWN_MS), and a key is pressed with them hidden */}
      <div
        aria-live="polite"
        className="pointer-events-none absolute left-1/2 z-[51] -translate-x-1/2"
        style={{ bottom: `calc(${bottom} + ${(overSheet ? stripH : hintH) + 8}px)` }}
      >
        {!remoteFull && <HoldHint text={hint} />}
      </div>
      <div
        ref={strip}
        data-page-transport={control.state}
        // a list or the sleep sheet open, in the same render as the strip is measured for it
        // (useHeightWhile): a short screen's strip gives the panel its seek bar's room (styles.css)
        data-page-panel-open={queueOpen || sleepOpen || undefined}
        // the strip spans the screen above the list's and the sheet's catcher: a touch on it that
        // isn't on one of its controls closes them too, as one anywhere else outside them does
        onClick={(e) => {
          if (!(queueOpen || sleepOpen) || onControl(e.target)) return;
          onQueue(false);
          onSleep(false);
        }}
        className={cx(
          "absolute inset-x-0 z-[46] flex flex-col items-center gap-1.5 transition-opacity duration-300 select-none",
          // CLEAR OF THE VOLUME AT THE SIDE (VolumeFader): it reaches down beside the next track and
          // the seek bar, so they keep 12 points from its column on a narrow screen
          sideVolume ? "px-[calc(1rem+var(--page-corner)/2+2.5rem)]" : "px-4",
          showing,
        )}
        // just above the bottom edge (and an iPad's home bar), inside the band the Sleeve keeps for
        // the lyric's two lines: higher, on a short screen under a browser's bars, the discs and
        // the next track met the format chips. Over a scene that draws a little higher, inside the
        // cathode glass's curved bottom edge
        // THE PHONE REMOTE TOP TO BOTTOM (0.18.0): its head and tiles at the top, the controls at
        // the foot, nothing laid over the picture; with the list or the sleep sheet open, the
        // strip is the buttons alone again, as the panel above them is placed by its height
        style={
          remoteFull ? { bottom, top: "calc(env(safe-area-inset-top, 0px) + 1rem)" } : { bottom }
        }
      >
        {/* power's line where there isn't the room beside it (a narrow screen held upright), just
            above the buttons and out of their flow */}
        <div
          aria-live="polite"
          className="pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2"
        >
          {!overSheet && faderScreen && powerHint && (
            <HoldHint text={powerHint} className="min-[888px]:hidden" />
          )}
        </div>
        {remoteFull && <RemoteHead next={control.next} />}
        {remoteFull && <div className="h-2" aria-hidden />}
        {remoteFull && (
          <RemoteTiles
            control={control}
            onList={(tab) => {
              askListTab(tab);
              onQueue(true);
            }}
            onSheet={(screen) => onSheet?.(screen)}
          />
        )}
        {remoteFull && <HomeScreenHint place="column" shown={shown} />}
        {/* the open space between the tiles and the buttons: the volume's dial where there is a
            volume to turn (RemoteDial) */}
        {remoteFull &&
          (vol ? <RemoteDial vol={vol} /> : <div className="min-h-2 flex-1" aria-hidden />)}
        {remoteFull && (
          // the line's place here, just above the buttons too: the strip reaches the top of the
          // screen, so above the strip was off it. No height of its own, the column's gap taken back
          <div aria-live="polite" className="pointer-events-none relative -mt-1.5 h-0 w-full">
            <div className="absolute bottom-0 left-1/2 -translate-x-1/2">
              <HoldHint text={hint} />
            </div>
          </div>
        )}
        {asking ? (
          <div
            data-page-transport-asking
            className="rounded-full bg-panel/90 px-4 py-2.5 text-[14px] text-ink ring-1 ring-edge backdrop-blur"
          >
            Waiting for TastyTunes to allow this screen{control.code && ` (code ${control.code})`}.
          </div>
        ) : (
          <>
            {control.state === "ask" && (
              // a screen not yet allowed asks out loud: this asks the app and nothing else (its
              // buttons' first tap asks too, but a newcomer had no way to know), and becomes the
              // waiting line in its place. The queue and the presets come once allowed
              <button
                type="button"
                data-page-transport-allow
                onClick={() => void saidPress(() => steer("ask"))}
                className="mb-1.5 inline-flex min-h-11 items-center gap-2 rounded-full bg-panel/90 px-4 text-[14px] text-ink ring-1 ring-accent/60 backdrop-blur transition-transform [-webkit-tap-highlight-color:transparent] motion-safe:active:scale-95"
              >
                <Hand size={16} className="text-accent" />
                Ask to control playback
              </button>
            )}
            {control.next && !remote && (
              // the next track's line opens the queue too: it grew out of it (in the phone remote
              // it sits in the head, RemoteHead)
              <button
                type="button"
                data-page-transport-next
                disabled={!queue}
                onClick={() => onQueue(!queueOpen)}
                className="mb-1.5 max-w-[min(36rem,90vw,100%)] truncate rounded-full bg-panel/75 px-3 py-0.5 text-[13px] text-dim backdrop-blur [-webkit-tap-highlight-color:transparent] enabled:active:scale-95 transition-transform"
              >
                {/* the word set apart from the track it names, 10px on */}
                <span className="mr-2.5 text-faint">Next</span>
                {control.next.title}
                {control.next.artist && `${FACT_SEP}${control.next.artist}`}
              </button>
            )}
            {control.state === "allowed" && can.canSeek && (
              // SEEK (step four): the strip at the bottom edge, raised above the buttons to meet
              // the finger. Above them, not below: low on an iPad a sideways drag is the system's
              // (it switches apps, and the page never hears the finger lift), while the buttons
              // only take taps, which reach the page there
              <PageSeekBar
                live={shown}
                onSeek={async (secs) => wasDone(await saidPress(() => seekTo(secs)))}
                end={heartAt === "seek" && <HeartBeside bare="pill" className="-mr-3 -ml-3.5" />}
              />
            )}
            {remote ? (
              <RemoteControls
                can={can}
                playing={playing}
                sleep={sleep}
                sleepOpen={sleepOpen}
                onSleep={onSleep}
                moon={moon}
                vol={vol}
                dial={remoteFull}
                volumeOpen={volumeOpen}
                onVolume={onVolume}
                standby={control.standby}
                live={shown}
                say={say}
              />
            ) : (
              <div
                className={
                  keptBottom
                    ? BOTTOM_ROW
                    : "flex flex-wrap items-center justify-center gap-x-10 gap-y-2"
                }
              >
                {/* the list's button is in the corner on every screen (PageCornerList) */}
                {/* mute's face centred under Liner Notes (its padding of 4 drawn back past the strip's 16) */}
                {vol && keptBottom && (
                  <VolumeRow
                    vol={vol}
                    open={volumeOpen}
                    onVolume={(o) => onVolume?.(o)}
                    className="justify-self-start max-[744px]:order-2 min-[744px]:-ml-1"
                  />
                )}
                {/* previous, play or pause, and next always in their places, a disc the source can't
                  use now dimmed, so the row never shifts as the streamer's abilities come and go */}
                <div
                  className={cx(
                    "flex items-center gap-2",
                    keptBottom && "justify-center max-[744px]:basis-full",
                  )}
                >
                  {heartAt === "row" && <HeartBeside />}
                  <PageModeDisc mode="shuffle" can={can} place={keptBottom ? "columns" : "row"} />
                  <Disc verb="previous" label="Previous" size="side" disabled={!can.canPrev}>
                    <SkipBack size={24} fill="currentColor" />
                  </Disc>
                  {!can.canToggle && can.canStop ? (
                    // a source that can stop and not pause (a stream): Stop in pause's place
                    <Disc verb="stop" label="Stop" size="main">
                      <Square size={26} fill="currentColor" />
                    </Disc>
                  ) : (
                    <Disc
                      verb="toggle"
                      label={playing ? "Pause" : "Play"}
                      size="main"
                      disabled={!can.canToggle}
                    >
                      {playing ? (
                        <Pause size={32} fill="currentColor" />
                      ) : (
                        <Play size={32} fill="currentColor" className="translate-x-0.5" />
                      )}
                    </Disc>
                  )}
                  <Disc verb="next" label="Next" size="side" disabled={!can.canNext}>
                    <SkipForward size={24} fill="currentColor" />
                  </Disc>
                  <PageModeDisc mode="repeat" can={can} place={keptBottom ? "columns" : "row"} />
                  {heartAt === "row" && <HeartBeside room />}
                </div>
                {heartAt === "column" && (
                  <HeartBeside className="justify-self-start max-[744px]:order-3" />
                )}
                {phone ? (
                  // A PHONE HELD UPRIGHT (0.18.0): under the transport, one row at the controls
                  // bar's size, minus, the level and plus a capsule (display/PageVolume), every
                  // control kept: three rows of large circles read as too much on a phone
                  (vol || sleep || control.standby) && (
                    <div data-page-phone-row className="flex items-center gap-2">
                      {vol && <MuteDisc muted={vol.muted === true} size="bar" />}
                      {vol && (
                        <VolumeCapsule
                          vol={vol}
                          size="bar"
                          open={volumeOpen}
                          onVolume={(o) => onVolume?.(o)}
                        />
                      )}
                      {moonDisc("bar")}
                      {control.standby && <PowerDisc live={shown} say={say} size="bar" />}
                    </div>
                  )
                ) : (
                  <>
                    {vol && !faderScreen && (
                      // where the fader stands at the side, it takes the volume and mute with it;
                      // kept to the bottom, they stand left of the transport (above)
                      <VolumeRow vol={vol} open={volumeOpen} onVolume={(o) => onVolume?.(o)} />
                    )}
                    {/* the sleep timer and standby at the end, as in the window's playback bar; on a
                        fader's screen both stand in the corner (PowerCorner) */}
                    {!faderScreen && (sleep || control.standby) && (
                      <div data-page-power className="flex items-center gap-2">
                        {moonDisc("side")}
                        {control.standby && <PowerDisc live={shown} say={say} />}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}

/** An element's tallest height while `on` (the buttons, which a list keeps above): measured afresh
 *  as the list opens, then only ever higher, so the list holds still while a track it played
 *  changes over and the strip's lines come and go (a list that followed every change grew and
 *  shrank under the finger). */
function useHeightWhile(ref: React.RefObject<HTMLDivElement | null>, on: boolean): number {
  const [h, setH] = useState(112);
  // before it is painted, so what stands on it never shows a moment at the height before
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !on) return;
    setH(el.offsetHeight);
    const seen = new ResizeObserver(() => setH((was) => Math.max(was, el.offsetHeight)));
    seen.observe(el);
    return () => seen.disconnect();
  }, [ref, on]);
  return h;
}

/**
 * THE DARK SCREEN (step three, and why it is dark): while the streamer sleeps, or the app or the
 * streamer is out of reach, the page is black, and a touch brings up the TastyTunes mark faint in
 * the middle, so a touched black screen says what it is, and low, where the playback buttons
 * always are, one line saying why (display/dark). Neither is drawn at rest (no light at night). A
 * screen allowed with Presets, playlists and power on has its controls under the line: "Pick up
 * where you left off" with what it would play, and below it the presets' list and Wake, apart by
 * the gap the volume keeps. Wake only where a wake can work; where the streamer is out of reach
 * (Eco standby), the line says to wake it with its remote.
 */
export function SleepControls({
  heard,
  shown,
  listOpen,
  onList,
  putAway,
}: {
  /** Whether the app is heard (display/live): unheard, no controls are drawn from its last word. */
  heard: boolean;
  shown: boolean;
  listOpen: boolean;
  onList(open: boolean): void;
  /** Put the page's buttons away at once, the presets' list closed (display/touch). */
  putAway?: () => void;
}): React.JSX.Element {
  const control = useControl();
  const [lockedHere] = useLocked();
  const connected = useStore((s) => s.connection.phase === "connected");
  const group = useRef<HTMLDivElement | null>(null);
  // a press the app didn't do (Wake, a preset, picking up), said just above the buttons, over the
  // list's edge while it is open, and seen when the buttons have gone
  const [word] = usePressLine();
  const groupH = useHeightWhile(group, listOpen || word != null);
  const { press } = useVerbPress();
  // this screen's own Wake, where it has one
  const wake = heard && !lockedHere && control.state === "allowed" ? control.wake : null;
  const { cause, line } = whyDark({ heard, connected, wake });
  const ready = wake === "ready";
  const presets = ready ? control.presets : null;
  const resume = ready ? control.resume : null;
  const presetsFade = useFadePresence(presets != null && listOpen, { rise: true });
  const showing = shown ? "opacity-100" : "pointer-events-none opacity-0";
  const bottom = "calc(env(safe-area-inset-bottom, 0px) + 0.75rem)";
  return (
    <>
      {/* THE MARK AND WHY, ALWAYS: a screen come back to after a while says what is going on
          without a touch (the streamer asleep, out of reach, the app unheard), dimmer until a
          touch brings the buttons; the page's rest dims it further and drifts it, as it does any
          still picture (display/rest) */}
      <div
        data-page-sleep-mark
        className={cx(
          "pointer-events-none absolute inset-0 grid place-items-center px-4",
          shown ? "opacity-100" : "opacity-70",
        )}
        style={{ transition: shown ? DIM_IN : DIM_OUT }}
      >
        <div className="flex flex-col items-center gap-5">
          <span aria-hidden>
            <TtMark className="text-[64px] text-ink opacity-40" />
          </span>
          <p
            data-page-dark-line
            className="max-w-[min(36rem,90vw)] text-center text-[15px] leading-snug text-dim"
          >
            {line}
          </p>
        </div>
      </div>
      {presets && presetsFade.mounted && (
        <ListPanel
          lines={{ queue: null, presets, playlists: null }}
          modes={null}
          bottom={`calc(${bottom} + ${groupH + 12}px)`}
          open={listOpen}
          faded={presetsFade.faded}
          onClose={() => {
            onList(false);
            putAway?.();
          }}
        />
      )}
      <div
        aria-live="polite"
        data-page-sleep-line
        className="pointer-events-none absolute left-1/2 z-[51] -translate-x-1/2"
        style={{ bottom: `calc(${bottom} + ${groupH + 8}px)` }}
      >
        <HoldHint text={word} />
      </div>
      <div
        ref={group}
        data-page-sleep={wake ?? undefined}
        data-page-dark={cause}
        className={cx(
          "absolute inset-x-0 z-[46] flex flex-col items-center gap-2 px-4 transition-opacity duration-300 select-none",
          showing,
        )}
        style={{ bottom }}
      >
        {resume && (
          <button
            type="button"
            data-page-resume
            onClick={() => press("resume")}
            className="flex max-w-[min(36rem,90vw)] items-center gap-2.5 min-h-11 rounded-full bg-panel/85 py-2.5 pr-5 pl-3.5 text-[14px] text-ink shadow-lg ring-1 ring-edge backdrop-blur [-webkit-tap-highlight-color:transparent] transition-transform active:scale-95"
          >
            <Play size={15} fill="currentColor" className="shrink-0" />
            <span className="truncate">
              Pick up where you left off
              <span className="text-dim">
                {FACT_SEP}
                {resume.title}
              </span>
            </span>
          </button>
        )}
        {ready && (
          <div className="flex flex-wrap items-center justify-center gap-x-10 gap-y-2">
            {presets && (
              <Disc
                label={listOpen ? "Close the list" : "Presets"}
                size="side"
                active={listOpen}
                onPress={() => onList(!listOpen)}
                attrs={{ "data-page-presets-button": "" }}
              >
                <PresetsIcon size={22} />
              </Disc>
            )}
            <Disc verb="wake" label="Wake" size="main">
              <Power size={30} />
            </Disc>
          </div>
        )}
      </div>
    </>
  );
}
