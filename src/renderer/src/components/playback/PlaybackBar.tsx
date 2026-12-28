import { useState } from "react";
import {
  Disc3,
  Heart,
  Moon,
  Power,
  RadioTower,
  Shuffle,
  SkipBack,
  SkipForward,
  Square,
} from "lucide-react";
import { tt } from "@/api";
import { useStore } from "@/store";
import { usePlayhead } from "@/hooks/usePlayhead";
import { useSeekScrub } from "@/hooks/useSeekScrub";
import { useSeekWaveform } from "@/components/media/Waveform";
import { cx, deriveNowPlaying, fmtTime } from "@/lib/format";
import { playingQuery, useBestArt } from "@/lib/bestArt";
import { Slider } from "../controls/Slider";
import { ArtImage } from "../media/ArtImage";
import { VolumeCluster } from "./VolumeCluster";
import {
  PlayPauseButton,
  REPEAT_TIP,
  RepeatGlyph,
  TransportIconButton,
  useTransport,
} from "./Transport";
import { SignalLamp } from "../device/SignalLamp";
import { SleepTimer } from "./SleepTimer";
import { CurrentLyric } from "./CurrentLyric";
import { DeviceSwitcher } from "../device/DeviceSwitcher";
import { useChromeGround } from "@/hooks/useChromeGround";
import { HEART_UNTOLD, useNowPlayingHeart } from "@/hooks/useNowPlayingHeart";

export function PlaybackBar(): React.JSX.Element {
  const playState = useStore((s) => s.playState);
  const nowPlaying = useStore((s) => s.nowPlaying);
  const setScreen = useStore((s) => s.setScreen);
  const setLyricsOpen = useStore((s) => s.setLyricsOpen);
  const screen = useStore((s) => s.screen);
  // the current lyric line's room, kept while its switch is on (components/playback/CurrentLyric)
  const lyricRoom = useStore((s) => s.settings.lyrics && s.settings.lyricsLineBar);
  const { position, duration, known: elapsedKnown } = usePlayhead();
  const t = useTransport(duration);
  const { shownPosition, slider } = useSeekScrub(position, duration, t.seek);
  const seekWaveform = useSeekWaveform();
  const seekWaveformOn = useStore(
    (s) => s.settings.waveforms && s.settings.waveformSeekBar && s.settings.waveformSeen,
  );
  const [showRemaining, setShowRemaining] = useState(false);
  const heart = useNowPlayingHeart();

  const waking = useStore((s) => s.waking);
  const meta = deriveNowPlaying(playState, nowPlaying);
  const { connected, powered, active } = t;
  const ground = useChromeGround("bar");
  // the cover past a dead streamer address too (lib/bestArt), asking no files: a small picture
  const barArt = useBestArt(active ? meta.artUrl : null, active ? playingQuery(meta) : null, false);

  return (
    <footer
      data-app-playbar
      className={cx(
        // Three columns: now-playing | transport + seek | volume cluster. The
        // SIDES share the leftover equally (both 1fr) so the transport stays
        // centred whatever the window width, and the middle is capped — so on
        // a wide window the title fills its side up to the transport instead
        // of truncating at a fixed 280px. Minimums keep
        // the volume slider unsqueezed at the 800px window minimum:
        // 160 + 320 + 215 + gaps 48 + padding 32 = 775.
        // CONSTANT GEOMETRY, keyed on the SETTING AND ON EVIDENCE, never the
        // track's luck: with the waveform seek enabled AND a waveform ever
        // seen on this installation (settings.waveformSeen) the bar holds
        // 108px and the seek's centerline holds its place whether or not the
        // playing track has a waveform (radio, AirPlay, USB and unanalyzed
        // tracks don't) — the wave fills the reserved room, the plain line
        // rests on the same center. Evidence is in the key so that a
        // household with no local media server never pays the
        // height. The bar animates at exactly two legitimate moments: the
        // toggle, and the once-ever first waveform (the gate cards' doctrine,
        // one level down).
        seekWaveformOn ? "h-[108px]" : "h-[92px]",
        "shrink-0 border-t border-edge grid grid-cols-[minmax(160px,1fr)_minmax(320px,520px)_minmax(215px,1fr)] items-center gap-6 px-4 transition-[height,background-color] duration-300",
        // the panel tint in light mode only, as the navigation's (hooks/useChromeGround)
        ground,
        // the bar belongs to the music: everything in it is gold, its sliders and menus included
        "music-gold",
      )}
    >
      <div className="flex items-center gap-2 min-w-0">
        {/* now playing mini */}
        {/* the face opens Now Playing — and is INERT, hover included, while Now
            Playing is already showing: a hover that promises a click doing
            nothing is a lie */}
        <button
          className={cx(
            "flex items-center gap-3 min-w-0 text-left rounded-lg p-1.5 -m-1.5 transition-colors",
            active && screen !== "now-playing" && "hover:bg-veil",
          )}
          onClick={(e) => {
            // the lyric line opens Now Playing with its full lyrics
            if ((e.target as HTMLElement).closest("[data-current-lyric]")) setLyricsOpen(true);
            setScreen("now-playing");
          }}
          disabled={!active || screen === "now-playing"}
        >
          {/* The art keeps the bar's fill ratio (52 in 92 ≈ 64 in 108) and grows
              in the same 300ms as the bar, so the two read as one motion. */}
          <div
            className={cx(
              "shrink-0 rounded-md overflow-hidden ring-1 ring-edge bg-raised flex items-center justify-center transition-[width,height] duration-300",
              seekWaveformOn ? "h-16 w-16" : "h-[52px] w-[52px]",
            )}
          >
            <ArtImage
              src={barArt}
              fallback={
                meta.isRadio && active ? (
                  <RadioTower size={22} className="text-faint" />
                ) : (
                  <Disc3 size={22} className="text-faint" />
                )
              }
            />
          </div>
          {/* With the lyric line's room kept, the text hangs from the art's top edge and the lyric
              sits at its bottom, so the block never re-centres as lyrics come and go; without it,
              the two lines are centred beside the art as ever. */}
          <div
            className={cx(
              "min-w-0",
              lyricRoom &&
                cx(
                  "flex flex-col transition-[height] duration-300",
                  seekWaveformOn ? "h-16" : "h-[52px]",
                ),
            )}
          >
            <div className="font-display font-bold text-[15px] leading-tight tracking-tight text-ink truncate">
              {/* idle shows nothing (the empty art tile already says so) — the
                  non-breaking space keeps the line's height so the block
                  doesn't re-centre and jump when a title arrives */}
              {(active && meta.title) || "\u00A0"}
            </div>
            {/* min-h reserves the line while the subtitle is still on its way
                (the source's name lands a beat before now_playing fills the
                rest) — the block is vertically centred, so an empty second line
                let the title sit low and jump up when the artist arrived. The
                mini and the tray panel already reserve theirs. */}
            <div className="font-display text-[13px] leading-tight tracking-tight text-dim truncate mt-0.5 min-h-[15px]">
              {(active && meta.subtitle) || "\u00A0"}
            </div>
            {lyricRoom && (
              <div className="mt-auto min-h-[15px]">
                {active && screen !== "now-playing" && (
                  <CurrentLyric className="font-display text-[12px] tracking-tight" />
                )}
              </div>
            )}
          </div>
        </button>
        {/* THE HEART BESIDE THE TITLE (0.18.0), as the tray panel has it: what's playing made a
            favorite from any screen, not only Now Playing's (whose header has its own, so this
            one steps aside there, as the bar's lyric line does) */}
        {heart.available && active && screen !== "now-playing" && (
          <button
            onClick={heart.toggle}
            aria-label={heart.active ? "Remove from favorites" : "Add to favorites"}
            aria-pressed={heart.active}
            data-tip={heart.active ? "Remove from favorites" : "Add to favorites"}
            data-bar-heart={heart.active ? "on" : "off"}
            className={cx(
              "tip-top shrink-0 p-1.5 rounded-full hover:bg-veil motion-safe:active:scale-90 transition-all",
              heart.active ? "text-accent hover:text-ink" : "text-faint hover:text-ink",
              !heart.told && HEART_UNTOLD,
            )}
          >
            <Heart size={15} fill={heart.active ? "currentColor" : "none"} />
          </button>
        )}
      </div>

      {/* transport + playhead */}
      <div className="flex flex-col items-center justify-center gap-1 min-w-0">
        <div className="flex items-center gap-1">
          <TransportIconButton
            size="bar"
            tip="Shuffle"
            enabled={active && t.canShuffle}
            accent={t.shuffleOn}
            onClick={t.toggleShuffle}
          >
            <Shuffle size={12} />
          </TransportIconButton>
          <TransportIconButton
            size="bar"
            tip="Previous (←)"
            enabled={active && t.canPrev}
            onClick={t.prev}
          >
            <SkipBack size={18} />
          </TransportIconButton>

          <PlayPauseButton size="bar" tipHint=" (space)" className="mx-1.5" />

          <TransportIconButton
            size="bar"
            tip="Next (→)"
            enabled={active && t.canNext}
            onClick={t.next}
          >
            <SkipForward size={18} />
          </TransportIconButton>
          <TransportIconButton
            size="bar"
            tip={REPEAT_TIP[t.repeatMode]}
            enabled={active && t.canRepeat}
            accent={t.repeatOn}
            onClick={t.cycleRepeat}
          >
            <RepeatGlyph size={12} mode={t.repeatMode} />
          </TransportIconButton>
          {t.canStop && meta.isRadio && (
            <TransportIconButton size="bar" tip="Stop" enabled={active} onClick={t.stop}>
              <Square size={13} fill="currentColor" strokeWidth={0} />
            </TransportIconButton>
          )}
        </div>

        <div className="flex items-center gap-3 w-full max-w-[520px]">
          <span
            data-bar-elapsed
            className="playhead-time font-mono text-[10.5px] text-faint w-11 text-right tabular-nums"
          >
            {active && elapsedKnown ? fmtTime(shownPosition) : "–:––"}
          </span>
          <div className="flex-1">
            <Slider
              value={active && duration ? shownPosition / duration : 0}
              disabled={!active || !t.canSeek}
              ariaLabel="Playhead"
              keysAfterTab
              scrubLabel={duration ? (v) => fmtTime(v * duration) : undefined}
              track={active && t.canSeek ? (seekWaveform ?? undefined) : undefined}
              tall={seekWaveformOn}
              {...slider}
            />
          </div>
          <button
            className="playhead-time tip-top font-mono text-[10.5px] text-faint w-11 text-left tabular-nums hover:text-dim"
            onClick={() => setShowRemaining((r) => !r)}
            data-tip="Toggle remaining time"
            aria-label="Toggle remaining time"
          >
            {active && duration != null
              ? showRemaining
                ? `-${fmtTime(Math.max(0, duration - shownPosition))}`
                : fmtTime(duration)
              : "–:––"}
          </button>
        </div>
      </div>

      {/* signal + volume + devices + power */}
      <div className="flex items-center justify-end gap-2 pr-2">
        {connected && !powered && (
          // Standby note lives beside its remedy (the power lamp), in the
          // space the volume cluster vacates — no layout shift anywhere.
          <div data-standby-note className="flex items-center gap-1.5 text-[12px] text-accent pr-1">
            {waking ? (
              <span className="motion-safe:animate-pulse">Waking…</span>
            ) : (
              <>
                <Moon size={12} strokeWidth={2} />
                <span>In standby. Play anything to wake.</span>
              </>
            )}
          </div>
        )}
        {active && <SignalLamp />}
        {active && <VolumeCluster />}
        {active && <SleepTimer />}
        <DeviceSwitcher />
        <button
          data-tip={powered ? "Standby" : "Power on"}
          aria-label={powered ? "Standby" : "Power on"}
          disabled={!connected}
          onClick={() => void tt.command({ type: "power", power: "toggle" })}
          className={cx(
            "tip-top p-2 rounded-full flex items-center justify-center transition-all",
            powered && connected
              ? "bg-golddim text-gold shadow-[0_0_12px_rgb(var(--gold-rgb)_/_0.15)] motion-safe:hover:scale-110 hover:bg-gold/25"
              : connected
                ? "bg-veil2 text-faint hover:text-gold motion-safe:hover:scale-110"
                : "bg-veil2 text-faint/40",
          )}
        >
          {/* the power glyph's circle sits about a pixel below its box's middle; lifted half a
              pixel so it reads centered in the round button */}
          <Power size={16} strokeWidth={2.2} className="-translate-y-[0.5px]" />
        </button>
      </div>
    </footer>
  );
}
