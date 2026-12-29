import { useEffect, useRef, useState } from "react";
import { tt } from "@/api";
import { cx, fmtTime } from "@/lib/format";
import { useStore } from "@/store";
import { playingTrackKey } from "@shared/smoip";
import { AudioLines } from "lucide-react";
import { drTone } from "@/lib/drTone";
import { KEYBOARD_NAV_ATTR } from "@/lib/inputModality";
import { FACT_SEP } from "@/lib/mediaFacts";
import { keyedValue } from "@/lib/sliderKeys";
import {
  absentLine,
  type Analysis,
  type KnownAnalysis,
  retryAnalysis,
  stalled,
  usePeaks,
  usePlayingDr,
  usePlayingFileRef,
} from "./waveformAnalysis";
import { draw } from "./waveformDraw";

// A TRACK'S WAVEFORM, its faces: the Stream tab's panel, display mode's strip, Now Playing's, the
// Info window's, the playback bar's seek track, and the DR and loudness chips. The analysis they draw
// lives in waveformAnalysis.ts (the module's account of how a track is measured and kept is there),
// the drawing in waveformDraw.ts (0.15.0).

/** How far a file being measured has got, in place of its figures (0.14.0). */
function MeasuringLine({ at }: { at: { ready: number; of: number } }): React.JSX.Element {
  return (
    <div className="mt-1.5 font-mono text-[10.5px] text-faint" data-waveform-measuring>
      Measuring{FACT_SEP}
      {Math.round((at.ready / at.of) * 100)}%
    </div>
  );
}

/** The absent line, with Try again when the file's server stopped sending it or never answered. */
function AbsentLine({
  serverUdn,
  objectId,
  onRetry,
}: {
  serverUdn: string | null;
  objectId: string | null;
  /** Measures the file once the stall is forgotten (Info's Analyze); every surface drawing the
   *  file asks again on its own. */
  onRetry?: () => void;
}): React.JSX.Element {
  const isStalled = !!serverUdn && !!objectId && stalled.get(`${serverUdn}|${objectId}`) != null;
  return (
    <div className="flex items-baseline gap-2 text-[11.5px] text-faint" data-waveform-absent>
      <span className="min-w-0">{absentLine(serverUdn, objectId)}</span>
      {isStalled && (
        <button
          data-waveform-retry
          onClick={() => {
            if (!serverUdn || !objectId) return;
            retryAnalysis(serverUdn, objectId);
            onRetry?.();
          }}
          // no transition: Info's frosted shell fades as a whole
          className="shrink-0 rounded-md px-1.5 py-px ring-1 ring-edge text-dim hover:bg-veil2 hover:text-ink"
        >
          Try again
        </button>
      )}
    </div>
  );
}

/**
 * Optimistic seek hold, shared by every waveform surface: between a click
 * and the device's playhead catching up, the streamer's position pushes
 * pass through transient values (a beat of zero included) — without the
 * hold, the played region snapped to nothing and popped back at the target
 * (seen live, 2026-08-30). The hold releases when the device lands within
 * SEEK_THERE_S of the target, or after its window — the optimistic-hold family's shape.
 */
let seekHold: { pct: number; until: number; track: string } | null = null;
const SEEK_HOLD_MS = 2500;
const SEEK_THERE_S = 2;
/** Hold the shown progress at `pct` of the playing track; another track lets it go (a seek into a
 *  track's last second goes to the next one: main/device/commandFrames seekLanding). */
function holdSeek(pct: number): void {
  seekHold = {
    pct,
    until: Date.now() + SEEK_HOLD_MS,
    track: playingTrackKey(useStore.getState().playState),
  };
}

/** Interpolated play progress 0..1, ticking gently; null without a duration. */
function useProgress(): number | null {
  const playhead = useStore((s) => s.playhead);
  const duration = useStore((s) => s.playState?.metadata?.duration ?? null);
  const playing = useStore((s) => s.playState?.state === "play");
  const track = useStore((s) => playingTrackKey(s.playState));
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  if (playhead == null || duration == null || duration <= 0) return null;
  const secs = playhead.secs + (playing ? (now - playhead.at) / 1000 : 0);
  const device = Math.max(0, Math.min(1, secs / duration));
  if (seekHold) {
    // there within two seconds, as the playback bar's seek is (useSeekScrub): within a share of the
    // track, a short seek in a long one was there before it began
    const off = Math.abs(secs - seekHold.pct * duration);
    if (now > seekHold.until || off < SEEK_THERE_S || track !== seekHold.track) seekHold = null;
    else return seekHold.pct;
  }
  return device;
}

/** Integrated loudness as the standard writes it: one decimal, LUFS. */
export function fmtLufs(v: number): string {
  return `${v.toFixed(1)} LUFS`;
}

function fmtDb(v: number): string {
  return Number.isFinite(v) ? `${v.toFixed(1)} dB` : "–";
}

/** WHOSE DR IT IS, SAID IN ITS TIP (0.17.0): Now Playing's DR is the playing track's and an album
 *  page's the album's, the DR database's average of its tracks, so the two can differ (a dynamic
 *  opener over a louder album); the tip names which, the album's with why it can differ. */
export type DrOf = "track" | "album";
const drTip = (of: DrOf, word: string, lufs: number | null = null): string =>
  `${of === "track" ? "This track's dynamic range" : "The album's dynamic range, the average of its tracks"}: ${word}${lufs != null ? `${FACT_SEP}loudness ${fmtLufs(lufs)}` : ""}`;

export function DrBadge({
  dr,
  of,
  className,
  lufs = null,
  titled = true,
}: {
  dr: number;
  /** Whose DR it is, said in its tip. */
  of: DrOf;
  /** Integrated loudness, when known — the tooltip carries it beside the band word. */
  lufs?: number | null;
  /** Overrides the default ml-2.5 (row cells manage their own spacing). */
  className?: string;
  /** False where the line around it carries the tip (an album card's format line). */
  titled?: boolean;
}): React.JSX.Element | null {
  if (dr <= 0) return null;
  const { tone, ink, word } = drTone(dr);
  return (
    <span
      data-tip={titled ? drTip(of, word, lufs) : undefined}
      // a titled badge always sits in a row's right-hand column (before the duration), so its
      // wide tip grows leftward from the badge's right edge and stays inside the row
      className={`rounded px-1 py-px ${className ?? "ml-2.5"}${titled ? " tip-wide tip-bottom tip-end" : ""}`}
      style={{
        color: ink,
        backgroundColor: `color-mix(in srgb, ${tone} 12%, transparent)`,
        boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${tone} 35%, transparent)`,
      }}
    >
      {`DR${dr}`}
    </span>
  );
}

/** Where an album's DR will land while the album is being analyzed: the badge's place held by a
 *  faint "DR", pulsing gently (motion-safe), its tip saying how far the analysis has got. No count
 *  in the chip: "4/13" there would read as a DR. */
export function DrPending({
  at,
  of,
  className,
}: {
  at: number;
  of: number;
  /** Overrides the default ml-2.5, as DrBadge's. */
  className?: string;
}): React.JSX.Element {
  return (
    <span
      data-dr-pending
      title={at > 0 && of > 0 ? `Analyzing, track ${at} of ${of}` : "Analyzing"}
      className={`rounded px-1 py-px text-faint ring-1 ring-inset ring-edge motion-safe:animate-pulse ${className ?? "ml-2.5"}`}
    >
      DR
    </span>
  );
}

/** The Stream tab's panel view: envelopes, playhead, click-to-seek, stats. */
export function Waveform({
  serverUdn,
  objectId,
  contentKey = null,
}: {
  serverUdn: string;
  objectId: string;
  contentKey?: string | null;
}): React.JSX.Element | null {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const enabled = useStore((s) => s.settings.waveforms);
  const analysis = usePeaks(enabled ? serverUdn : null, enabled ? objectId : null, contentKey);
  const progress = useProgress();
  const duration = useStore((s) => s.playState?.metadata?.duration ?? null);

  useEffect(() => {
    if (canvasRef.current && analysis && analysis !== "loading")
      draw(canvasRef.current, analysis, progress, { strip: false, style: "bars" });
  }, [analysis, progress]);

  // Absence explains itself here, quietly — the one place a curious user
  // looks when a track has no waveform (a 71MB track met the fetch cap in
  // silence, 2026-09-01); since 0.12.0 a file past the size limit says so
  // (absentLine), the rest name what is left.
  if (analysis === null)
    return enabled ? (
      <div data-waveform className="pt-1">
        <div className="microlabel mb-1.5">waveform</div>
        <AbsentLine serverUdn={serverUdn} objectId={objectId} />
      </div>
    ) : null;
  return (
    <div data-waveform className="pt-1">
      <div className="microlabel mb-1.5">waveform</div>
      {analysis === "loading" ? (
        <div className="h-12 flex items-center text-[11.5px] text-faint motion-safe:animate-pulse">
          Reading the file…
        </div>
      ) : (
        <>
          <canvas
            ref={canvasRef}
            className="w-full h-12 block cursor-pointer"
            onClick={(e) => {
              if (duration == null || duration <= 0) return;
              const r = e.currentTarget.getBoundingClientRect();
              const pct = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
              holdSeek(pct);
              void tt.command({ type: "seek", positionSecs: Math.round(pct * duration) });
            }}
          />
          {analysis.partial ? (
            // the file still arriving (0.14.0): how far, in place of the figures
            <MeasuringLine at={analysis.partial} />
          ) : (
            <div className="mt-1.5 font-mono text-[10.5px] text-faint">
              peak {fmtDb(analysis.peakDb)}
              {FACT_SEP}rms {fmtDb(analysis.rmsDb)}
              {FACT_SEP}crest {fmtDb(analysis.crestDb)}
              {analysis.lufs != null && `${FACT_SEP}${fmtLufs(analysis.lufs)}`}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Display mode's bottom strip's band, in pixels (h-10): what a scene keeps its words above. */
export const DISPLAY_STRIP_PX = 40;

/**
 * Display mode's bottom strip: the waveform stands in for the progress bar
 * when peaks exist; the caller renders its plain bar otherwise. Quiet on
 * purpose — display mode is a face, not a console.
 */
export function DisplayWaveform({
  progress,
  duration,
  fallback,
  onSeek,
}: {
  progress: number;
  /** The track's seconds, for the hover's target time. */
  duration?: number;
  fallback: React.JSX.Element;
  /** A click on the strip seeks to that share of the track (like the Stream tab's panel). */
  onSeek?: (pct: number) => void;
}): React.JSX.Element {
  /** Where the pointer hovers over the strip: its share of the width, or null. */
  const [hover, setHover] = useState<number | null>(null);
  const enabled = useStore(
    (s) => s.settings.waveforms && s.settings.displayWaveform && s.settings.waveformSeen,
  );
  const ref = usePlayingFileRef();
  const analysis = usePeaks(
    enabled ? (ref?.serverUdn ?? null) : null,
    ref?.objectId ?? null,
    ref?.contentKey ?? null,
  );
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ready = analysis != null && analysis !== "loading";

  useEffect(() => {
    if (canvasRef.current && ready)
      draw(canvasRef.current, analysis, progress, { strip: true, style: "envelope" });
  }, [analysis, ready, progress]);

  // CONSTANT GEOMETRY: the strip's 40px band exists from first paint, with
  // the plain bar rendering at its foot until (unless) peaks arrive — the
  // waveform fades into reserved space instead of landing under the lyric
  // line mid-track (seen live, 2026-08-30).
  return (
    // z-10: the hover tip stands above the strip's band, where the scene canvases would
    // otherwise paint over it (they sit earlier in the DOM but are appended after mount)
    <div data-display-waveform className="absolute inset-x-0 bottom-0 z-10 h-10">
      {ready ? (
        <div
          className={cx("relative h-full px-3", onSeek && "cursor-pointer")}
          onMouseMove={
            onSeek
              ? (e) => {
                  const rect = canvasRef.current?.getBoundingClientRect();
                  if (!rect || rect.width <= 0) return;
                  setHover(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)));
                }
              : undefined
          }
          onMouseLeave={() => setHover(null)}
          onClick={
            onSeek
              ? (e) => {
                  const rect = canvasRef.current?.getBoundingClientRect();
                  if (!rect || rect.width <= 0) return;
                  const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                  holdSeek(pct);
                  onSeek(pct);
                }
              : undefined
          }
        >
          <canvas ref={canvasRef} className="w-full h-full block" />
          {hover != null && onSeek && (
            // the hover: a hairline where the pointer is and the time it would seek to, above
            // the strip (the strip is the seek bar here, so it says what a click would do)
            <>
              <div
                className="pointer-events-none absolute inset-y-0 w-px bg-ink/40"
                style={{ left: `calc(0.75rem + ${hover} * (100% - 1.5rem))` }}
              />
              <div
                data-display-seek-tip
                className="pointer-events-none absolute bottom-full mb-1.5 -translate-x-1/2 whitespace-nowrap rounded bg-panel/90 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-ink ring-1 ring-edge"
                style={{ left: `calc(0.75rem + ${hover} * (100% - 1.5rem))` }}
              >
                {duration != null ? fmtTime(hover * duration) : `${Math.round(hover * 100)}%`}
              </div>
            </>
          )}
        </div>
      ) : (
        fallback
      )}
    </div>
  );
}

/** The seek bar's keys, in shares of the track: the steps of the window's own playhead. */
const SEEK_KEYS = { min: 0, max: 1, step: 0.02 };
/** The keys at rest this long send their seek. */
const KEYS_REST_MS = 400;

/**
 * THE PAGE'S SEEK BAR (0.17.0, Display on other screens, step four): Display mode's strip, raised
 * above the page's buttons and grown to a finger's height while they show (display/PageTransport).
 * At the edge a brushing hand would jump the track, and on an iPad a sideways drag anywhere low on
 * the screen is the system's: it switches apps, and the page never hears the finger lift. So the
 * strip stays a picture at rest and only this bar seeks, the furthest of the controls from the
 * edge.
 * - The strip's own picture, the waveform where Display draws one, the plain line where it
 *   doesn't, with the played time at its start and the length at its end.
 * - A touch or a drag shows the time under the finger, the played part following it; ONE SEEK
 *   goes out when the finger lifts (`onSeek`), never a stream of them during a drag. A finger
 *   that slides off and is taken by the browser (a cancel) sends nothing.
 * - Only while `live` (the buttons up): a touch that lands while they are away does nothing.
 * - A lift that never came (a touch the system took) holds nothing up: the next touch is taken
 *   afresh, a capture lost without a lift lets go, sending nothing, and so do the buttons going
 *   (the page's minute lets go of a finger it never heard lift, display/touch), the finger's mark
 *   with them, so the bar never shows it at the next touch.
 * - A seek is for the track the finger went down in: one that changed before the lift (the track
 *   ended under the finger, or was skipped elsewhere) sends nothing, never a point in the next.
 * - FROM THE KEYBOARD (0.20.0): Tab reaches it while it is live, and a slider's keys
 *   (lib/sliderKeys) move the same mark, one seek once they rest, however many presses or however
 *   long a hold. As with the window's playhead, only when Tab brought someone there: after a click
 *   the arrows stay the page's own, the next track and the one before.
 */
export function PageSeekBar({
  live,
  onSeek,
  end,
}: {
  live: boolean;
  /** Seek to this many seconds from the track's start; resolves whether it was done. */
  onSeek(secs: number): Promise<boolean>;
  /** What stands at the bar's end, past the track's length (the page's heart). */
  end?: React.ReactNode;
}): React.JSX.Element | null {
  const enabled = useStore(
    (s) => s.settings.waveforms && s.settings.displayWaveform && s.settings.waveformSeen,
  );
  // the track's length, held through a moment without one (a skip's buffering): the bar is drawn
  // only where the source can seek, which needs a length, so a stale one is never long shown
  const heard = useStore((s) => s.playState?.metadata?.duration ?? null);
  const [duration, setDuration] = useState(heard);
  useEffect(() => {
    if (heard != null && heard > 0) setDuration(heard);
  }, [heard]);
  const ref = usePlayingFileRef();
  const analysis = usePeaks(
    enabled ? (ref?.serverUdn ?? null) : null,
    ref?.objectId ?? null,
    ref?.contentKey ?? null,
  );
  const played = useProgress();
  /** Where the finger is, as a share of the track, while one is down. */
  const [at, setAt] = useState<number | null>(null);
  const finger = useRef<number | null>(null);
  /** The track playing when the finger went down, or the first key (playingTrackKey). */
  const fingerOn = useRef("");
  /** The keys' seek, waiting for them to rest. */
  const keysRest = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const track = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ready = analysis != null && analysis !== "loading";
  const shown = at ?? played ?? 0;

  useEffect(() => {
    if (canvasRef.current && ready)
      draw(canvasRef.current, analysis, shown, { strip: true, style: "envelope" });
  }, [analysis, ready, shown]);
  // the buttons gone with a finger still down: its lift would send nothing, and its mark goes
  useEffect(() => {
    if (live) return;
    clearTimeout(keysRest.current);
    finger.current = null;
    setAt(null);
  }, [live]);
  useEffect(() => () => clearTimeout(keysRest.current), []);

  if (duration == null || duration <= 0) return null;
  const shareAt = (x: number): number | null => {
    const r = track.current?.getBoundingClientRect();
    if (!r || r.width <= 0) return null;
    return Math.max(0, Math.min(1, (x - r.left) / r.width));
  };
  const letGo = (): void => {
    clearTimeout(keysRest.current);
    finger.current = null;
    setAt(null);
  };
  /** The finger lifted, or the keys at rest, at this share of the track. */
  const seekThere = (pct: number | null): void => {
    letGo();
    if (pct == null || !live) return;
    if (playingTrackKey(useStore.getState().playState) !== fingerOn.current) return;
    holdSeek(pct);
    void onSeek(pct * duration).then((done) => {
      if (!done) seekHold = null;
    });
  };
  return (
    <div
      data-page-seek
      data-page-seek-live={live || undefined}
      className={cx(
        "flex h-12 w-[min(34rem,100%)] items-center gap-3 rounded-full bg-panel/75 px-4 shadow-lg ring-1 ring-edge backdrop-blur",
        // it rises to meet the finger as the buttons come, and settles as they go
        "transition-transform duration-300 ease-out motion-reduce:transition-none",
        live ? "translate-y-0" : "translate-y-3 motion-reduce:translate-y-0",
      )}
    >
      <span className="w-12 shrink-0 text-right font-mono text-[13px] tabular-nums text-ink">
        {fmtTime(shown * duration)}
      </span>
      <div
        ref={track}
        role="slider"
        aria-label="Seek"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(shown * duration)}
        aria-valuetext={fmtTime(shown * duration)}
        tabIndex={live ? 0 : -1}
        className="relative h-full min-w-0 flex-1 cursor-pointer touch-none"
        onKeyDown={(e) => {
          if (!live || finger.current != null || e.metaKey || e.ctrlKey || e.altKey) return;
          if (!document.documentElement.hasAttribute(KEYBOARD_NAV_ATTR)) return;
          const next = keyedValue(e.key, shown, SEEK_KEYS);
          if (next == null) return;
          // used here, so not the page's own arrow too (display/PageTransport keyVerb)
          e.preventDefault();
          if (at == null) fingerOn.current = playingTrackKey(useStore.getState().playState);
          setAt(next);
          clearTimeout(keysRest.current);
          keysRest.current = setTimeout(() => seekThere(next), KEYS_REST_MS);
        }}
        onPointerDown={(e) => {
          if (!live) return;
          if (e.pointerType === "mouse" && e.button !== 0) return;
          clearTimeout(keysRest.current);
          e.currentTarget.setPointerCapture(e.pointerId);
          finger.current = e.pointerId;
          fingerOn.current = playingTrackKey(useStore.getState().playState);
          setAt(shareAt(e.clientX));
        }}
        onPointerMove={(e) => {
          if (finger.current === e.pointerId) setAt(shareAt(e.clientX));
        }}
        onPointerUp={(e) => {
          if (finger.current !== e.pointerId) return;
          seekThere(shareAt(e.clientX) ?? at);
        }}
        onPointerCancel={letGo}
        onLostPointerCapture={(e) => {
          if (finger.current === e.pointerId) letGo();
        }}
      >
        {ready ? (
          <canvas ref={canvasRef} className="absolute inset-x-0 inset-y-2 block h-8 w-full" />
        ) : (
          <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-veil2">
            <div className="h-full rounded-full bg-accent" style={{ width: `${shown * 100}%` }} />
          </div>
        )}
        {at != null && (
          // the finger: a hairline where it is, and the time a lift would go to, above it
          <>
            <div
              className="pointer-events-none absolute inset-y-1 w-px bg-ink/60"
              style={{ left: `${at * 100}%` }}
            />
            <div
              data-page-seek-tip
              className="pointer-events-none absolute bottom-full mb-3 -translate-x-1/2 whitespace-nowrap rounded-md bg-panel/95 px-2 py-1 font-mono text-[15px] tabular-nums text-ink shadow-lg ring-1 ring-edge"
              style={{ left: `${at * 100}%` }}
            >
              {fmtTime(at * duration)}
            </div>
          </>
        )}
      </div>
      <span
        className={cx(
          "shrink-0 font-mono text-[13px] tabular-nums text-dim",
          end ? "min-w-9" : "w-12",
        )}
      >
        {fmtTime(duration)}
      </span>
      {end}
    </div>
  );
}

/** Under the album art on Now Playing: the waveform as pure form — playhead,
 *  no controls, absent (zero height) when the track has no peaks. */
export function NowPlayingWaveform(): React.JSX.Element | null {
  const enabled = useStore((s) => s.settings.waveforms && s.settings.waveformNowPlaying);
  const ref = usePlayingFileRef();
  const analysis = usePeaks(
    enabled ? (ref?.serverUdn ?? null) : null,
    ref?.objectId ?? null,
    ref?.contentKey ?? null,
  );
  const progress = useProgress();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ready = analysis != null && analysis !== "loading";

  useEffect(() => {
    // The envelope, like fullscreen: at art width its silhouette reads as
    // form; position shows as the played/unplayed split.
    if (canvasRef.current && ready)
      draw(canvasRef.current, analysis, progress, { strip: false, style: "envelope" });
  }, [analysis, ready, progress]);

  if (!ready) return null;
  return (
    <div data-np-waveform className="pt-5">
      <canvas ref={canvasRef} className="w-full h-16 block" />
      <div className="mt-2 text-center font-mono text-[10.5px] text-faint">
        peak {fmtDb(analysis.peakDb)}
        {FACT_SEP}rms {fmtDb(analysis.rmsDb)}
        {FACT_SEP}crest {fmtDb(analysis.crestDb)}
        {analysis.lufs != null && `${FACT_SEP}${fmtLufs(analysis.lufs)}`}
      </div>
    </div>
  );
}

/**
 * The Info modal's waveform, directly under the header — the contemplation
 * surface the under-art envelope was made for. Shown when the analysis is
 * KNOWN; otherwise an Analyze audio button stands in its place (the album
 * menu's verb, so the vocabulary stays one). Absence renders as an offer.
 * THE PLACEMENT RULE (2026-09-01): the waveform lives directly beneath the
 * art wherever a track is being studied — Now Playing (for those who turn
 * it on), the Stream tab, and here. The stats row is peak/RMS/crest only:
 * measurements of the picture. DR is a fact about the master and lives with
 * the file facts (the header chips, the Format rows) — one home per fact.
 */
export function InfoWaveform({
  state,
  partial = null,
  onAnalyze,
  serverUdn = null,
  objectId = null,
}: {
  state: KnownAnalysis;
  /** What Analyze has measured so far, while the file arrives. */
  partial?: Analysis | null;
  onAnalyze(): void;
  /** The file's location, for why it has no waveform (absentLine). */
  serverUdn?: string | null;
  objectId?: string | null;
}): React.JSX.Element | null {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const shown = state === "loading" ? partial : state != null && state !== "unknown" ? state : null;
  useEffect(() => {
    // A study view, not a playhead: the whole envelope wears the "played"
    // brightness (progress 1) — nothing here is dim for being unheard.
    if (canvasRef.current && shown)
      draw(canvasRef.current, shown, 1, { strip: false, style: "envelope" });
  }, [shown]);

  if (state === "loading" && !partial) return null;
  return (
    <div className="mt-4" data-info-waveform>
      <div className="microlabel mb-1.5">waveform</div>
      {state === "unknown" ? (
        <button
          data-info-analyze
          onClick={onAnalyze}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg ring-1 ring-edge bg-panel/80 text-[12px] text-dim hover:text-ink hover:bg-veil transition-colors"
        >
          <AudioLines size={13} /> Analyze audio
        </button>
      ) : state === null ? (
        <AbsentLine serverUdn={serverUdn} objectId={objectId} onRetry={onAnalyze} />
      ) : state === "loading" ? (
        // the file still arriving (0.14.0): drawn so far, how far in place of the figures
        <>
          <canvas ref={canvasRef} className="w-full h-16 block" />
          {partial?.partial && <MeasuringLine at={partial.partial} />}
        </>
      ) : (
        <>
          <canvas ref={canvasRef} className="w-full h-16 block" />
          <div className="mt-1.5 flex items-center gap-2">
            <div className="min-w-0 flex-1 font-mono text-[10.5px] text-faint">
              peak {fmtDb(state.peakDb)}
              {FACT_SEP}rms {fmtDb(state.rmsDb)}
              {FACT_SEP}crest {fmtDb(state.crestDb)}
              {state.lufs != null && `${FACT_SEP}${fmtLufs(state.lufs)}`}
            </div>
            {/* AN EARLIER VERSION'S MEASUREMENT (0.12.0, a way to re-measure one
                track): the verb that measures it again, an icon at the end of the measurements'
                line with the reason in its tip, taking no row of its own; its tempo
                and key are said meanwhile only while they still stand (shared/model's
                currentFeatures) */}
            {state.outdated && (
              <button
                data-info-outdated
                data-info-analyze
                onClick={onAnalyze}
                aria-label="Analyze audio again"
                data-tip="Measured by an earlier version of TastyTunes. Analyze audio again."
                // no transition inside the frosted shell: the shell fades as a whole
                className="tip-top tip-end -my-1 shrink-0 rounded-md p-1 text-dim hover:bg-veil2 hover:text-ink"
              >
                <AudioLines size={14} />
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * DR as a format chip — the .badge grammar, band-tinted. Its HOME is with
 * the file facts, because DR is a property of the master beside codec, rate
 * and depth: Now Playing's chip row, both Info modals' header chips, the
 * Format sections' Dynamic range row. Never a second time beside a waveform
 * (one home per fact).
 */
/** The album's (or track's) integrated loudness as a chip beside DR — neutral
 *  tone: a loudness is a fact about a master, not a verdict. */
export function LufsChip({ lufs }: { lufs: number }): React.JSX.Element {
  return (
    <span
      className="badge tip-wide tip-bottom"
      data-lufs-chip
      data-tip="Integrated loudness (EBU R128 / ITU-R BS.1770), gated across the whole album"
    >
      {fmtLufs(lufs)}
    </span>
  );
}

export function DrChip({
  dr,
  of,
  tipEnd = false,
}: {
  dr: number;
  /** Whose DR it is, said in its tip. */
  of: DrOf;
  /** The chip ends its row (Now Playing's format row): its wide tip grows leftward from the
   *  chip's right edge, so it stays inside the screen however the row is aligned. */
  tipEnd?: boolean;
}): React.JSX.Element | null {
  if (dr <= 0) return null;
  const { tone, ink, word } = drTone(dr);
  return (
    <span
      className={`badge tip-wide tip-bottom${tipEnd ? " tip-end" : ""}`}
      data-dr-chip
      data-tip={drTip(of, word)}
      style={{
        color: ink,
        borderColor: `color-mix(in srgb, ${tone} 45%, transparent)`,
        backgroundColor: `color-mix(in srgb, ${tone} 10%, transparent)`,
      }}
    >
      {`DR${dr}`}
    </span>
  );
}

/** Now Playing's format row wears the playing track's DR — at the END of the
 *  chips, before the lamp: a verdict about the master beside the verdict
 *  about the signal, facts first, the lamp still the row's closing mark; a
 *  late arrival nudges only the lamp. */
export function PlayingDrChip(): React.JSX.Element | null {
  const dr = usePlayingDr();
  return dr == null ? null : <DrChip dr={dr} of="track" tipEnd />;
}

/** The seek bar's waveform track — the marquee consumer, previewed. Returns
 *  a track renderer for the Slider when both toggles allow and the playing
 *  track has peaks; null falls the bar back to its plain line. */
export function useSeekWaveform(): ((shown: number) => React.JSX.Element) | null {
  const enabled = useStore((s) => s.settings.waveforms && s.settings.waveformSeekBar);
  const ref = usePlayingFileRef();
  const analysis = usePeaks(
    enabled ? (ref?.serverUdn ?? null) : null,
    ref?.objectId ?? null,
    ref?.contentKey ?? null,
  );
  if (!enabled || analysis == null || analysis === "loading") return null;
  const track = (shown: number): React.JSX.Element => (
    <SeekTrack analysis={analysis} shown={shown} />
  );
  return track;
}

function SeekTrack({ analysis, shown }: { analysis: Analysis; shown: number }): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    // Bars stay for the CONTROL — segments read as grabbable — but at the
    // pre-upgrade density: ~2.25px pitch reproduces the 240-bucket look at
    // the bar's usual width; the finer pitch read as busy.
    if (canvasRef.current)
      draw(canvasRef.current, analysis, shown, { strip: true, style: "bars", pitch: 2.25 });
  }, [analysis, shown]);
  const p = analysis.partial;
  return (
    <canvas
      ref={canvasRef}
      className="w-full h-8 block"
      data-seek-waveform
      data-seek-waveform-partial={p ? Math.round((p.ready / p.of) * 100) : undefined}
    />
  );
}
