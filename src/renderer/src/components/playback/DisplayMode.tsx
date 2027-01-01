import { useEffect, useLayoutEffect, useRef, useState, useEffectEvent } from "react";
import { Captions, Disc3, RadioTower, X, AudioLines, Sparkles } from "lucide-react";
import type { DisplayScene } from "@shared/model";
import { blindSourceName } from "@shared/smoip";
import { useStore } from "@/store";
import { CrossfadeArt } from "@/components/media/CrossfadeArt";
import { usePlayhead } from "@/hooks/usePlayhead";
import { useArtLoadable } from "@/hooks/useArtLoadable";
import { useFadePresence } from "@/hooks/useFadePresence";
import { playingQuery, useBestArt } from "@/lib/bestArt";
import { quietPlace, useRadioCover } from "@/lib/radioCover";
import { useFadedText, useLyrics } from "@/hooks/useLyrics";
import { useSettledSnapshot } from "@/hooks/useSettledSnapshot";
import { switchLook } from "@/lib/switchLook";
import { cx, deriveNowPlaying, fmtClock } from "@/lib/format";
import { onDisplayPage } from "@/lib/onDisplayPage";
import { DISPLAY_STRIP_PX, DisplayWaveform } from "@/components/media/Waveform";
import { tt } from "@/api";
import { FACT_SEP } from "@/lib/mediaFacts";
import { useSceneFeed } from "@/components/display/feed";
import { SceneCanvas } from "@/components/display/SceneCanvas";
import { ScenePicker } from "@/components/display/ScenePicker";
import { SCENES, SCENES_ORDERED, isAbstract, sceneNeeds } from "@/components/display/scenes";
import { sceneIdleLine, useSceneLive } from "@/components/display/useSceneLive";
import { useShuffledScene } from "@/components/display/useShuffledScene";
import type { SceneId } from "@/components/display/scenes/types";
import { onScreenKey } from "@/lib/keyboardOwner";

/**
 * THE CAPTION'S CHIP (0.13.0 round 6): the
 * caption at the display's foot, the track and its artist, and the clock beside it sit in the
 * frosted surface the scene toast wears (FROSTED, one home for both) whenever a scene draws
 * behind them. Over a scene whose foot is dark (the paper Sea, Tide) the bare caption all but
 * vanished; the chip reads over any scene and asks nothing of one, so a scene to come cannot
 * break it. Its padding steps the chip out around the words, which keep their place (left-4 and
 * px-3 are left-7's 28px). On a scene the corners hold still when the cursor idles: the chip is
 * their quiet, and the old fade to 60% faded the chip too, letting the scene through (the
 * caption measured 1.6:1 on Sea in light); off a scene the bare clock fades as before.
 */
const FROSTED = "rounded-full bg-panel/85 ring-1 ring-edge backdrop-blur";
const SCENE_CHIP = cx(FROSTED, "px-3 py-0.5");
/** The top of the corners' chips, in pixels up from the screen's foot: their bottom-16, a line of
 *  their 13px words, and the ring. A scene that writes at its own foot keeps above it (SceneFoot). */
const CORNERS_TOP_PX = 89;
/** And how far in from the right edge the clock's reaches at its longest (12:00 AM). */
const CLOCK_IN_PX = 108;

/** Display mode drawn by the page on another screen (display/page), not in the app's window. */
const onPage = onDisplayPage;

/**
 * Full-screen "display mode" (Roon display mode / Volumio now-playing kiosk):
 * chrome-free art + metadata for a desk or wall screen. Toggled with F; the
 * cursor and close control fade out after a few idle seconds.
 *
 * SCENES (0.8.0): what fills the screen is a choice. Sleeve is the face
 * below — art, title, the words beneath; the abstract scenes
 * (components/display) paint the whole screen from the track's feature
 * strip and its timed lyrics, and the clock, the waveform strip and the
 * caption stay as layers on top. The picker is in-mode like every other
 * display option (the standing rule: never a Settings row), Tab steps through
 * the scenes, and the palette names each one.
 */
export function DisplayMode({
  faceOnly = false,
}: {
  /** The Sleeve's face whatever scene is chosen: a phone's remote layout (display/page), whose
   *  buttons fill the screen over the cover's wash, and a scene's pictures and words behind them
   *  only crowded them. */
  faceOnly?: boolean;
} = {}): React.JSX.Element {
  const playState = useStore((s) => s.playState);
  const saveSettings = useStore((s) => s.saveSettings);
  const nowPlaying = useStore((s) => s.nowPlaying);
  const zoneState = useStore((s) => s.zoneState);
  const setDisplayMode = useStore((s) => s.setDisplayMode);
  const jumpToSettingsTab = useStore((s) => s.jumpToSettingsTab);
  const settings = useStore((s) => s.settings);
  const { position, duration } = usePlayhead();
  const [cursorIdle, setCursorIdle] = useState(false);
  const [clock, setClock] = useState(() => timeNow());
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const meta = deriveNowPlaying(playState, nowPlaying);

  // the scene: the setting, or the shuffle's draw for this track (never the
  // one before); the feed only fetches an analysis once a scene needs it
  const [scenesOpen, setScenesOpen] = useState(false);
  // the picker opens at once and fades out at the house beat (useFadePresence, the
  // modals' and the panels' 140 ms), taking no clicks while it is leaving; a fade IN hid
  // its heavy mount behind zero opacity and read as a delay
  const pickerFade = useFadePresence(scenesOpen, { enter: false });
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { shuffled, active } = useShuffledScene(settings.displayScene, meta);
  const stage: SceneId | null = !faceOnly && isAbstract(active) ? active : null;
  const feed = useSceneFeed(stage != null || scenesOpen, stage === "gallery");
  // THE ART STANDS IN: with nothing real to draw (radio, or another source with no local
  // media data) the wall shows the Sleeve's face, as the Now Playing tile does, and says why
  // in a line above the corner; the scene used to keep drawing on the feed's sines whatever
  // played
  const { live: sceneLive, idle: sceneIdle } = useSceneLive(
    stage != null,
    stage ? sceneNeeds(stage) : "analysis",
  );
  const standIn = stage != null && !sceneLive;
  /** A scene is drawing behind the corners: the caption and the clock wear the chip. */
  const onScene = stage != null && !standIn;
  const showsProgress = settings.displayProgress && duration != null && duration > 0;
  const showsClock = settings.displayCornerClock;
  const showsTitle = settings.displayCornerTitle && !!(meta.title || meta.subtitle);
  const foot = {
    strip: showsProgress ? DISPLAY_STRIP_PX : 0,
    corners: showsClock || showsTitle ? CORNERS_TOP_PX : 0,
    clock: showsClock ? CLOCK_IN_PX : 0,
  };
  const stageDef = stage ? SCENES.find((sc) => sc.id === stage) : null;
  const idleLine =
    stage && stageDef && !sceneLive && sceneIdle ? sceneIdleLine(stageDef.label, sceneIdle) : null;
  const pickScene = (id: DisplayScene): void => {
    void saveSettings({ displayScene: id });
    const def = SCENES.find((sc) => sc.id === id);
    if (!def) return;
    setToast(def.label);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 1500);
  };
  // Tab steps through the scenes without the mouse; Shift+Tab steps back
  // (quiet while a modal has the keyboard: Info over Display mode keeps its Tab)
  // (not on a second screen: there a scene is chosen in the page's own panel and kept for that
  // screen, and Tab is the Library's search field's; a Tab there stepped the scene behind the
  // panel's back, which then said "Same as TastyTunes" over another)
  const listenForTab = useEffectEvent(() =>
    onScreenKey((e) => {
      if (e.key !== "Tab" || onDisplayPage()) return;
      e.preventDefault();
      const ids = SCENES_ORDERED.map((sc) => sc.id);
      const i = ids.indexOf(settings.displayScene);
      pickScene(ids[(i + (e.shiftKey ? -1 : 1) + ids.length) % ids.length]);
    }),
  );
  useEffect(() => listenForTab(), [settings.displayScene]);
  // Display mode's 46vmin tile is the biggest art in the app: the file's own
  // picture when the server's is small (lib/bestArt), and on the radio the song's
  // own cover over the station's logo (lib/radioCover)
  const best = useRadioCover(meta, useBestArt(meta.artUrl, playingQuery(meta)));
  const changing = playState?.state === "connecting" || playState?.state === "buffering";
  const art = useHeldArt(best, changing);

  // Title/artist/badges render from a SETTLED snapshot and fade as one group:
  // on track change the group fades out, and only once the metadata settles
  // does it swap and fade the new track in — so the gap never flashes
  // intermediate/empty states. (The album art crossfades independently.)
  // Signature = the track's identity only; badges ride in the snapshot but
  // never drive the settle (the bitrate badge ticks on its own — a ticking
  // signature re-arms the timer forever and the group stays invisible). The source rides with
  // them, named only while something is playing (an idle streamer's source is "Idle").
  const sourceName = nowPlaying?.source?.name ?? null;
  // an input, or AirPlay with no track reported, is named by its source, as Now Playing's face is
  const blindName =
    meta.title || meta.subtitle ? null : blindSourceName(playState, zoneState, nowPlaying);
  const liveTextSig = `${meta.title ?? blindName ?? ""}␟${meta.subtitle ?? ""}`;
  const { shown: shownText, visible: textVisible } = useSettledSnapshot(liveTextSig, () => ({
    title: meta.title ?? blindName,
    subtitle: meta.subtitle,
    badges: meta.badges,
    source: meta.title ? sourceName : null,
  }));
  // the chips under the title, each kind a switch in Show: the source first, then the format
  const sourceChip = settings.displaySource ? shownText.source : null;
  const formatChips = settings.displayFormat ? shownText.badges : [];
  // with both kinds switched off the chips' row is gone for good, and the room lets it go (THE
  // TEXT'S ROOM); a song that simply has none keeps the row's room, so the art never moves for it
  const chipsShown = settings.displaySource || settings.displayFormat;
  // the words' size, Show's four A's (THE SLEEVE'S WORDS): larger, the title keeps to two lines
  // and the art makes room for the words with or without a lyric (THE TEXT'S ROOM)
  const textSize = settings.displayTextSize;
  const largerText = textSize > 100;
  // whether the title has wrapped to its second line, measured while the text is larger: the room
  // counts that line only then, so a one-line title keeps the art and its words centered as at
  // the screen's own size (a callback ref: the title comes and goes with the scenes)
  const [titleEl, setTitleEl] = useState<HTMLDivElement | null>(null);
  const [titleWraps, setTitleWraps] = useState(false);
  useLayoutEffect(() => {
    if (!titleEl || !largerText || typeof ResizeObserver === "undefined") return;
    // the layout's own height, which a finish's transform doesn't scale
    const read = (): void =>
      setTitleWraps(titleEl.offsetHeight > 1.5 * parseFloat(getComputedStyle(titleEl).lineHeight));
    read();
    const watch = new ResizeObserver(read);
    watch.observe(titleEl);
    return () => watch.disconnect();
  }, [titleEl, largerText]);
  // and how tall the words are as drawn, at every size, with the gap above them: a title on two
  // lines or more at the screen's own size, or chips on a second row, run past the height the room
  // reckons, and a lyric hung under the words hangs from them as drawn (LYRIC_FOOT); the art keeps
  // its reckoned place, so it never moves for a song's longer words
  const [detailsEl, setDetailsEl] = useState<HTMLDivElement | null>(null);
  const [wordsDrawn, setWordsDrawn] = useState(0);
  useLayoutEffect(() => {
    if (!detailsEl || typeof ResizeObserver === "undefined") return;
    // the layout's own height, as the title's above
    const read = (): void =>
      setWordsDrawn(
        Math.ceil(detailsEl.offsetHeight + parseFloat(getComputedStyle(detailsEl).marginTop)),
      );
    read();
    const watch = new ResizeObserver(read);
    watch.observe(detailsEl);
    return () => watch.disconnect();
  }, [detailsEl]);

  // Enter OS fullscreen while mounted; leave on unmount. If the user exits
  // fullscreen (Esc), close display mode too. Not on a page on another screen (display/page),
  // where full screen is the viewer's to choose with a tap (display/ScenePanel).
  useEffect(() => {
    if (onPage()) return;
    void document.documentElement.requestFullscreen?.().catch(() => {});
    const onChange = (): void => {
      if (!document.fullscreenElement) setDisplayMode(false);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    };
  }, [setDisplayMode]);

  useEffect(() => {
    const timer = setInterval(() => setClock(timeNow()), 10_000);
    return () => clearInterval(timer);
  }, []);

  const onMouseMove = (): void => {
    setCursorIdle(false);
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => setCursorIdle(true), 3000);
  };

  const artLoadable = useArtLoadable(art);
  // the lyrics need an artist: the one the Sleeve shows, held through a track change, since a
  // change can pass a frame whose title has moved on before its artist; read live, the lyric line
  // left for that frame, its room with it, and the art glided down and back up as the next
  // track's lyrics came (Now Playing's header icons hold likewise)
  const lyricsToggleable = settings.lyrics && !meta.isRadio && !!shownText.subtitle;
  // THE LYRIC'S ROOM FOLLOWS THE LYRICS THE SONG HAS: a song with none (a station, a track with
  // no synced lyrics) keeps the art and its text where they sit with the lyrics off, and a song
  // with them makes the room, the lyric fading in once the art has risen. The lyric line reports
  // what a song has once its lookup answers, and the room holds while a new track's is asked (and
  // through the change's frames, above), so an album with lyrics on every track never moves.
  const [hasLyrics, setHasLyrics] = useState(false);
  // and whether a line of the song's runs to two at this size on this screen (the lyric line
  // measures them all once they come): larger than the screen's own, the room keeps the second
  // line only for a song that has one, so a song of short lines sits its lyric under the chips
  const [lyricWraps, setLyricWraps] = useState(true);
  const lyricLine = lyricsToggleable && settings.displayLyrics;
  const lyricRoom = lyricLine && hasLyrics;
  const toggleLyrics = async (): Promise<void> => {
    await saveSettings({ displayLyrics: !settings.displayLyrics });
  };

  return (
    // no-drag: the app header underneath keeps its drag region while display mode covers
    // it, and a drag region is a NATIVE hit-test that ignores stacking, so the top of the
    // buttons up here (and the picker) fell in it: hover and clicks only landed on the
    // lower half of each icon. Subtracting this whole surface gives them back.
    <div
      className={cx(
        "fixed inset-0 z-40 bg-bg overflow-hidden no-drag",
        cursorIdle && "cursor-hidden",
      )}
      style={sleeveText(textSize, {
        title: largerText && titleWraps,
        // a second screen counts the song's lines as they are at every size (the cover's room,
        // styles.css: as large as one line leaves it, giving way for a song with a long line)
        lyric: onPage() ? lyricWraps : !largerText || lyricWraps,
        chips: chipsShown,
        drawn: wordsDrawn,
      })}
      onMouseMove={onMouseMove}
      onClick={() => scenesOpen && setScenesOpen(false)}
    >
      {stage && !standIn && (
        <div data-display-stage={stage} className="absolute inset-0">
          <SceneCanvas scene={stage} feed={feed} foot={foot} className="absolute inset-0" />
        </div>
      )}
      {(!stage || standIn) && art && artLoadable && (
        // the wash crossfades with the art: a background swapped in place went blank while the new
        // picture loaded (longer on another screen, whose pictures come through the app)
        <div
          aria-hidden
          data-display-wash
          className="absolute inset-0 scale-125 blur-[110px] opacity-25 saturate-150"
        >
          <CrossfadeArt fill src={art} className="h-full w-full object-cover" fallback={null} />
        </div>
      )}

      {/* the corners are each a switch in All scenes (2026-09-15): a shelf display wants the
          clock without the title, a mood wants neither. Over a scene each sits in the frosted
          chip the scene toast wears (SCENE_CHIP, 0.13.0) */}
      {showsClock && (
        <div
          data-display-clock
          className={cx(
            // The clock shares the lyric line's vertical band (bottom-16), clear of
            // the waveform strip below — one bottom edge for everything that
            // floats above the strip (on a tall screen the lyric hangs under the
            // words instead: LYRIC_FOOT).
            "absolute bottom-16 font-mono text-[13px] text-dim transition-opacity",
            onScene ? cx(SCENE_CHIP, "right-4") : cx("right-7", cursorIdle && "opacity-60"),
          )}
        >
          <span data-tip="The time of day" className="tip-top tip-end">
            {clock}
          </span>
        </div>
      )}
      {idleLine && (
        <div
          data-display-idle
          className={cx(
            "absolute bottom-[5.5rem] left-7 max-w-[44vw] truncate font-mono text-[13px] text-dim transition-opacity",
            cursorIdle && "opacity-60",
          )}
        >
          {idleLine}
        </div>
      )}
      {onScene && showsTitle && (
        <div
          data-display-caption
          className={cx(
            "absolute bottom-16 left-4 max-w-[44vw] truncate font-mono text-[13px] text-dim",
            SCENE_CHIP,
          )}
        >
          {[meta.title, meta.subtitle].filter(Boolean).join(FACT_SEP)}
        </div>
      )}
      {toast && (
        <div
          data-display-scene-toast
          className={cx(
            "absolute bottom-28 left-1/2 z-30 -translate-x-1/2 px-4 py-1.5 text-[13px] text-ink",
            FROSTED,
          )}
        >
          {toast}
        </div>
      )}

      {/* top-RIGHT: the top-left corner belongs to macOS's (hidden but still
          click-swallowing) traffic-light zone in frameless windows */}
      {/* EXPERIMENT: display mode's own waveform toggle — an in-mode button
          like the lyrics one, never a Settings row (the face composes
          itself). Hidden entirely when the master toggle is off. */}
      {/* THE CORNER'S BUTTONS IN ONE ROW (0.18.0): laid out by the row, so a switch that isn't
          offered (the waveform without a progress strip) leaves no gap, each named for a screen
          reader as its tip names it. The two switches show they're on as the app's switches do,
          a lit circle (the sleep timer's, Auto-follow's); the scene button lights while its
          picker is open or a scene stands in. */}
      <div className="absolute top-4 right-4 z-20 flex items-center gap-3.5">
        <button
          data-display-scene-button
          data-display-corner
          onClick={() => setScenesOpen((o) => !o)}
          data-tip="Scene (Tab steps through them)"
          aria-label="Scene"
          aria-expanded={scenesOpen}
          className={cx(
            "tip-bottom tip-end p-2 rounded-full hover:bg-veil2 transition-opacity",
            scenesOpen || stage ? "text-accent" : "text-dim hover:text-ink",
            cursorIdle && !scenesOpen ? "opacity-0" : "opacity-100",
          )}
        >
          <Sparkles size={18} />
        </button>
        {/* the waveform's switch, while there is a progress strip for it to change (Show › Progress) */}
        {settings.waveforms && settings.displayProgress && (
          <button
            data-display-corner
            onClick={() => void saveSettings({ displayWaveform: !settings.displayWaveform })}
            data-tip={settings.displayWaveform ? "Hide waveform" : "Show waveform"}
            aria-label="Waveform"
            aria-pressed={settings.displayWaveform}
            className={cx(
              "tip-bottom tip-end p-2 rounded-full transition-opacity",
              switchLook(settings.displayWaveform),
              cursorIdle ? "opacity-0" : "opacity-100",
            )}
          >
            <AudioLines size={18} />
          </button>
        )}
        {lyricsToggleable && (
          <button
            data-display-corner
            onClick={() => void toggleLyrics()}
            data-tip={settings.displayLyrics ? "Hide lyrics" : "Show lyrics"}
            aria-label="Lyrics"
            aria-pressed={settings.displayLyrics}
            className={cx(
              "tip-bottom tip-end p-2 rounded-full transition-opacity",
              switchLook(settings.displayLyrics),
              cursorIdle ? "opacity-0" : "opacity-100",
            )}
          >
            <Captions size={18} />
          </button>
        )}
        <button
          data-display-corner
          onClick={() => setDisplayMode(false)}
          data-tip="Exit full-screen display mode (F)"
          aria-label="Exit full-screen display mode"
          className={cx(
            "tip-bottom tip-end p-2 rounded-full text-dim hover:text-ink hover:bg-veil2 transition-opacity",
            cursorIdle ? "opacity-0" : "opacity-100",
          )}
        >
          <X size={18} />
        </button>
      </div>
      {pickerFade.mounted && (
        <ScenePicker
          className={cx(pickerFade.faded, !scenesOpen && "pointer-events-none")}
          feed={feed}
          current={settings.displayScene}
          shuffled={shuffled}
          art={art}
          otherScreens={
            onPage()
              ? undefined
              : {
                  on: settings.displayServer.enabled,
                  open: () => {
                    setDisplayMode(false);
                    jumpToSettingsTab("second-screen");
                  },
                }
          }
          onPick={pickScene}
        />
      )}

      {(!stage || standIn) && lyricsToggleable && settings.displayLyrics && (
        <DisplayLyric onLyrics={setHasLyrics} onWraps={setLyricWraps} roomMade={lyricRoom} />
      )}

      {(!stage || standIn) && (
        <div
          data-display-stack
          // no lyric to make room for: a second screen's cover grows into the room (styles.css)
          data-display-cover-room={!lyricRoom || undefined}
          className="relative h-full flex flex-col items-center justify-center px-16"
          style={lyricRoom ? LYRIC_ROOM : largerText || !chipsShown ? TEXT_ROOM : undefined}
        >
          {/* Lock the art in place across track changes: it's a fixed size, so
            we center it (nudged up to leave room for the text) and hang the
            text absolutely beneath it — a longer/shorter title, a missing
            subtitle, or a changing badge count then grow downward instead of
            re-centering the whole group and shifting the art. */}
          <div className="relative -translate-y-[var(--display-lift,7vmin)] motion-safe:transition-transform motion-safe:duration-500 ease-out">
            <CrossfadeArt
              src={art}
              className="w-[var(--display-art,46vmin)] h-[var(--display-art,46vmin)] motion-safe:transition-[width,height] motion-safe:duration-500 ease-out object-cover rounded-2xl art-glow"
              fallback={
                // an empty place while a station's song's first cover comes (lib/radioCover)
                <div
                  className={cx(
                    "w-[var(--display-art,46vmin)] h-[var(--display-art,46vmin)] motion-safe:transition-[width,height] motion-safe:duration-500 ease-out rounded-2xl bg-raised ring-1 ring-edge flex items-center justify-center",
                    quietPlace(meta) && "opacity-0",
                  )}
                >
                  {meta.isRadio ? (
                    <RadioTower size={90} strokeWidth={1} className="text-faint" />
                  ) : (
                    <Disc3 size={90} strokeWidth={1} className="text-faint" />
                  )}
                </div>
              }
            />

            {/* the track's details: a page on another screen steps them back while its buttons
                show (styles.css, .display-page [data-controls-shown]) */}
            <div
              ref={setDetailsEl}
              data-display-details
              className={cx(
                "absolute top-full left-1/2 -translate-x-1/2 mt-9 w-[70vw] text-center space-y-1 transition-opacity duration-300",
                textVisible ? "opacity-100" : "opacity-0",
              )}
            >
              <div
                ref={setTitleEl}
                data-display-title
                className={cx(
                  "font-display font-bold leading-tight tracking-tight text-balance",
                  largerText ? "line-clamp-2" : "line-clamp-4",
                )}
                style={{ fontSize: TITLE_SIZE }}
              >
                {shownText.title ?? "Nothing playing"}
              </div>
              {shownText.subtitle && (
                <div
                  data-display-artist
                  className="font-display tracking-tight leading-tight text-dim truncate"
                  style={{ fontSize: ARTIST_SIZE }}
                >
                  {shownText.subtitle}
                </div>
              )}
              {(sourceChip || formatChips.length > 0) && (
                <div data-display-badges className="flex justify-center flex-wrap gap-1.5 pt-6">
                  {sourceChip && (
                    <span data-display-source className="badge">
                      {sourceChip}
                    </span>
                  )}
                  {formatChips.map((b) => (
                    <span key={b} className="badge">
                      {b}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {showsProgress && (
        /* EXPERIMENT (0.7 exploration): the waveform stands in for the
           progress strip when the playing track's peaks exist; the plain
           bar is the fallback for radio, casts and unanalyzed tracks. */
        <DisplayWaveform
          progress={Math.min(1, position / duration)}
          duration={duration}
          // a page on another screen seeks with its own raised bar while its buttons show
          // (display/PageTransport), never from the edge
          onSeek={
            onPage()
              ? undefined
              : (pct) => void tt.command({ type: "seek", positionSecs: Math.round(pct * duration) })
          }
          fallback={
            <div data-display-bar className="absolute inset-x-0 bottom-0 h-[3px] bg-veil2">
              <div
                // no slide between the playhead's ticks, which are a pixel or two apart: one begun
                // again at every tick never ends, and the whole screen is drawn at its full rate
                // for it, on a tablet's battery as much as anywhere
                className="h-full bg-accent"
                style={{ width: `${Math.min(100, (position / duration) * 100)}%` }}
              />
            </div>
          }
        />
      )}
    </div>
  );
}

/** How long a picture that drops out mid-change is held (the backstop: a change that never
 *  settles lets it go). */
const ART_HOLD_MS = 6_000;

/**
 * THE ART THROUGH A CHANGE: while the streamer is between things (connecting to a preset's station,
 * buffering a new album), its picture can drop out before the next one arrives, and Display went
 * from the old cover to the empty disc and on to the new one. A picture that drops out while it is
 * changing is the last one held, so the cover and the wash go old to new in one crossfade; once
 * the streamer settles with no picture (a station without one), the disc shows as before.
 */
function useHeldArt(art: string | null, changing: boolean): string | null {
  const [held, setHeld] = useState(art);
  useEffect(() => {
    if (art || !changing) {
      setHeld(art);
      return;
    }
    const t = setTimeout(() => setHeld(null), ART_HOLD_MS);
    return () => clearTimeout(t);
  }, [art, changing]);
  return art ?? (changing ? held : null);
}

/**
 * THE SLEEVE'S WORDS, sized by the screen's shorter side between a floor and a ceiling: one home
 * for the text and for the lyric's room below (TEXT_H), which reckons their height. The artist is
 * 7 px and 2vmin (0.18.0; it was 2.2vmin alone): the fixed part lifts a small tablet's (744 px,
 * 22 px) more than a steeper slope would, a phone stays at the 15 px floor its own layout counts on
 * (styles.css --phone-details), and a large screen stops at 26 px, under the title's 52. A page
 * can't see a screen's physical size (tablets alike draw two device pixels a CSS pixel), so the
 * smallest tablet's words still read physically smaller than a large one's.
 *
 * Each is then scaled by the screen's text size (Show's four A's, --sleeve-text, set once on
 * Display's root by sleeveText): after the floor and the ceiling, so a phone's words grow too (its
 * layout's room for them grows with them, styles.css --phone-details), and 100 is the size above.
 */
const TITLE_SIZE = "calc(var(--sleeve-text, 1) * clamp(26px, 4.5vmin, 52px))";
const ARTIST_SIZE = "calc(var(--sleeve-text, 1) * clamp(15px, calc(7px + 2vmin), 26px))";
const LYRIC_SIZE = "calc(var(--sleeve-text, 1) * clamp(17px, 2.8vmin, 30px))";

/** The text size's parts, for Display's root: the scale, and what the room counts. The title's
 *  lines: one at the screen's own size, where a long title may wrap as it always has; when larger,
 *  where the title stops at two lines, two only while the title has wrapped, as measured. The
 *  lyric's: two at the screen's own size; when larger, two only for a song with a line that
 *  wraps. And the chips' row, unless both its kinds are switched off. Then the words' height as
 *  drawn, which the lyric hung under them reads (LYRIC_FOOT). */
function sleeveText(
  size: number,
  room: { title: boolean; lyric: boolean; chips: boolean; drawn: number },
): React.CSSProperties {
  return {
    "--sleeve-text": String(size / 100),
    "--sleeve-title-lines": room.title ? "2" : "1",
    "--sleeve-lyric-lines": room.lyric ? "2" : "1",
    "--sleeve-chips": room.chips ? "1" : "0",
    "--sleeve-words-drawn": `${room.drawn}px`,
    "--sleeve-words-room": WORDS_ROOM,
    "--sleeve-lyric-hung": LYRIC_HUNG,
  } as React.CSSProperties;
}

/**
 * THE TEXT'S ROOM (a short screen: a tablet in landscape under a browser's bars, a short window):
 * the art and the text hung beneath it keep clear of what lies along the bottom, gliding there and
 * back. The art rises only as far as it must and shrinks only when rising isn't enough, keeping
 * 24px above it; on a tall screen it needn't, and a lyric hangs under the words instead (below).
 * Made while a song's lyrics show (LYRIC_ROOM,
 * clear of the lyric's two lines) and while the text is larger than the screen's own size
 * (TEXT_ROOM, clear of the progress band, and while the chips are switched off); at the screen's
 * own size without a lyric, the chips on, the art sits where it always has. The text's height is
 * the title's counted lines (sleeveText), the artist and the chips' row (its 50px, gone when both
 * kinds of chip are switched off): at the screen's own size a title that wraps to two lines can still meet a
 * two-line lyric on the shortest screens.
 *
 * Where nothing lies in the way, the art rises by half of what larger words add (TEXT_GROWTH: a
 * title line and the artist, nothing at the screen's own size or below), and settles by half the
 * chips' row when it is gone (CHIPS_GONE), so the art, its words and its chips stay centered as
 * they are at the screen's own size with the chips on: its usual 7vmin, plus the one, less the
 * other.
 *
 * The lyric's room (LYRIC_H) is its band above the progress bar, 64px up, and its counted lines
 * (sleeveText). Counting one, the room keeps 8px more above it, so the lyric sits under the chips
 * about as far as the chips sit under the artist.
 *
 * THE LYRIC HUNG UNDER THE WORDS (a tall screen: a large tablet, a computer): where the room has
 * no need to rise, the lyric leaves the band and hangs 16px under the chips' row, its lines kept as
 * counted, and the art rises by half of what it hangs (LYRIC_HUNG), so the art, its words and the
 * lyric stay centered together as the art and its words are without one. Its foot (LYRIC_FOOT) is
 * reckoned from the same art and lift, so where the room must rise the lyric is back on its band,
 * 64px up, and between the two it glides with the art. A phone keeps its own (styles.css).
 *
 * It hangs from the words as drawn where they run past the reckoned height: at the screen's own
 * size the room counts one title line, and the chips one row, whatever is drawn, and a long title
 * on two lines (or three), or the chips on two rows on a narrow upright screen, would meet the
 * lyric. The foot alone steps down for them, the art staying where the room has it (a short
 * screen's lyric on its band as before).
 */
const TEXT_H = `(40px + 50px * var(--sleeve-chips, 1) + 1.25 * var(--sleeve-title-lines, 1) * ${TITLE_SIZE} + 1.25 * ${ARTIST_SIZE})`;
const CHIPS_GONE = "(50px * (1 - var(--sleeve-chips, 1)))";
/**
 * THE COVER'S ROOM ON A SECOND SCREEN (0.18.0-rc.5, styles.css): a tablet's, a computer's or a
 * TV's cover as large as the screen leaves it, and this is what the words under it take: as drawn
 * (a title on one line, or on two where it wraps; the chips on one row or two), as reckoned until
 * they are measured. A title that wraps makes the cover give way for that song alone.
 */
const WORDS_ROOM = `max(${TEXT_H}, var(--sleeve-words-drawn, 0px))`;
const TEXT_GROWTH = `(1.25 * (${TITLE_SIZE} + ${ARTIST_SIZE}) * max(0, 1 - 1 / var(--sleeve-text, 1)))`;
const LYRIC_H = `(64px + 1.375 * var(--sleeve-lyric-lines, 2) * ${LYRIC_SIZE} + (2 - var(--sleeve-lyric-lines, 2)) * 8px)`;
/** What the lyric hangs under the words: its lines as counted and the 16px above them (the
 *  lyric's room less the band's 64px, plus 16px), and on a second screen the air a larger
 *  one gives it (styles.css --lyric-air, the same again under it). */
const LYRIC_HUNG = `(${LYRIC_H} - 48px + var(--lyric-air, 0px))`;
/** The progress band along the bottom (the waveform's 40px; the plain line is thinner). */
const FOOT_H = "40px";
/** The art the room leaves over what lies below the words: 46vmin, or less where the screen is
 *  too short for it, 120px at least. */
const artOver = (below: string): string =>
  `min(46vmin, max(120px, calc(100dvh - ${TEXT_H} - ${below} - 40px)))`;
/** Where the art rises to with what hangs under the words, before the screen's foot pushes it. */
const riseOver = (hung: string): string =>
  `(7vmin + (${TEXT_GROWTH} - ${CHIPS_GONE} + ${hung}) / 2)`;
function textRoom(below: string, hung: string): React.CSSProperties {
  return {
    "--display-art": artOver(below),
    "--display-lift": `max(calc${riseOver(hung)}, calc(var(--display-art) / 2 + ${TEXT_H} + ${below} + 16px - 50dvh))`,
  } as React.CSSProperties;
}
const LYRIC_ROOM = textRoom(LYRIC_H, LYRIC_HUNG);
const TEXT_ROOM = textRoom(FOOT_H, "0px");
/** The lyric's foot, read off the lyric's room: the screen's middle, less the art's lower half
 *  and its words (as reckoned, or as drawn where they run past it), and what the lyric hangs
 *  under them (64px where the room had to rise). */
const LYRIC_FOOT = {
  ...LYRIC_ROOM,
  "--display-lyric-foot": `max(4rem, calc(50dvh + var(--display-lift) - var(--display-art) / 2 - max(${TEXT_H}, var(--sleeve-words-drawn, 0px)) - ${LYRIC_HUNG}))`,
} as React.CSSProperties;

/**
 * The current synced line, floating above the progress bar. Absolutely
 * positioned and pointer-transparent: it never nudges the centered art/text
 * column, whatever it does. Dim ♪ through LRC gaps/intros (same as the
 * Now Playing inline line); renders nothing without synced lyrics.
 */
function DisplayLyric({
  onLyrics,
  onWraps,
  roomMade,
}: {
  /** What the song has, once its lookup answers: synced lyrics or not (Display's room follows). */
  onLyrics(has: boolean): void;
  /** Whether any of the song's lines runs to two at this size and width (Display's room counts). */
  onWraps(wraps: boolean): void;
  /** Display has made the lyric's room: the line shows only then, once the art has risen. */
  roomMade: boolean;
}): React.JSX.Element | null {
  const { synced, currentIndex, status } = useLyrics();
  // a lookup under way says nothing: the room stays as the last track had it
  const has = status === "loading" ? null : !!synced?.length;
  useEffect(() => {
    if (has != null) onLyrics(has);
  }, [has, onLyrics]);
  // gone (a station, the switch off, a scene drawing its own), no room is kept for it
  useEffect(() => () => onLyrics(false), [onLyrics]);
  // each of the song's lines set in a hidden twin of the line, as wide as it: once the lines come,
  // once the fonts have, and when the line's width or size changes (the screen, the text size),
  // not at every line sung; a lookup under way keeps the last song's answer, as the room does
  const [textEl, setTextEl] = useState<HTMLDivElement | null>(null);
  const [twinEl, setTwinEl] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!textEl || !twinEl || !synced?.length || typeof ResizeObserver === "undefined") return;
    let live = true;
    let measured = "";
    const measure = (again = false): void => {
      const box = `${textEl.clientWidth} ${getComputedStyle(textEl).fontSize}`;
      if (!live || (box === measured && !again)) return;
      measured = box;
      twinEl.style.width = `${textEl.clientWidth}px`;
      const oneLine = 1.5 * parseFloat(getComputedStyle(twinEl).lineHeight);
      onWraps(
        synced.some((l) => {
          twinEl.textContent = l.text;
          return twinEl.offsetHeight > oneLine;
        }),
      );
      twinEl.textContent = "";
    };
    measure();
    if ("fonts" in document) void document.fonts.ready.then(() => measure(true));
    const watch = new ResizeObserver(() => measure());
    watch.observe(textEl);
    return () => {
      live = false;
      watch.disconnect();
    };
  }, [textEl, twinEl, synced, onWraps]);
  const line = synced && currentIndex >= 0 ? synced[currentIndex].text : "";
  const { shown, visible } = useFadedText(synced ? line || "♪" : "");
  if (!synced) return null;
  const placeholder = shown === "♪";
  return (
    // its foot always as the lyric's room has it (LYRIC_FOOT): unseen until the room is made, so
    // the line never moves as it comes or goes
    <div
      data-display-lyric
      className="absolute inset-x-0 bottom-[var(--display-lyric-foot,4rem)] px-16 text-center pointer-events-none motion-safe:transition-[bottom] motion-safe:duration-500 ease-out"
      style={LYRIC_FOOT}
    >
      {/* in once the art has risen into the room (its 500ms), out at once */}
      <div
        className={cx(
          "transition-opacity",
          roomMade ? "opacity-100 duration-300 delay-500" : "opacity-0 duration-150",
        )}
      >
        <div
          ref={setTextEl}
          data-display-lyric-text
          style={{ fontSize: LYRIC_SIZE }}
          className={cx(
            "font-display leading-snug line-clamp-2 text-balance transition-opacity duration-200",
            visible ? "opacity-100" : "opacity-0",
            placeholder ? "text-faint" : "text-gold/90",
          )}
        >
          {shown}
        </div>
      </div>
      <div
        ref={setTwinEl}
        aria-hidden
        data-display-lyric-twin
        style={{ fontSize: LYRIC_SIZE }}
        className="font-display leading-snug text-balance invisible absolute left-0 top-0"
      />
    </div>
  );
}

/** The time of day in the user's own clock form ("1:06 AM" here, "01:06" where the day has
 *  24 hours): the bare "01:06" read as an unexplained number. */
function timeNow(): string {
  return fmtClock(Date.now());
}
