import { useEffect, useState } from "react";
import {
  ArrowRight,
  Disc3,
  Heart,
  Loader2,
  LayoutGrid,
  List,
  Rows2,
  Rows4,
  AppWindow,
  MonitorSpeaker,
  Moon,
  Power,
  RadioTower,
  Shuffle,
  SkipBack,
  SkipForward,
  Unplug,
} from "lucide-react";
import { blindSourceName, isCbusMode, isPreAmpMode } from "@shared/smoip";
import type { ScreenLayout } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { usePlayhead } from "@/hooks/usePlayhead";
import { useMotionPreference } from "@/hooks/useMotionPreference";
import { useTheme } from "@/hooks/useTheme";
import { useDisplayFont } from "@/hooks/useDisplayFont";
import { useDecodedArt } from "@/hooks/useDecodedArt";
import { playingQuery, useBestArt } from "@/lib/bestArt";
import { HEART_UNTOLD, useNowPlayingHeart } from "@/hooks/useNowPlayingHeart";
import { useShortcuts } from "@/hooks/useShortcuts";
import { useWakeHold } from "@/hooks/useWakeHold";
import { useVolumeSlider, useWheelVolume } from "@/components/playback/VolumeCluster";
import { VolumeDial } from "@/components/playback/VolumeDial";
import {
  PlayPauseButton,
  REPEAT_TIP,
  RepeatGlyph,
  TransportIconButton,
  useTransport,
} from "@/components/playback/Transport";
import { useSeekScrub } from "@/hooks/useSeekScrub";
import { Slider } from "@/components/controls/Slider";
import { HeaderChip } from "@/components/chrome/Chrome";
import { ArtImage } from "@/components/media/ArtImage";
import { AmbientArt } from "@/components/media/AmbientArt";
import { SignalLamp } from "@/components/device/SignalLamp";
import { Segmented } from "@/components/controls/Segmented";
import { ScrollOnce } from "@/components/playback/ScrollOnce";
import { LargeQueueConfirm } from "@/components/overlays/LargeQueueConfirm";
import { StreamerList, useStreamerList } from "@/components/device/DeviceSwitcher";
import { PopoverChrome } from "@/hooks/usePopover";
import { POPOVER_CARD } from "@/components/chrome/Overlay";
import {
  PlaylistsTab,
  PresetsTab,
  QueueTab,
  RecentTab,
  type TrayDensity,
  type TrayTab,
} from "@/components/playback/TrayPanelTabs";
import { cx, deriveNowPlaying, fmtTime } from "@/lib/format";
import { FACT_SEP, MONO_SEP } from "@/lib/mediaFacts";
import { CurrentLyric } from "@/components/playback/CurrentLyric";

const TABS: readonly TrayTab[] = ["queue", "presets", "playlists", "recent"];
/** A stored tab from a future (or hand-edited) settings file must not blank the body. */
const coerceTab = (v: string): TrayTab =>
  (TABS as readonly string[]).includes(v) ? (v as TrayTab) : "queue";

/**
 * The tray panel (?tray=1): what's playing, reachable without a window.
 *
 * NOT A SECOND MINI PLAYER, and the difference is the reason both are allowed
 * to exist. The mini is PERSISTENT and PLACED — you position it once and leave
 * it sitting over your work. The panel is TRANSIENT and ANCHORED — it appears
 * under the tray icon, you do one thing, it dismisses on blur. Its
 * justification is reach without a window, not "small now playing".
 *
 * LAYOUT IS SPACE-FIRST. Every row here earns its height: identity, then
 * transport with the playhead beside it, then a single status line carrying
 * source, format, signal and power. There is no footer — the way back to the
 * app is an icon in the tab row, because a whole 36px strip to say one word is
 * exactly the kind of thing a 380px window can't afford.
 *
 * Everything arrives through the same pushes the main window gets
 * (`deviceManager.push` fans out to every webContents) and follows theme, font
 * and ambient settings live (`broadcastSettings` hits every window) — which is
 * why this file is assembly rather than plumbing.
 */
export function TrayPanel(): React.JSX.Element {
  const connection = useStore((s) => s.connection);
  const playState = useStore((s) => s.playState);
  const nowPlaying = useStore((s) => s.nowPlaying);
  const zoneState = useStore((s) => s.zoneState);
  const systemInfo = useStore((s) => s.systemInfo);
  const settings = useStore((s) => s.settings);
  // the current lyric line's room, kept while its switch is on (components/playback/CurrentLyric)
  const lyricRoom = settings.lyrics && settings.lyricsLinePanel;
  const saveSettings = useStore((s) => s.saveSettings);
  // the playhead ticks only while the panel shows (the trayPanel push; it is kept hidden between opens)
  const panelVisible = useStore((s) => s.trayPanelVisible);
  const { position, duration } = usePlayhead(panelVisible);
  const onWheel = useWheelVolume();
  // Unconditional, above any early return — the hook count must never shift.
  const vol = useVolumeSlider();
  const heart = useNowPlayingHeart();
  // Transport keys only — this window has no screens, palette or overlays, the
  // same call the mini player makes. Without it the panel was the one surface
  // where taking focus took your shortcuts away: space, the arrows and the
  // volume keys all went dead while it was open.
  useShortcuts({ transportOnly: true });
  useTheme(settings.theme);
  useDisplayFont(settings.displayFont);
  useMotionPreference(settings.motion);

  // Shared with the bar and the mini — playing/busy arrive already gated on
  // `active` (see Transport.tsx for the drift this closed).
  const t = useTransport(duration);
  const { connected, powered, active } = t;

  // ---- tabs and view controls.
  //
  // The tab is remembered across opens (same precedent as settingsTab), then
  // overridden by ONE heuristic rather than a knob. Density and the presets
  // layout are the panel's OWN settings, not the main window's: a preference
  // travels between surfaces, a question about what fits does not. See
  // AppSettings.trayRowDensity for the rule.
  const density: TrayDensity = settings.trayRowDensity;
  const presetsLayout: ScreenLayout = settings.trayPresetsLayout;
  const [tab, setTab] = useState<TrayTab>(() => coerceTab(settings.trayTab));
  const opens = useStore((s) => s.trayOpens);
  const pickTab = (next: TrayTab): void => {
    setTab(next);
    void saveSettings({ trayTab: next });
  };
  // Keyed on the OPEN COUNT, not on visibility: the panel is hidden rather
  // than destroyed, so this component never remounts and a boolean couldn't
  // tell two consecutive opens apart. Reads live values without subscribing,
  // so a queue emptying while the panel sits open doesn't yank the tab out
  // from under a click.
  useEffect(() => {
    if (opens === 0) return;
    // BELT AND BRACES AGAINST A STALE FIRST FRAME. backgroundThrottling is off
    // for this window (see main/app/tray.ts) so its state stays live while
    // hidden, but a re-sync on open costs one IPC round trip and covers
    // anything a suspended renderer could still have missed — the panel is
    // hidden for hours at a time, and showing yesterday's album art for a
    // frame is exactly the thing that makes a surface feel untrustworthy.
    void tt.getSnapshot().then((snapshot) => useStore.getState().init(snapshot));
    const s = useStore.getState();
    // "A queue tab on an idle streamer is an empty box" — two ways to get one,
    // and both count. Nothing playing (stopped, or never started) is the
    // obvious case; the other is RADIO, which plays happily with no queue
    // behind it at all. Paused counts as playing: you paused it, the queue is
    // still yours, and Queue is where you meant to be.
    const st = s.playState?.state;
    const nothingPlaying = st !== "play" && st !== "pause";
    const emptyQueue = (s.queue?.items?.length ?? 0) === 0;
    const stored = coerceTab(s.settings.trayTab);
    setTab(stored === "queue" && (nothingPlaying || emptyQueue) ? "presets" : stored);
  }, [opens]);

  // ---- playlist activation, and the dismissal rules it drives.
  //
  // Started HERE, specifically: a run someone kicked off in the main window
  // must not hold this panel open — the rule is about not losing YOUR click's
  // progress, not about any activation anywhere.
  const activation = useStore((s) => s.playlistActivation);
  const [startedId, setStartedId] = useState<string | null>(null);
  const holding =
    startedId != null &&
    !!activation &&
    !activation.finished &&
    activation.playlistId === startedId;
  const startActivation = (p: { id: string; name: string }): void => {
    setStartedId(p.id);
    setTab("playlists");
    void tt.playlistActivate(p.id).catch(() => setStartedId(null));
  };
  useEffect(() => {
    if (activation?.finished && activation.playlistId === startedId) setStartedId(null);
  }, [activation?.finished, activation?.playlistId, startedId]);
  // NB main holds the panel open independently, and learns the run is the
  // panel's from the IPC SENDER of playlistActivate rather than from a message
  // — nothing here needs to tell it. This local flag is only for the cue.

  const meta = deriveNowPlaying(playState, nowPlaying);
  // an input, or AirPlay with no track reported, is named by its source, as Now Playing names it
  const blind = blindSourceName(playState, zoneState, nowPlaying);
  // the three lines keep the app's order everywhere: title, then artist (the
  // song, on radio), then album. The song on top was tried for radio, and the
  // station read better there: the station is what the panel is
  // tuned to, and a song that did not need two lines left a gap. The song line
  // is the one that wraps.
  const lines = { title: meta.title, second: meta.subtitle, third: meta.album };
  // the cover past a dead streamer address too (lib/bestArt), asking no files: a small picture
  const { art } = useDecodedArt(useBestArt(meta.artUrl, playingQuery(meta), false));

  const muted = zoneState?.mute === true;
  const preAmp = isPreAmpMode(zoneState);
  const cbus = isCbusMode(zoneState);
  const hasVolume = zoneState != null && (preAmp || cbus);

  // ---- seek. Shared scrub-and-hold (see useSeekScrub): the thumb tracks the
  // drag rather than the streamer's ~1s-late pushes, and holds the target
  // after release instead of snapping back — the bar's old fix, now here too.
  const { shownPosition, slider } = useSeekScrub(position, duration, t.seek);

  // The status line. A panel that hides the streamer's state lies about it, so
  // connection and standby are always readable — and wake-from-standby is
  // genuinely menu-bar-shaped (it's midnight, the app isn't open, the streamer
  // is asleep).
  // The phase check inline (not `connected`): host only exists on the
  // connected arm of the union, and TS can't narrow through the hook's boolean.
  const deviceName =
    systemInfo?.name?.trim() || (connection.phase === "connected" ? connection.host : null);
  const sourceName = active ? (nowPlaying?.source?.name ?? null) : null;
  // THE SOURCE while playing; the DEVICE only when the device is the thing you
  // need told. Naming the streamer on every line was noise — you own it, you
  // know what it's called — but "which box is asleep" and "connected to what"
  // are real questions, so standby and disconnection still say it. (The full
  // chain, source included, stays one click away on the lamp.)
  // Badged when it's a SOURCE; plain when it's a message about the streamer.
  // The FULL wake window, not just power: the panel dropped its standby face
  // at power-ON, which is exactly when the streamer re-announces its retained
  // pre-standby play_state — so the header flashed the old track as though it
  // were playing while the recall was still in flight. Same hold as the main
  // window's StandbyGate (see useWakeHold for the whole story).
  const waking = useStore((s) => s.waking);
  const wakeHolding = useWakeHold();
  const standby = connected && (!powered || waking || wakeHolding);
  // NO STREAMER AT ALL gets its own face, for the same reason standby does: a
  // dead transport over an empty art tile spends the panel's whole header
  // saying "no". Worse here than in standby, because the answer isn't on this
  // surface — connecting means discovery or typing an address, neither of
  // which belongs in a 380px panel that dismisses on blur. So the face says
  // what's wrong and opens the app where it can be fixed.
  const offline = !connected;
  const sourceBadge = connected && powered ? sourceName : null;
  const statusText = !connected
    ? connection.phase === "connecting"
      ? "Connecting…"
      : "Not connected"
    : !powered
      ? `${deviceName ?? "Streamer"}${FACT_SEP}Standby`
      : (sourceName ?? deviceName ?? "Connected");
  // Format detail is the badges the app already derives (codec / rate / depth).
  // Compressed to a single string: the panel has one line for this, and the
  // full chain is a click away on the lamp.
  const formatText = active ? meta.badges.slice(0, 3).join(MONO_SEP) : "";

  return (
    // the panel belongs to the music, as the playback bar does: everything in it is gold
    <div className="h-screen w-screen p-1 music-gold">
      <div
        data-tray-holding={holding || undefined}
        className={cx(
          // NO overflow-hidden on the card. It used to be here for the rounded
          // corners, and it CLIPPED every overlay the panel raises — the signal
          // lamp's tooltip and its detail popover both got cut off at the card
          // edge. The clip belongs on the thing that actually needs it (the
          // ambient art layer below), not on the whole surface.
          "relative h-full w-full rounded-2xl bg-panel flex flex-col shadow-[0_18px_50px_rgb(0_0_0_/_0.55)] ring-1 transition-[box-shadow,--tw-ring-color]",
          // THE CUE. While a run this panel started is in flight, blur no
          // longer dismisses — and a surface that refuses to close without
          // saying why reads as stuck, not protective. A gold edge (the accent, in
          // this gold panel) is the quietest thing that says "held on purpose"; the tab's own row
          // carries the count and the cancel.
          holding ? "ring-accent/60" : "ring-edge2",
        )}
      >
        <div className="absolute inset-0 rounded-2xl overflow-hidden pointer-events-none">
          <AmbientArt src={active && settings.ambientArt !== "off" ? (art ?? null) : null} />
        </div>

        {/* STANDBY REPLACES THE HEADER, it doesn't grey it out. A dimmed
            transport over a dead art tile is a lot of pixels spent saying
            "no": the panel's whole job is answering a question at a glance,
            and the answer here is "it's asleep, here's how to wake it". The
            TABS STAY — picking a preset or a recent track wakes the streamer
            and plays it, which is the fastest thing you can do from here, and
            hiding them would make standby a dead end. */}
        {/* THE TOP PART IS ONE FIXED BOX, whatever fills it. The live header
            with its status row, standby, no streamer and connecting all render
            inside the same 138px, so the tabs row and the list under it never
            move when the state changes. The faces used to carry their own
            min-height mirroring the header, but the live header grew with its
            content (a wrapped radio song), so switching streamers lifted the
            tabs row a few pixels while the connect attempt showed. One
            number here, not a height per face. */}
        {/* a line taller while the current lyric line's switch is on: the room follows the
            switch, never the song, and every face keeps the one number */}
        <div
          data-tray-top
          className={cx("relative shrink-0 flex flex-col", lyricRoom ? "h-[154px]" : "h-[138px]")}
        >
          {offline ? (
            <TrayOffline phase={connection.phase} host={deviceName} />
          ) : standby ? (
            <TrayStandby busy={waking || wakeHolding} />
          ) : (
            <>
              {/* ---- identity + volume ----
            Wheel-to-volume is scoped to the HEADER, not the whole surface as
            in the mini player. The mini has nothing that scrolls, so
            wheel-anywhere is unambiguous there; here the tab body is a list,
            and a wheel bubbling out of it changed the volume while you were
            only trying to read the queue. */}
              <div className="relative shrink-0 px-3 pt-3 pb-1.5" onWheel={onWheel}>
                <div className="flex items-start gap-2.5">
                  <div className="relative h-14 w-14 shrink-0 rounded-lg overflow-hidden bg-raised flex items-center justify-center">
                    <ArtImage
                      src={active ? art : null}
                      fallback={
                        meta.isRadio && active ? (
                          <RadioTower size={22} className="text-faint" />
                        ) : (
                          <Disc3 size={22} className="text-faint" />
                        )
                      }
                    />
                  </div>
                  <div className="flex-1 min-w-0 pt-0.5">
                    {/* min-heights keep the lines occupying space through the brief
                  metadata gap on a track change, so nothing shifts. Every line
                  shows its start, scrolls once when it changes, and carries its
                  full text as a tip when it overflows (0.8.0: a station's artist
                  and song often did not fit); on radio
                  the song line may wrap to two, an ellipsis and the tip past that. */}
                    {/* The title sizes to its TEXT (no flex-1) and shrinks only when
                  it overflows, so the heart follows the title rather than the
                  column's far edge (flex-1 had parked it there). */}
                    <div className="flex items-center gap-1.5 min-h-[17px]">
                      <ScrollOnce
                        text={active ? (lines.title ?? blind ?? " ") : "Nothing playing"}
                        className="font-display no-optical font-bold tracking-tight text-[14px] text-ink leading-tight"
                        tipClass="tip-bottom"
                      />
                      {/* THE HEART SITS WITH THE TITLE, not in the corner. It acts on
                    the TRACK, so belonging to the track's name is if anything
                    more honest than the corner was — and the corner is worth
                    more to volume, which is what gets reached for without
                    opening the app. */}
                      {heart.available && active && (
                        <button
                          aria-label={heart.active ? "Remove from favorites" : "Add to favorites"}
                          aria-pressed={heart.active}
                          data-tip={heart.active ? "Remove from favorites" : "Add to favorites"}
                          onClick={heart.toggle}
                          className={cx(
                            "tip-bottom shrink-0 p-0.5 rounded transition-colors",
                            heart.active ? "text-accent" : "text-faint hover:text-ink",
                            !heart.told && HEART_UNTOLD,
                          )}
                        >
                          <Heart size={12} fill={heart.active ? "currentColor" : "none"} />
                        </button>
                      )}
                    </div>
                    <ScrollOnce
                      text={(active && lines.second) || " "}
                      wrap={active && meta.isRadio}
                      className="font-display no-optical tracking-tight text-[12px] text-dim leading-tight min-h-[14px]"
                    />
                    {/* Radio has no third line (no album), and the song above may
                  wrap to two: it takes this slot, so the art row, and with it
                  the panel's fixed top box, never has to grow. */}
                    {!(active && meta.isRadio) && (
                      <ScrollOnce
                        text={(active && lines.third) || " "}
                        className="text-[11px] text-faint leading-tight min-h-[13px]"
                      />
                    )}
                  </div>
                  {/* VOLUME OWNS THE TOP-RIGHT CORNER — the squarest space the panel
                has, which is the shape an arc wants and a slider doesn't. */}
                  {hasVolume && (
                    <VolumeDial
                      level={preAmp ? vol.levelNow : null}
                      muted={muted}
                      enabled={active}
                    />
                  )}
                </div>

                {/* the current lyric line, the panel's width under the track; a click opens the
                    full lyrics in the main window */}
                {lyricRoom && (
                  <button
                    onClick={() => void tt.showLyrics()}
                    className="block w-full text-left mt-1.5 min-h-[15px]"
                    tabIndex={-1}
                  >
                    {active && (
                      <CurrentLyric className="font-display no-optical tracking-tight text-[12px]" />
                    )}
                  </button>
                )}

                {/* ---- transport + modes + playhead, on one line ---- */}
                <div data-transport className="flex items-center gap-1 mt-2">
                  {/* ORDER MATCHES THE PLAYBACK BAR: shuffle · prev · play · next ·
                repeat. The two mode toggles bracket the transport there, and a
                second surface that reshuffles them makes you look twice. */}
                  <TransportIconButton
                    size="compact"
                    enabled={active && t.canShuffle}
                    tip="Shuffle"
                    accent={t.shuffleOn}
                    onClick={t.toggleShuffle}
                  >
                    <Shuffle size={10} />
                  </TransportIconButton>
                  <TransportIconButton
                    size="compact"
                    enabled={active && t.canPrev}
                    tip="Previous"
                    onClick={t.prev}
                  >
                    <SkipBack size={14} />
                  </TransportIconButton>
                  <PlayPauseButton size="compact" />
                  <TransportIconButton
                    size="compact"
                    enabled={active && t.canNext}
                    tip="Next"
                    onClick={t.next}
                  >
                    <SkipForward size={14} />
                  </TransportIconButton>
                  <TransportIconButton
                    size="compact"
                    enabled={active && t.canRepeat}
                    tip={REPEAT_TIP[t.repeatMode]}
                    accent={t.repeatOn}
                    onClick={t.cycleRepeat}
                  >
                    <RepeatGlyph size={10} mode={t.repeatMode} />
                  </TransportIconButton>

                  <span className="font-mono text-[10px] text-faint tabular-nums shrink-0 ml-1 w-8 text-right">
                    {active ? fmtTime(shownPosition) : ""}
                  </span>
                  <div className="flex-1 min-w-0">
                    {/* The position tooltip comes free: Slider's scrubLabel renders a
                  portaled, clamped bubble on hover as well as drag — the seek
                  bar is usually clicked rather than dragged, so a click needs
                  to know where it will land. */}
                    <Slider
                      value={duration ? shownPosition / duration : 0}
                      disabled={!active || !t.canSeek}
                      ariaLabel="Playhead"
                      keysAfterTab
                      scrubLabel={duration ? (v) => fmtTime(v * duration) : undefined}
                      {...slider}
                    />
                  </div>
                  <span className="font-mono text-[10px] text-faint tabular-nums shrink-0 w-8">
                    {active && duration != null ? fmtTime(duration) : ""}
                  </span>
                </div>
              </div>

              {/* ---- status: signal, source, format, power ----
            One line doing what a 36px footer used to. Power sits at the RIGHT,
            mirroring the playback bar's right cluster: a widget of a given type
            belongs in the same place on every surface that has one.

            HIDDEN IN STANDBY. Every one of its jobs is either answered better
            by the standby face above (the streamer's name, the wake control)
            or meaningless while asleep (source, format) — and the signal lamp
            is worse than meaningless there: it takes its colour from the
            RETAINED pre-standby play_state, so it sat glowing green over a
            sleeping streamer. */}
              {/* leading-none on the row: the three things here are a dot, a
            proportional label and a mono readout, and each font's default
            line box centres its glyphs differently — collapsing them to their
            glyph boxes lets `items-center` line up what you can see. mt-auto
            pins it to the bottom of the fixed top box. */}
              <div
                data-status-row
                className="relative shrink-0 mt-auto flex items-center px-3 h-6 text-[11px] leading-none"
              >
                {/* ORDER MATCHES NOW PLAYING: source, then the format badges, then
              the lamp. There the lamp trails the chips it summarises, and a
              second surface that leads with it makes you re-learn the row.
              The BADGE is the status row's left anchor now, and it is a box,
              so it sits on the 16px content gutter rather than the 20px the
              lamp used to take as a button glyph. */}
                {sourceBadge ? (
                  <span
                    className="badge badge-sm truncate shrink-0 max-w-[46%]"
                    title={sourceBadge}
                  >
                    {sourceBadge}
                  </span>
                ) : (
                  <span
                    className="text-dim truncate shrink-0 max-w-[46%] leading-none"
                    title={statusText}
                  >
                    {statusText}
                  </span>
                )}
                {formatText && (
                  <span className="text-faint truncate font-mono text-[10px] ml-3 leading-none">
                    {formatText}
                  </span>
                )}
                {/* The lamp SUMMARISES the format beside it, so it sits tight to it
              — the same relationship it has on Now Playing. */}
                <div className="shrink-0 ml-1">
                  <SignalLamp tipClass="tip-bottom tip-end" />
                </div>
                <div className="flex-1" />
                {/* THE PLAYBACK BAR'S POWER CONTROL, at panel scale — the same soft
              gold disc, glow and hover-grow, rather than a bare icon that
              happened to be gold. It is the one control here that commits the
              streamer to a state change, and in the main window it reads that
              way; a second surface that renders it as ordinary chrome
              undersells it.

              LAYOUT-NEUTRAL BY CONSTRUCTION: the row is a fixed `h-6`, so this
              button being taller than 24px cannot change the row's height or
              move anything beside it — it simply overhangs into the padding
              above and below, which is empty. Asserted, so a future change to
              the row can't quietly start pushing things around. */}
                <button
                  data-tip={powered ? "Standby" : "Wake"}
                  aria-label={powered ? "Standby" : "Wake"}
                  disabled={!connected}
                  onClick={() =>
                    void tt.command({ type: "power", power: powered ? "NETWORK" : "ON" })
                  }
                  className={cx(
                    "tip-top tip-end shrink-0 p-1.5 rounded-full flex items-center justify-center transition-all",
                    powered
                      ? "bg-golddim text-gold shadow-[0_0_12px_rgb(var(--gold-rgb)_/_0.15)] motion-safe:hover:scale-110 hover:bg-gold/25"
                      : connected
                        ? "bg-veil2 text-faint hover:text-gold motion-safe:hover:scale-110"
                        : "bg-veil2 text-faint/40",
                  )}
                >
                  <Power size={14} strokeWidth={2.2} className="-translate-y-[0.5px]" />
                </button>
              </div>
            </>
          )}
        </div>

        {/* ---- tabs + view controls ----
            Four is the practical ceiling: at this width a TEXT Segmented fits
            four ("Playlists" alone eats ~55px), and a fifth would force
            icon-only and throw away the app's partition idiom. The view
            controls sit to its right, which is where the app puts layout
            chips on every list screen. */}
        <div className="relative shrink-0 flex items-center gap-1.5 px-3 py-1.5">
          <Segmented<TrayTab>
            value={tab}
            onChange={pickTab}
            // Tight horizontal padding and centred labels: the default chip
            // padding is tuned for a full-width header row and left "Recent"
            // adrift in its own segment here. min-w-0 lets the four share the
            // width evenly instead of sizing to their text.
            className="flex-1 min-w-0 [&>button]:flex-1 [&>button]:min-w-0 [&>button]:px-1 [&>button]:py-1 [&>button]:justify-center"
            options={[
              { value: "queue", label: "Queue" },
              { value: "presets", label: "Presets" },
              { value: "playlists", label: "Playlists" },
              { value: "recent", label: "Recent" },
            ]}
          />
          {/* THE LAYOUT CHIP'S SLOT IS ALWAYS THERE, even on tabs that have no
              layout to change. It only applies to Presets, but letting it
              appear and vanish resized the whole tab strip as you moved
              between tabs — the labels visibly jumped. A reserved slot costs
              28px and keeps the row still. */}
          <div className="w-[26px] shrink-0">
            {tab === "presets" && (
              <ViewChip
                tip={presetsLayout === "cards" ? "View as rows" : "View as cards"}
                onClick={() =>
                  void saveSettings({
                    trayPresetsLayout: presetsLayout === "cards" ? "rows" : "cards",
                  })
                }
              >
                {/* Grid vs list — the shape question. */}
                {presetsLayout === "cards" ? <List size={13} /> : <LayoutGrid size={13} />}
              </ViewChip>
            )}
          </div>
          <ViewChip
            tip={density === "detailed" ? "Compact view" : "Detailed view"}
            active={density === "compressed"}
            attrs={{ "data-tray-density": density }}
            onClick={() =>
              void saveSettings({
                trayRowDensity: density === "detailed" ? "compressed" : "detailed",
              })
            }
          >
            {/* Rows-in-a-box, showing the TARGET: four thin ones when a click
                would compact, two fat ones when it would expand. Distinct from
                the layout chip beside it (bulleted list vs grid of squares) —
                the two were both list glyphs and read as one control twice.
                Compress/expand chevrons were the first fix and were worse: at
                13px they collapse into something that looks like a ✕. */}
            {density === "detailed" ? <Rows4 size={13} /> : <Rows2 size={13} />}
          </ViewChip>
          {/* THE STREAMER (0.8.0, for a two-streamer household): the bar's
              switcher at panel scale, the same glyph and the same list, shown
              only when there is more than one streamer to choose from. Here in
              the tabs row with the other square controls: switching is a
              one-shot act, not a list to browse (so not a fifth tab), and the
              status row has no room for it. */}
          <TrayStreamers />
          {/* Same glyph the mini player uses for the same job — one icon means
              "take me to the app" wherever you meet it. */}
          <ViewChip tip="Open TastyTunes" onClick={() => void tt.showMain()}>
            <AppWindow size={13} />
          </ViewChip>
        </div>

        {/* `key` per tab so the scroller REMOUNTS: without it the container is
            one DOM node and its scrollTop carries across, so switching away
            from a queue scrolled to the playing row landed you halfway down
            the presets. It also re-runs the queue's scroll-to-playing effect
            on every return to that tab, which is what you'd want anyway. */}
        {/* px-3 matches the header, so the rows line up with the title above
            them instead of running edge to edge. pr-1.5 on top of that is the
            SCROLLBAR's lane — without it the last few pixels of every row sit
            underneath it. `space-y` gives the rows a rhythm of their own
            rather than letting them touch. */}
        <div
          key={tab}
          className={cx(
            // scrollbar-gutter STABLE: the 4px tray scrollbar is the panel's
            // right gutter by design, but without the reservation only tabs
            // tall enough to scroll paid it — a short tab's rows sat 4px
            // wider and the right-aligned column jumped as you switched tabs.
            // Same idiom as the main window's list screens.
            "relative flex-1 min-h-0 overflow-y-auto [scrollbar-gutter:stable] pl-3 pr-2 pt-1.5 pb-2",
            // Rhythm belongs to the FLOATING skin: detailed rows are ringed
            // cards and need air between them. Compressed rows are the flat
            // skin — one dense list — and a gap between flat rows just spends
            // the height the density exists to save.
            density === "detailed" && "space-y-1.5",
          )}
          data-tray-body={tab}
        >
          {tab === "queue" && <QueueTab opens={opens} density={density} />}
          {tab === "presets" && <PresetsTab layout={presetsLayout} density={density} />}
          {tab === "playlists" && <PlaylistsTab density={density} onActivate={startActivation} />}
          {tab === "recent" && <RecentTab density={density} />}
        </div>
      </div>
      <LargeQueueConfirm />
    </div>
  );
}

/**
 * The panel's layout chips — the app's ACTUAL HeaderChip, not an idiom-alike.
 * It wore a local approximation first (`bg-golddim/40`, no idle fill), which
 * is precisely the drift the chrome kit exists to prevent; only the panel-
 * scale padding and the tooltip placement live here.
 */
/** The tabs row's streamer chip: MonitorSpeaker like the playback bar's switcher,
 *  the tip naming the streamer the panel controls, the shared list in a popover
 *  that opens DOWN into the panel. Nothing with one streamer. */
function TrayStreamers(): React.JSX.Element | null {
  const { listed, connectedHost } = useStreamerList({ includeKnown: true });
  const [open, setOpen] = useState(false);
  if (listed.length <= 1) return null;
  const current = listed.find((d) => d.host === connectedHost)?.friendlyName;
  return (
    <div className="relative shrink-0" data-tray-streamers>
      <ViewChip
        tip={current ? `Streamer: ${current}` : "Streamers"}
        active={open}
        attrs={{ "data-tray-streamer": current ?? "" }}
        onClick={() => setOpen((o) => !o)}
      >
        <MonitorSpeaker size={13} />
      </ViewChip>
      {open && (
        <>
          <PopoverChrome onClose={() => setOpen(false)} />
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div
            data-tray-streamers-popover
            className={cx("absolute right-0 top-full mt-1.5 z-40 w-64 p-2", POPOVER_CARD)}
          >
            <StreamerList onPick={() => setOpen(false)} />
          </div>
        </>
      )}
    </div>
  );
}

function ViewChip({
  children,
  tip,
  active,
  attrs,
  onClick,
}: {
  children: React.ReactNode;
  tip: string;
  active?: boolean;
  attrs?: Record<string, string | undefined>;
  onClick(): void;
}): React.JSX.Element {
  return (
    <HeaderChip
      {...attrs}
      data-tip={tip}
      aria-label={tip}
      active={active}
      onClick={onClick}
      className="tip-bottom tip-end shrink-0 p-1.5"
    >
      {children}
    </HeaderChip>
  );
}

/**
 * The panel's standby face — the sibling of App.tsx's `StandbyFace`, at panel
 * scale and with the same words. Shared WORDING matters more than shared code
 * here: the two are laid out completely differently (a full screen centred in
 * a window vs a 130px strip above a tab list), but "X is asleep" has to be the
 * same sentence in both, or the app appears to hold two opinions about what
 * happened.
 *
 * WHAT STAYS VISIBLE, and why. The lamp, because waking is the thing you came
 * here to do. The streamer's NAME, because with two of them "which one is
 * asleep" is the actual question. And the LAST-PLAYED line, the cheapest
 * possible answer to "will it come back to what I want" — the main app's
 * standby screen shows it for the same reason.
 *
 * WHAT GOES: volume, transport, seek, the signal lamp and the format readout.
 * A sleeping streamer has no position to seek to and no format to report, and
 * greyed-out versions of those are just noise shaped like controls — which is
 * what the panel did before, and it read as broken rather than asleep.
 */
/**
 * The panel with NO STREAMER behind it.
 *
 * Sibling of TrayStandby, and the same bargain: replace the header rather than
 * grey it out, at exactly the header's height so nothing below it moves. The
 * difference is what the two states can offer. Standby has its remedy right
 * here — press the lamp. This one does not: connecting means discovery or
 * typing an address, and neither belongs in a 380px window that dismisses the
 * moment you look away. So the honest move is to name the problem and open the
 * app on the screen that solves it (Device, where "Find devices" and the
 * address field live — NOT Settings, which has no connection controls).
 *
 * CONNECTING IS NOT DISCONNECTED. While the app is dialling, the button would
 * be an interruption rather than a help, so that state just says so and waits.
 */
function TrayOffline({ phase, host }: { phase: string; host: string | null }): React.JSX.Element {
  const busy = phase === "connecting";
  return (
    <div
      data-tray-offline={busy ? "connecting" : "disconnected"}
      // Fills the panel's one fixed top box (data-tray-top), so it cannot
      // disagree with the header it replaces.
      className="relative flex-1 min-h-0 flex items-center gap-3.5 px-4"
    >
      <div
        className={cx(
          "h-14 w-14 shrink-0 rounded-full ring-2 flex items-center justify-center",
          busy ? "ring-accent/40 text-accent motion-safe:animate-pulse" : "ring-edge2 text-faint",
        )}
      >
        {busy ? <Loader2 size={22} className="spin" /> : <Unplug size={22} />}
      </div>
      <div className="min-w-0 flex-1">
        {/* Reserved heights, so the lines can change without moving the glyph
            beside them — the same rule the standby face follows. */}
        <div className="font-display no-optical tracking-tight text-[14px] text-dim min-h-[17px] truncate">
          {busy ? `Connecting to ${host ?? "your streamer"}…` : "No streamer connected"}
        </div>
        <div className="text-[11.5px] text-faint min-h-[15px] truncate">
          {busy ? "One moment." : "TastyTunes needs a streamer to control."}
        </div>
        <div className="min-h-[26px] mt-1">
          {!busy && (
            <button
              onClick={() => void tt.showMain("device")}
              className="inline-flex items-center gap-1.5 text-[11.5px] px-2.5 py-1 rounded-lg ring-1 ring-accent/40 bg-accentdim text-accent hover:brightness-110 hover:ring-accent/60 motion-safe:active:scale-95 transition-all"
            >
              Connect a streamer
              <ArrowRight size={12} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function TrayStandby({
  /** The whole wake window (waking OR the post-wake hold) — the copy keys on
   *  it so the face never reverts to the idle "press to wake" text while a
   *  recall is still in flight. */
  busy,
}: {
  busy: boolean;
}): React.JSX.Element {
  const systemInfo = useStore((s) => s.systemInfo);
  const last = useStore((s) => s.recents[0]);
  return (
    <div
      data-tray-standby
      // THE SAME HEIGHT AS THE HEADER IT REPLACES, by construction: it fills
      // the panel's one fixed top box (data-tray-top), so nothing below it
      // moves when it wakes or sleeps. A panel that resizes its own body on a
      // state change makes the list under it jump, which is the thing you
      // notice and can't unnotice. Content is centred in the space rather than
      // padded to fill it, which keeps the lines tight.
      className="relative flex-1 min-h-0 flex items-center gap-3.5 px-4"
    >
      <button
        onClick={() => void tt.command({ type: "power", power: "ON" })}
        data-tip="Wake the streamer"
        aria-label="Wake the streamer"
        className={cx(
          "tip-bottom h-14 w-14 shrink-0 rounded-full ring-2 ring-accent/50 text-accent",
          "flex items-center justify-center transition-all",
          "hover:bg-accentdim hover:shadow-[0_0_28px_rgb(var(--accent-rgb)_/_0.3)]",
          busy && "motion-safe:animate-pulse bg-accentdim",
        )}
      >
        {/* the glyph's circle sits about a pixel below its box's middle; lifted to sit centered in the ring */}
        <Power size={24} strokeWidth={1.8} className="-translate-y-px" />
      </button>
      <div className="min-w-0 flex-1">
        {/* Every line holds its height whether or not it has content, so the
            lamp beside them never moves as the wake progresses. */}
        <div className="font-display no-optical tracking-tight text-[14px] text-dim flex items-center gap-1.5 min-h-[17px]">
          <Moon size={14} strokeWidth={1.8} className="text-accent/70 shrink-0" />
          <span className="truncate">{systemInfo?.name ?? "Streamer"} is asleep</span>
        </div>
        <div className="text-[11.5px] text-faint truncate min-h-[15px]">
          {busy ? "Waking…" : "Press to wake, or start something below."}
        </div>
        <div className="text-[11px] text-faint mt-0.5 truncate min-h-[14px]">
          {last != null && (
            <>
              Last played: <span className="text-dim">{last.title ?? last.station}</span>
              {last.artist ? ` — ${last.artist}` : ""}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
