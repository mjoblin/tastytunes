import { useEffect, useState } from "react";
import {
  Airplay,
  Captions,
  Disc3,
  Heart,
  Activity,
  Library,
  ListMusic,
  Maximize2,
  MicVocal,
  MoreHorizontal,
  RadioTower,
  Sparkles,
  X,
  BookOpen,
} from "lucide-react";
import { useStore } from "@/store";
import { blindSourceId } from "@shared/smoip";
import { screenIcon } from "@/lib/screens";
import { switchGlass, switchLook } from "@/lib/switchLook";
import { useSidePanelClickAway } from "@/components/chrome/Overlay";
import { cx, deriveNowPlaying, fmtDuration, queuePlace } from "@/lib/format";
import { playingQueueEntry } from "@shared/playingEntry";
import { fromQueueItem } from "@/lib/mediaRef";
import { NameLink } from "@/components/media/NameLine";
import { RowMenu } from "@/components/media/RowMenu";
import { playingSongItems, playingSongOf, trackMenuItems } from "@/lib/mediaMenus";
import { openRefInLibrary, saveRefToPreset } from "@/lib/mediaActions";
import { openArtist } from "@/lib/openArtist";
import { PresetPicker } from "@/components/library/LibraryMenus";
import { useSettledSnapshot } from "@/hooks/useSettledSnapshot";
import { HEART_UNTOLD, useNowPlayingHeart } from "@/hooks/useNowPlayingHeart";
import { useDecodedArt } from "@/hooks/useDecodedArt";
import { AddToPlaylistPanel } from "@/components/overlays/AddToPlaylistPanel";
import { SignalLamp } from "@/components/device/SignalLamp";
import { Key } from "@/components/chrome/KeyCaps";
import { TipLine } from "@/components/playback/TipLine";
import { ArtImage } from "@/components/media/ArtImage";
import { playingQuery, useBestArt } from "@/lib/bestArt";
import { quietPlace, useRadioCover } from "@/lib/radioCover";
import { useFadePresence } from "@/hooks/useFadePresence";
import { LyricsPanel } from "@/components/overlays/LyricsPanel";
import { LyricLine } from "@/components/playback/LyricLine";
import { EmptyActions, EmptyState } from "@/components/chrome/EmptyState";
import { StreamPanel } from "@/components/overlays/StreamPanel";
import { NowPlayingWaveform, PlayingDrChip } from "@/components/media/Waveform";
import { usePlayingAnalysis } from "@/components/media/waveformAnalysis";
import { SceneCanvas } from "@/components/display/SceneCanvas";
import { ScenePicker } from "@/components/display/ScenePicker";
import { useSceneFeed } from "@/components/display/feed";
import { isAbstract, sceneDef, sceneNeeds } from "@/components/display/scenes";
import { SCENE_ABSENT_MS, sceneIdleLine, useSceneLive } from "@/components/display/useSceneLive";
import { useShuffledScene } from "@/components/display/useShuffledScene";
import { useArtSize } from "@/hooks/useArtSize";
import { CornerResizeHandle } from "@/components/controls/CornerResizeHandle";
import type { SceneId } from "@/components/display/scenes/types";
import { FACT_SEP } from "@/lib/mediaFacts";
import { useQueueSourceActive } from "@/hooks/useQueueSourceActive";
import { onScreenKey } from "@/lib/keyboardOwner";
import { menuAt } from "@/lib/menuAt";

const ALIGN_H = { left: "justify-start", center: "justify-center", right: "justify-end" } as const;
const ALIGN_V = { top: "items-start", center: "items-center", bottom: "items-end" } as const;

export function NowPlayingScreen(): React.JSX.Element {
  const playState = useStore((s) => s.playState);
  const saveSettings = useStore((s) => s.saveSettings);
  const nowPlaying = useStore((s) => s.nowPlaying);
  const queueSourceActive = useQueueSourceActive();
  const queue = useStore((s) => s.queue);
  const zoneState = useStore((s) => s.zoneState);
  const effectivePlayId = useStore((s) => s.effectivePlayId);
  const displayMode = useStore((s) => s.displayMode);
  const setScreen = useStore((s) => s.setScreen);
  // THE WAY TO DISPLAY MODE, SAID ONCE (0.10.0, the first five minutes): once a track the
  // scenes can draw is playing, a line under the details names the key, until it is
  // dismissed or Display mode is opened
  const displayHintSeen = useStore((s) => s.settings.displayHintSeen);
  const hintAnalysis = usePlayingAnalysis(!displayHintSeen);
  const showDisplayHint =
    !displayHintSeen && !displayMode && hintAnalysis != null && hintAnalysis !== "loading";
  useEffect(() => {
    if (displayMode && !displayHintSeen) void saveSettings({ displayHintSeen: true });
  }, [displayMode, displayHintSeen, saveSettings]);
  const setDisplayMode = useStore((s) => s.setDisplayMode);
  const lyricsOpen = useStore((s) => s.lyricsOpen);
  const setLyricsOpen = useStore((s) => s.setLyricsOpen);
  const streamOpen = useStore((s) => s.streamOpen);
  const setStreamOpen = useStore((s) => s.setStreamOpen);
  const openLinerNotes = useStore((s) => s.openLinerNotes);
  const {
    nowPlayingAlignH,
    nowPlayingAlignV,
    lyrics: lyricsEnabled,
    lyricsLine,
    nowPlayingScene,
    nowPlayingSceneWords,
  } = useStore((s) => s.settings);
  const meta = deriveNowPlaying(playState, nowPlaying);
  // THE TILE'S SCENE (2026-09-12): the hero's art box shows a display-mode
  // scene, chosen from display mode's own picker off a chip on the tile, and
  // remembered apart from the fullscreen view's choice.
  // Sleeve is the art and the default, so the screen looks as it always did
  // until asked. A scene only runs while the playing track has an analysis to
  // drive it (a scene fed nothing drifts on sines, which reads as fake beside
  // real controls) and never for radio: the art stands in. The tile is `mini`
  // (pixel ratio 1, no cathode finish), the feed its own.
  const { shuffled: tileShuffled, active: tileActive } = useShuffledScene(nowPlayingScene, meta);
  const [scenesOpen, setScenesOpen] = useState(false);
  // the picker opens at once and fades out at the house beat (useFadePresence, the
  // modals' and the panels' 140 ms), taking no clicks while it is leaving; a fade IN hid
  // its heavy mount behind zero opacity and read as a delay
  const pickerFade = useFadePresence(scenesOpen, { enter: false });
  // a station too since 0.10.0: Hi-Fi and Turntable draw for any source
  const chipOn = meta.title != null;
  const tileStage: SceneId | null = chipOn && isAbstract(tileActive) ? tileActive : null;
  const tileNeeds = tileStage ? sceneNeeds(tileStage) : "analysis";
  // the tile draws the Gallery's sleeve alone, from the deck: it gathers none of its material
  // (the record, the scans, the artist's notes and photo, their albums), which it never draws
  const sceneFeed = useSceneFeed(tileStage != null || scenesOpen, false);
  const sceneAnalysis = usePlayingAnalysis(tileStage != null && tileNeeds === "analysis");
  // THE GATE HOLDS ACROSS A TRACK CHANGE: on a skip the playing track's identity is resolved
  // again and the analysis hook passes through absent, then loading, before the new record
  // arrives; a gate that read those literally dropped the tile to the art for that moment
  // on every skip. A record turns the scene
  // on at once; absence turns it off only once it has stayed absent for a beat, longer than
  // the hand-off, so the pass-through never shows and the canvas is never torn down for it
  const [sceneReady, setSceneReady] = useState(false);
  useEffect(() => {
    if (sceneAnalysis === "loading") return;
    if (sceneAnalysis != null) {
      setSceneReady(true);
      return;
    }
    const t = setTimeout(() => setSceneReady(false), SCENE_ABSENT_MS);
    return () => clearTimeout(t);
  }, [sceneAnalysis]);
  // the chip's tip says why the art stands in for the chosen scene (2026-09-15)
  const { live: tileLive, idle: tileIdle } = useSceneLive(tileStage != null, tileNeeds);
  // a deck scene needs only that something is loaded; the rest hold across a skip (above)
  const sceneOn = tileStage != null && (tileNeeds === "any" ? tileLive : sceneReady);
  // THE WORDS ARE THE TILE'S OWN CALL (lyrics matter too much for a switch hidden
  // in the picker): a toggle on the tile, bottom left, the mirror of
  // the header's lyric-line toggle. A scene that is its words (Type, Terminal) draws them
  // regardless and the toggle is disabled there
  const tileDef = tileStage ? sceneDef(tileStage) : null;
  const wordsForced = tileDef?.essentialWords === true;
  const tileIdleLine =
    tileDef && !tileLive && tileIdle ? sceneIdleLine(tileDef.label, tileIdle) : null;
  const tileWords = wordsForced || nowPlayingSceneWords;
  // Escape closes the picker, as does a press anywhere but the picker or its
  // chip: the app's chrome included, which a catcher inside this screen
  // could not reach (the nav and the controls)
  useEffect(() => {
    if (!scenesOpen) return;
    const offKey = onScreenKey((e) => {
      if (e.key !== "Escape") return;
      // this Escape is the picker's, not the keyboard's release (hooks/useShortcuts)
      e.preventDefault();
      setScenesOpen(false);
    });
    const onDown = (e: PointerEvent): void => {
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest("[data-display-scenes],[data-now-playing-scene-chip]")) return;
      setScenesOpen(false);
    };
    window.addEventListener("pointerdown", onDown);
    return () => {
      offKey();
      window.removeEventListener("pointerdown", onDown);
    };
  }, [scenesOpen]);
  // NAMES NAVIGATE (2026-09-02, the rule reaches Now Playing): for a LIBRARY
  // track — the media player source, a queue entry resolving through the
  // settled playing id — the artist and album lines are links. Identity is
  // the QUEUE ENTRY's (the readout is the file tags, which renaming servers
  // and a lying pointer can both disagree with); the text shown stays the
  // settled snapshot's. Display mode keeps the hero quiet; radio, AirPlay and
  // the other sources show plain text.
  const playingEntry = playingQueueEntry(queue, playState, effectivePlayId);
  const linkable = !displayMode && !meta.isRadio && playingEntry != null && queueSourceActive;
  const entryRef = linkable && playingEntry ? fromQueueItem(playingEntry) : null;
  // a song from outside the library (radio, AirPlay, a streaming service, a CD) has a menu too,
  // with only the verbs that need no library (its YouTube search, the search pivot)
  const otherSong = !displayMode && !entryRef ? playingSongOf(meta) : null;
  const hasArtMenu = entryRef != null || otherSong != null;
  const entryArtist = linkable ? (playingEntry?.metadata?.artist ?? null) : null;

  // Title/artist/album/badges render from a SETTLED snapshot and fade as one
  // group on track change (same idea as display mode): fade out, wait for the
  // metadata to settle, then adopt + fade the new track in — so the gap never
  // flashes intermediate/empty states. The album art crossfades independently.
  //
  // The signature is the TRACK'S IDENTITY only. Badges ride along in the
  // snapshot (they swap with the group) but must never drive the settle: the
  // bitrate badge can tick on its own, and a signature that ticks re-arms the
  // timer forever — which held the whole block at opacity 0 for as long as the
  // ticking lasted. Queue position is deliberately NOT snapshotted: it moves
  // for reasons that have nothing to do with the track (adding, removing or
  // reordering the queue), so it renders live and merely fades with the group.
  const liveTrackSig = `${meta.title ?? ""}␟${meta.subtitle ?? ""}␟${meta.album ?? ""}`;
  const { shown: shownTrack, visible: trackVisible } = useSettledSnapshot(liveTrackSig, () => ({
    sig: liveTrackSig,
    title: meta.title,
    subtitle: meta.subtitle,
    album: meta.album,
    badges: meta.badges,
  }));
  // Right placement mirrors the pair: art anchors the right edge, text grows leftward.
  const mirrored = nowPlayingAlignH === "right";
  // THE ART'S SIZE IS DRAGGED (2026-09-12): a grip in the box's outer bottom corner, the
  // size a share of the room, remembered (hooks/useArtSize); the chips sit in the top
  // corners so the grip has the bottom one to itself
  const art = useArtSize(mirrored);

  // Lyrics need real track metadata — hidden for radio and title-only sources.
  const lyricsAvailable = lyricsEnabled && !!meta.track?.artist;
  // The About drawer opens for EVERY source — its Stream tab is device truth
  // and needs only something loaded; the MB tabs gate themselves inside.
  const aboutAvailable =
    (meta.title != null && meta.title !== "") || playState?.metadata?.station != null;

  // The heart: content-only favoriting of whatever is playing. Shared with the
  // tray panel — the track/station/last-station asymmetry lives in the hook.
  const md = playState?.metadata;
  const {
    active: heartActive,
    available: heartAvailable,
    told: heartTold,
    toggle: toggleHeart,
  } = useNowPlayingHeart();

  const toggleLyricLine = async (): Promise<void> => {
    await saveSettings({ lyricsLine: !lyricsLine });
  };

  const sourceName = nowPlaying?.source?.name ?? null;
  const state = playState?.state;
  // The tile renders the last DECODED cover (see useDecodedArt) — a hard swap
  // between two real images, never a swap to an empty box mid-download.
  // the best art for the hero: the server's unless it is small and the file
  // carries a bigger picture (lib/bestArt), read for local media only; every
  // titled track keeps its query so a DEAD streamer URL (an AirPlay cover's,
  // 2026-09-06) can fall back to the log's own copy
  const heroQuery = playingQuery(meta);
  // and on the radio, the song's own cover over the station's logo (lib/radioCover)
  const heroArt = useRadioCover(meta, useBestArt(meta.artUrl, heroQuery, queueSourceActive));
  const { art: tileArt } = useDecodedArt(heroArt);
  // Live, not snapshotted — the queue moves independently of the track. But while a track change
  // is under way (the group fading out on the old track, or not yet back) the place holds with
  // the title above it: live, it named the next track's place under the last track's title.
  const place = queuePlace(playState, nowPlaying);
  // The streamer names the next place before the next title, buffering in between, so a place that
  // comes while it does waits for the title too.
  const placeSettled =
    trackVisible &&
    liveTrackSig === shownTrack.sig &&
    state !== "buffering" &&
    state !== "connecting";
  const placeIndex = place?.index ?? null;
  const placeLength = place?.length ?? null;
  const [heldPlace, setHeldPlace] = useState(place);
  useEffect(() => {
    if (!placeSettled) return;
    setHeldPlace(
      placeIndex == null || placeLength == null ? null : { index: placeIndex, length: placeLength },
    );
  }, [placeSettled, placeIndex, placeLength]);
  const shownPlace = placeSettled ? place : heldPlace;

  // Only surface "buffering" once it has persisted a beat — brief buffers on a
  // seek or track change shouldn't flash a label. Other states show at once.
  //
  // 800ms, not 2s: long enough to swallow seek and
  // track-change blips, short enough that a genuinely slow radio start gets
  // named while you're still wondering. The playback bar's `busy` LED stays
  // INSTANT on purpose — the two do different jobs. The LED says "something is
  // happening", which is ambient and belongs immediately; the label NAMES a
  // state, which is a statement and earns a threshold.
  const [bufferingSettled, setBufferingSettled] = useState(false);
  useEffect(() => {
    if (state !== "buffering") {
      setBufferingSettled(false);
      return;
    }
    const t = setTimeout(() => setBufferingSettled(true), 800);
    return () => clearTimeout(t);
  }, [state]);

  // Adding what's playing is the other half of "add from wherever you see
  // music". Tracks only — a radio stream can't hold a position in an ordered
  // list, so the art's menu simply doesn't offer it for one (the header's own
  // button left in 0.18.0: rarely used, and the art's ⋯ holds it).
  const [playlistAt, setPlaylistAt] = useState<{ x: number; y: number } | null>(null);
  const [presetAt, setPresetAt] = useState<{ x: number; y: number } | null>(null);
  // THE ART'S ⋯ (0.12.0-rc.3: the Queue offered Open in Library and Go to album for the
  // playing track, Now Playing only through its name links): the Queue's own track menu for the
  // playing entry, from a ⋯ on the art that shows under the cursor or from a right-click there.
  const [artMenu, setArtMenu] = useState<{ x: number; y: number } | null>(null);
  const playlistAvailable = meta.track != null;
  // THE HEADER'S ICONS HOLD STILL THROUGH A TRACK CHANGE (0.18.0): each shows while what it acts
  // on is there (a title for Liner Notes, an artist too for the heart and the lyrics), and a change can pass a frame whose title has moved on before its artist, so the
  // row emptied and refilled. As the queue place does, the set holds as last settled until the new
  // track settles; a source that truly has none (a station, a CD) settles without them.
  // Liner Notes follows whatever has a title, a station's song too (its notes look for
  // themselves), but not a wired input, whose title is its own name (format.ts input)
  const linerAvailable = meta.title != null && meta.title !== "" && !meta.input;
  const liveIcons = {
    heart: heartAvailable,
    liner: linerAvailable,
    lyrics: lyricsAvailable,
    about: aboutAvailable,
  };
  const [heldIcons, setHeldIcons] = useState(liveIcons);
  useEffect(() => {
    if (!placeSettled) return;
    setHeldIcons({
      heart: heartAvailable,
      liner: linerAvailable,
      lyrics: lyricsAvailable,
      about: aboutAvailable,
    });
  }, [placeSettled, heartAvailable, linerAvailable, lyricsAvailable, aboutAvailable]);
  const icons = placeSettled ? liveIcons : heldIcons;
  // AN OPEN PANEL IS ONE THAT IS DRAWN: a source it has nothing for (a station, with the lyrics
  // open) takes the panel away, and one held as open without being there hid every button above,
  // with no ✕ to press. By the icons' own set, so it stays through a track change; it is back with
  // the next song that has it
  const lyricsShown = lyricsOpen && lyricsEnabled && icons.lyrics;
  const streamShown = streamOpen && icons.about;
  // Quick fade on open/close — see useFadePresence for why 140ms.
  const lyricsFade = useFadePresence(lyricsShown);
  const streamFade = useFadePresence(streamShown);

  const empty = !meta.title && !meta.subtitle;
  /** Every header button hides on this pair; naming it once also stopped the two
   *  lyrics buttons from spelling the same condition in two different orders. */
  const drawersClosed = !lyricsShown && !streamShown;
  // a click on the empty area closes the open panel (Overlay's useSidePanelClickAway)
  const clickAway = useSidePanelClickAway(!drawersClosed, () => {
    setLyricsOpen(false);
    setStreamOpen(false);
  });

  // Titleless top band: preserves the header's vertical rhythm (and houses the
  // display-mode button) so the art/text sit where they did with a title.
  const header = (
    // relative z-20 keeps the header's buttons clickable above the drawers
    // (z-10) — but pointer-events-none on the strip itself, restored per
    // button, so the empty band never eats the drawer ✕ beneath it. Window
    // dragging is unaffected: app-region is a native hit-test, not CSS.
    <header className="drag-region relative z-20 pointer-events-none flex items-center justify-end gap-2.5 px-8 pt-8 pb-4 min-h-[83px]">
      {/* TWO QUIET WELLS AND THE CORNER (0.18.0; three groups told apart by gaps alone
          before, which across seven icons read as one long row). The first well holds the
          SWITCHES, the two that light when on (the heart, the lyric line under the title);
          the second the OPENERS, the three that open something about the music (Liner
          Notes, then the lyrics and the stream in side panels; the book first, beside the
          heart, as it follows the heart on the album and artist pages). Full-screen display
          mode stands alone and bare at the corner, where a close button stands on the other
          screens. A well is a faint fill with no outline (bg-veil), quieter than the album
          verbs' pill: a strip meant to sit quietly over album art, which a rule between the
          groups would have outshouted; a well with none of its buttons left goes with them.
          The header's Add to playlist left (rarely used; the art's ⋯ holds it).
          A well's 2px rim is taken back by -my-0.5: the header keeps its 83px whether
          its buttons show or a drawer has hidden them (with the rim counted, the screen
          under it rose a pixel as a drawer opened).
          While a drawer is open the header goes quiet entirely — the panel's
          own ✕, Escape, or a click on the screen's empty area closes it
          (Overlay's useSidePanelClickAway, 0.17.0). */}
      {drawersClosed && (icons.heart || icons.lyrics) && (
        <div
          data-np-group="switches"
          className="flex items-center rounded-full bg-veil p-0.5 -my-0.5"
        >
          {icons.heart && (
            <button
              onClick={toggleHeart}
              data-tip={heartActive ? "Remove from favorites" : "Add to favorites"}
              aria-label={heartActive ? "Remove from favorites" : "Add to favorites"}
              data-np-heart={heartActive ? "on" : "off"}
              aria-pressed={heartActive}
              className={cx(
                "pointer-events-auto tip-bottom tip-end p-2 rounded-full hover:bg-veil2 motion-safe:active:scale-90 transition-all",
                heartActive ? "text-accent hover:text-ink" : "text-faint hover:text-ink",
                !heartTold && HEART_UNTOLD,
              )}
            >
              <Heart size={16} fill={heartActive ? "currentColor" : "none"} />
            </button>
          )}
          {icons.lyrics && (
            <button
              onClick={() => void toggleLyricLine()}
              data-tip={lyricsLine ? "Hide current lyric line" : "Show current lyric line"}
              aria-label="Current lyric line"
              aria-pressed={lyricsLine}
              className={cx(
                "pointer-events-auto tip-bottom tip-end p-2 rounded-full motion-safe:active:scale-90 transition-all",
                switchLook(lyricsLine, "faint"),
              )}
            >
              <Captions size={16} />
            </button>
          )}
        </div>
      )}
      {drawersClosed && (icons.liner || icons.lyrics || icons.about) && (
        <div
          data-np-group="openers"
          className="flex items-center rounded-full bg-veil p-0.5 -my-0.5"
        >
          {icons.liner && (
            // THE WAY TO LINER NOTES (0.18.0): the book the album and artist pages carry, opening
            // Liner Notes following the music
            <button
              onClick={() => openLinerNotes(null)}
              data-tip="Open in Liner Notes"
              aria-label="Open in Liner Notes"
              data-np-liner
              className="pointer-events-auto tip-bottom tip-end p-2 rounded-full text-faint hover:text-ink hover:bg-veil2 motion-safe:active:scale-90 transition-all"
            >
              <BookOpen size={16} />
            </button>
          )}
          {icons.lyrics && (
            <button
              onClick={() => setLyricsOpen(true)}
              data-tip="Lyrics"
              aria-label="Lyrics"
              className="pointer-events-auto tip-bottom tip-end p-2 rounded-full text-faint hover:text-ink hover:bg-veil2 motion-safe:active:scale-90 transition-all"
            >
              <MicVocal size={16} />
            </button>
          )}
          {icons.about && (
            // THE STREAM DRAWER (0.18.0): what the streamer is playing, its pulse; the notes it once
            // held are the Liner Notes screen's, which the book opens
            <button
              onClick={() => setStreamOpen(true)}
              data-tip="Stream"
              aria-label="Stream"
              className="pointer-events-auto tip-bottom tip-end p-2 rounded-full text-faint hover:text-ink hover:bg-veil2 motion-safe:active:scale-90 transition-all"
            >
              <Activity size={16} />
            </button>
          )}
        </div>
      )}
      {drawersClosed && (
        <button
          onClick={() => setDisplayMode(true)}
          data-tip="Full-screen display mode (F)"
          aria-label="Full-screen display mode (F)"
          className="pointer-events-auto tip-bottom tip-end p-2 rounded-full text-faint hover:text-ink hover:bg-veil2 motion-safe:active:scale-90 transition-all"
        >
          <Maximize2 size={16} />
        </button>
      )}
    </header>
  );

  if (empty) {
    // A SOURCE PLAYING BLIND (2026-09-16, live): the streamer can report an AirPlay session
    // as playing with no title, artist, art or position for its whole length (a session
    // restarted from the source app). "Nothing playing" and an offer to resume something
    // else would be wrong under a transport that shows play: the face names the source and
    // says the streamer is not reporting the track (and no more: a pause and resume from
    // the source app did not bring the details back on 2026-09-16; a power cycle of the
    // unit did). A stopped or paused blank is still nothing playing.
    const sourceId = blindSourceId(playState, zoneState, nowPlaying);
    if (sourceId) {
      return (
        <div className="h-full flex flex-col">
          {header}
          {/* the marker fills the pane as Nothing playing's column does, or the face sits at
              the top with no height to center in */}
          <div data-source-blind={sourceId} className="flex-1 flex flex-col">
            <EmptyState
              icon={sourceId === "AIRPLAY" ? Airplay : Disc3}
              title={nowPlaying?.source?.name ?? "Playing"}
              caption="The streamer isn't reporting the current track."
            />
          </div>
        </div>
      );
    }
    return (
      <div className="h-full flex flex-col">
        {header}
        <EmptyState
          icon={Disc3}
          title="Nothing playing"
          caption="Play something from the Library, a preset or the radio, or cast to the streamer from another app."
        >
          {/* the way on from here (0.10.0, the first five minutes) */}
          <EmptyActions
            actions={[
              {
                label: "Library",
                icon: Library,
                keyHint: "I",
                onClick: () => setScreen("library"),
              },
              {
                label: "Presets",
                icon: screenIcon("presets"),
                keyHint: "P",
                onClick: () => setScreen("presets"),
              },
              { label: "Radio", icon: RadioTower, keyHint: "R", onClick: () => setScreen("radio") },
              ...((queue?.items?.length ?? 0) > 0
                ? [
                    {
                      label: "Queue",
                      icon: ListMusic,
                      keyHint: "Q",
                      onClick: () => setScreen("queue"),
                    },
                  ]
                : []),
            ]}
          />
        </EmptyState>
        {/* a tip at the foot, apart from the face's own words (playback/TipLine) */}
        <div data-tip-foot className="shrink-0 flex justify-center px-8 pb-6">
          <TipLine />
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full overflow-hidden flex flex-col" {...clickAway}>
      {pickerFade.mounted && (
        <ScenePicker
          className={cx(pickerFade.faded, !scenesOpen && "pointer-events-none")}
          feed={sceneFeed}
          current={nowPlayingScene}
          shuffled={tileShuffled}
          art={tileArt ?? null}
          host="tile"
          // the pick applies and the picker stays, as in display mode: the tile shows the
          // scene live and the settings under the tiles switch to it, to tune while looking
          onPick={(id) => void saveSettings({ nowPlayingScene: id })}
        />
      )}
      {/* ambient art backdrop is rendered app-wide by AmbientBackdrop in App */}
      {header}

      {artMenu && entryRef && (
        <RowMenu
          title={meta.title ?? "Track"}
          at={artMenu}
          onClose={() => setArtMenu(null)}
          items={trackMenuItems(entryRef, {
            openInLibrary: () => void openRefInLibrary(entryRef),
            goToArtist: entryArtist ? () => void openArtist(entryArtist) : undefined,
            // the playing track's notes, following the music as the header's book opens them
            linerNotes: () => openLinerNotes(null),
            // a preset of the playing track, as every other track menu offers (0.18.0)
            saveToPreset: () => setPresetAt(artMenu),
            addToPlaylist: playlistAvailable ? () => setPlaylistAt(artMenu) : undefined,
          })}
        />
      )}
      {artMenu && otherSong && (
        <RowMenu
          title={otherSong.title}
          at={artMenu}
          onClose={() => setArtMenu(null)}
          items={playingSongItems(otherSong)}
        />
      )}
      {presetAt && entryRef && (
        <PresetPicker
          picker={{ node: { title: entryRef.title }, ...presetAt }}
          onClose={() => setPresetAt(null)}
          onSave={async (slot, name) => {
            await saveRefToPreset(entryRef, slot, name);
            setPresetAt(null);
          }}
        />
      )}
      {playlistAt && (
        <AddToPlaylistPanel
          label={meta.title ?? "this track"}
          at={playlistAt}
          onClose={() => setPlaylistAt(null)}
          resolve={() =>
            Promise.resolve([
              {
                title: meta.title ?? "",
                artist: meta.subtitle ?? null,
                album: meta.album ?? null,
                artUrl: meta.artUrl ?? null,
                // play_state carries no library ids — content IS the identity,
                // and activation resolves it fresh against whatever server has it
                serverUdn: null,
                serverName: null,
                objectId: null,
                durationSecs: md?.duration ?? null,
              },
            ])
          }
        />
      )}
      {lyricsFade.mounted && <LyricsPanel className={lyricsFade.faded} />}
      {streamFade.mounted && <StreamPanel className={streamFade.faded} />}

      {/* fixed alignment (settings-chosen) so the layout doesn't shift as track lengths change.
          The art+text pair is one inner unit: text always tops-out level with the art
          (items-start), and right placement mirrors the pair so the art anchors the right
          edge while text grows leftward. */}
      <div
        ref={art.attachHero}
        className={cx(
          "relative flex-1 min-h-0 flex px-8 pb-10",
          ALIGN_H[nowPlayingAlignH],
          ALIGN_V[nowPlayingAlignV],
        )}
      >
        <div className={cx("flex gap-8 items-start min-w-0", mirrored && "flex-row-reverse")}>
          <div className="shrink-0">
            {/* three width tiers by default — compact windows get genuinely small art
              (260) instead of the old two-step 340/400 — or the dragged size */}
            {/* Art swaps straight over on a track change — no crossfade here (the
              text settling and the art dissolving at the
              same time read as mushy). Display mode keeps its crossfade. The
              swap is off the DECODED url, so the tile goes cover-to-cover
              rather than emptying while a slow remote fetch finishes. */}
            {/* the chips sit on the box, not in the scene's clipped corner box, so their
                tips are not cut off; they are the app's glass over content (translucent
                panel over a backdrop blur, as the toasts and the playback bar), so the art
                or the scene shows through them frosted */}
            <div
              data-now-playing-scene={sceneOn ? tileStage : undefined}
              data-now-playing-art-size={art.size}
              className="group relative"
              style={{ width: art.size, height: art.size }}
              onContextMenu={(e) => {
                if (!hasArtMenu) return;
                e.preventDefault();
                setArtMenu(menuAt(e));
              }}
            >
              {sceneOn && tileStage ? (
                <div className="scene-float absolute inset-0 rounded-2xl overflow-hidden bg-raised art-glow">
                  <SceneCanvas
                    scene={tileStage}
                    feed={sceneFeed}
                    mini
                    words={tileWords}
                    className="absolute inset-0"
                  />
                </div>
              ) : (
                <ArtImage
                  src={tileArt}
                  className="w-full h-full object-cover rounded-2xl art-glow"
                  fallback={
                    // an empty place while a station's song's first cover comes (lib/radioCover)
                    <div
                      className={cx(
                        "w-full h-full rounded-2xl bg-raised ring-1 ring-edge flex items-center justify-center",
                        quietPlace(meta) && "opacity-0",
                      )}
                    >
                      {meta.isRadio ? (
                        <RadioTower size={72} strokeWidth={1} className="text-faint" />
                      ) : (
                        <Disc3 size={72} strokeWidth={1} className="text-faint" />
                      )}
                    </div>
                  }
                />
              )}
              {sceneOn && lyricsAvailable && tileDef && (
                <button
                  onClick={() => void saveSettings({ nowPlayingSceneWords: !nowPlayingSceneWords })}
                  disabled={wordsForced}
                  aria-label="Lyrics in the scene"
                  aria-pressed={tileWords}
                  data-tip={
                    wordsForced
                      ? `The ${tileDef.label.toLowerCase()} always shows the lyrics`
                      : tileWords
                        ? "Hide lyrics in the scene"
                        : "Show lyrics in the scene"
                  }
                  data-now-playing-scene-words
                  className={cx(
                    "tip-bottom tip-start absolute top-2 left-2 p-2 rounded-full backdrop-blur ring-1 transition-all opacity-0 group-hover:opacity-100 group-kbd:opacity-100",
                    switchGlass(tileWords),
                    wordsForced
                      ? "cursor-default disabled:opacity-60"
                      : "hover:text-ink motion-safe:active:scale-90",
                  )}
                >
                  <Captions size={16} />
                </button>
              )}
              {chipOn && (
                <button
                  onClick={() => setScenesOpen((o) => !o)}
                  aria-label="Scene"
                  data-tip={tileIdleLine ?? "Scene"}
                  data-now-playing-scene-chip
                  className={cx(
                    "tip-bottom tip-end absolute top-2 right-2 p-2 rounded-full bg-panel/60 backdrop-blur ring-1 ring-edge transition-all motion-safe:active:scale-90",
                    scenesOpen
                      ? "text-accent opacity-100"
                      : "text-dim hover:text-ink opacity-0 group-hover:opacity-100 group-kbd:opacity-100",
                  )}
                >
                  <Sparkles size={16} />
                </button>
              )}
              {hasArtMenu && (
                <button
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    setArtMenu({ x: r.left, y: r.bottom + 6 });
                  }}
                  aria-label="More actions"
                  data-tip="More actions"
                  data-now-playing-art-menu
                  className={cx(
                    // bottom right, as a card's ⋯ is, at the top chips' 8px inset and in their
                    // glass; the resize grip keeps the corner beyond it, compact
                    "tip-top tip-end absolute bottom-2 right-2 p-2 rounded-full bg-panel/60 backdrop-blur ring-1 ring-edge transition-all motion-safe:active:scale-90",
                    artMenu
                      ? "text-ink opacity-100"
                      : "text-dim hover:text-ink opacity-0 group-hover:opacity-100 group-kbd:opacity-100",
                  )}
                >
                  <MoreHorizontal size={16} />
                </button>
              )}
              <CornerResizeHandle
                corner={mirrored ? "bottom-left" : "bottom-right"}
                compact={hasArtMenu && !mirrored}
                dragging={art.dragging}
                snapped={art.snapped}
                handleProps={art.handleProps}
                label="Resize the album art"
              />
            </div>
            {/* EXPERIMENT (0.7 exploration): the waveform as pure form under
                the art — playhead, no controls, absent when no peaks. */}
            <div ref={art.attachWave} style={{ width: art.size }}>
              <NowPlayingWaveform />
            </div>
          </div>

          {/* a column as tall as the art beside it, so a note can sit at the art's foot */}
          <div
            className={cx(
              "flex min-w-0 max-w-xl flex-col space-y-5 self-stretch",
              mirrored && "text-right",
            )}
          >
            <div className={cx("flex items-center gap-3", mirrored && "justify-end")}>
              {sourceName && <span className="badge">{sourceName}</span>}
              {state && state !== "play" && (state !== "buffering" || bufferingSettled) && (
                <span className={cx("microlabel", state === "pause" ? "text-accent" : "")}>
                  {state === "pause" ? "paused" : state}
                </span>
              )}
            </div>

            <div
              className={cx(
                "space-y-1 transition-opacity duration-300",
                trackVisible ? "opacity-100" : "opacity-0",
              )}
            >
              <h1 className="font-display font-bold text-[clamp(28px,4vw,46px)] leading-[1.08] tracking-tight text-balance">
                {shownTrack.title}
              </h1>
              {shownTrack.subtitle && (
                <div className="font-display text-[23px] leading-tight tracking-tight text-ink/80 truncate">
                  {entryArtist ? (
                    <NameLink
                      kind="artist"
                      name={entryArtist}
                      // display type: a lift to ink and a hairline accent underline set
                      // well below the baseline — the row treatment's underline would
                      // read heavy at this size; nothing at rest
                      className="max-w-full truncate align-bottom hover:text-ink hover:underline decoration-1 decoration-accent/50 underline-offset-[6px]"
                    >
                      {shownTrack.subtitle}
                    </NameLink>
                  ) : (
                    shownTrack.subtitle
                  )}
                </div>
              )}
              {shownTrack.album && !meta.disc && (
                <div className="text-[14px] text-dim truncate">
                  {entryRef ? (
                    <NameLink
                      kind="album"
                      name={shownTrack.album}
                      ref={entryRef}
                      // the same quiet grammar as the artist line, scaled to 14px: a hairline
                      // accent underline at low alpha, a half step up in tone (the ink lift and
                      // an ink underline read too dramatic here)
                      className="max-w-full truncate align-bottom hover:text-ink/80 hover:underline decoration-1 decoration-accent/40 underline-offset-[4px]"
                    >
                      {shownTrack.album}
                    </NameLink>
                  ) : (
                    shownTrack.album
                  )}
                </div>
              )}
            </div>

            {shownTrack.badges.length > 0 && (
              <div
                className={cx(
                  "flex flex-wrap items-center gap-1.5 transition-opacity duration-300",
                  trackVisible ? "opacity-100" : "opacity-0",
                  mirrored && "justify-end",
                )}
              >
                {shownTrack.badges.map((b) => (
                  <span key={b} className="badge">
                    {b}
                  </span>
                ))}
                <PlayingDrChip />
                <SignalLamp className="-my-2" />
              </div>
            )}

            {meta.isRadio && nowPlaying?.display?.line3 && (
              <div className="text-[13px] text-dim">{nowPlaying.display.line3}</div>
            )}

            {/* a stopped disc names its size where a track names its place */}
            {(meta.disc || shownPlace) && (
              <div
                data-np-place
                className={cx(
                  "microlabel transition-opacity duration-300",
                  trackVisible ? "opacity-100" : "opacity-0",
                )}
              >
                {meta.disc
                  ? `${meta.disc.tracks} ${meta.disc.tracks === 1 ? "track" : "tracks"}${FACT_SEP}${fmtDuration(meta.disc.secs)}`
                  : shownPlace && `track ${shownPlace.index + 1} of ${shownPlace.length}`}
              </div>
            )}

            {/* inline lyric flavor — never alongside the full panel; fades with
              the track group so it doesn't pop on a change */}
            {lyricsAvailable && lyricsLine && !lyricsShown && (
              <div
                className={cx(
                  "transition-opacity duration-300",
                  trackVisible ? "opacity-100" : "opacity-0",
                )}
              >
                <LyricLine />
              </div>
            )}
            {/* A NOTE ABOUT THE APP, NOT A LINE OF THE TRACK: the
              column's own label, level with the art's bottom edge (the column stretches to the
              art and the note sinks to its foot), and at least twice the column's rhythm under
              the track's lines when they run longer. Named as the app
              names it everywhere, full-screen display mode; the cross shows on hover and on
              keyboard focus. */}
            {showDisplayHint && (
              <div
                data-display-hint
                className={cx(
                  "group/hint microlabel mt-auto flex items-center gap-2 pt-5 text-faint",
                  mirrored && "justify-end",
                )}
              >
                {/* spaces between the pieces, which the flex row's gap lays out anyway, so the
                  note reads as one sentence aloud ("Press F for…", not "PressFfor…") */}
                <span>Press</span> <Key>F</Key> <span>for full-screen display mode</span>
                <button
                  type="button"
                  aria-label="Dismiss"
                  data-display-hint-dismiss
                  onClick={() => void saveSettings({ displayHintSeen: true })}
                  className="-my-1 shrink-0 rounded p-1 text-faint opacity-0 transition-opacity group-hover/hint:opacity-100 hover:text-ink focus-kbd:opacity-100"
                >
                  <X size={12} />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
