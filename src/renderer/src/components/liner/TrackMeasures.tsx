import { useMemo } from "react";
import { meanOf, STRIP_BAND_EDGES_HZ, toneOf } from "@shared/analysisCodec";
import { audioAnalysisKey, type MediaNode } from "@shared/model";
import { useStore } from "@/store";
import { cx, fmtTime } from "@/lib/format";
import { usePeaks, usePlayingAnalysis, type Analysis } from "@/components/media/waveformAnalysis";
import { drTone } from "@/lib/drTone";
import { Slider } from "@/components/controls/Slider";
import { useTransport } from "@/components/playback/Transport";
import { usePlayhead } from "@/hooks/usePlayhead";
import { useSeekScrub } from "@/hooks/useSeekScrub";
import { useWidth } from "@/hooks/useWidth";
import { onDisplayPage } from "@/lib/onDisplayPage";
import { useSeekHere } from "@/lib/pageSeek";
import { minutesNamed } from "./axisLabels";

/**
 * THE TRACK'S SHAPE AND ITS MEASURES (0.18.0, Liner Notes step 2), the right leaf's local part:
 * the song's own waveform with its loudest stretches shaded and the playhead on it, a seek bar as
 * the playback bar's is (its slider and its seek, the time shown where a click lands); then the
 * measured panel: loudness and its range, true peak, DR with the method
 * named (never a DR alone as a verdict), the tonal balance across the strip's six bands, and the
 * stereo width. All from the file's own analysis, measured as it plays (or by Analyze audio).
 */
export function TrackMeasures(): React.JSX.Element | null {
  const waveforms = useStore((s) => s.settings.waveforms);
  const analysis = usePlayingAnalysis(waveforms);
  if (!waveforms) return null;
  return <Measures analysis={analysis} shape={(a) => <SongShape analysis={a} />} />;
}

/** A track held that isn't playing (0.19.0): the same shape and measures from its library file,
 *  measured now if it never was, with no playhead on it and nothing to seek. */
export function HeldMeasures({ track }: { track: MediaNode }): React.JSX.Element | null {
  const waveforms = useStore((s) => s.settings.waveforms);
  const analysis = usePeaks(
    waveforms ? (track.serverUdn ?? null) : null,
    track.id,
    audioAnalysisKey(track),
  );
  if (!waveforms) return null;
  return (
    <Measures
      analysis={analysis}
      shape={(a) => (
        <section className="flex flex-col gap-1 pt-4" data-liner-shape="still">
          <div className="relative h-[84px]">
            <ShapeDrawing analysis={a} at={null} />
          </div>
          <TimesUnder duration={track.durationSecs ?? null} />
        </section>
      )}
    />
  );
}

function Measures({
  analysis,
  shape,
}: {
  analysis: Analysis | null | "loading";
  shape: (a: Analysis) => React.ReactNode;
}): React.JSX.Element | null {
  if (analysis == null) return null;
  if (analysis === "loading")
    return (
      <div className="text-[12.5px] text-faint motion-safe:animate-pulse" data-liner-measuring>
        Measuring the track…
      </div>
    );
  return (
    <>
      {shape(analysis)}
      {!analysis.partial && <MeasuredPanel analysis={analysis} />}
    </>
  );
}

/** The waveform's width in the drawing's own units (the SVG scales it to the leaf). */
const W = 1000;
const H = 84;
/** How far above or below the waveform a finger lets its scrub go, on a second screen. */
const DRAG_AWAY_PX = 48;
/** A stretch is loud when its level is in the track's top fifth. */
const LOUD_SHARE = 0.8;

function SongShape({ analysis }: { analysis: Analysis }): React.JSX.Element {
  // the playback bar's own seek: the time where a click lands on hover, a drag that scrubs, the
  // keys after Tab, and the hold until the streamer's playhead catches up (useSeekScrub)
  const { position, duration } = usePlayhead();
  const t = useTransport(duration);
  // a second screen seeks where the app lets it steer, as its lyric lines do (lib/pageSeek), one
  // seek as the finger lifts (the scrub's commit), the page's own bar's way
  const page = onDisplayPage();
  const pageSeek = useSeekHere();
  const seek = page ? (secs: number): void => pageSeek?.(secs) : t.seek;
  const { shownPosition, slider } = useSeekScrub(position, duration, seek);
  return (
    <section className="flex flex-col gap-1 pt-4" data-liner-shape>
      <Slider
        value={duration ? shownPosition / duration : 0}
        disabled={!t.canSeek || !duration || (page && !pageSeek)}
        ariaLabel="Track position"
        keysAfterTab
        // on a tablet a finger taken well above or below lets the scrub go, and lifts to no seek
        cancelAway={page ? DRAG_AWAY_PX : undefined}
        scrubLabel={duration ? (v) => fmtTime(v * duration) : undefined}
        trackHeight="h-[84px]"
        track={(shown) => <ShapeDrawing analysis={analysis} at={duration != null ? shown : null} />}
        {...slider}
      />
      <TimesUnder duration={duration} />
    </section>
  );
}

/** The waveform itself, its loudest stretches shaded, and the playhead where there is one. */
function ShapeDrawing({
  analysis,
  at,
}: {
  analysis: Analysis;
  /** How far through the playhead stands, 0 to 1; null for none. */
  at: number | null;
}): React.JSX.Element {
  const { peakPath, rmsPath, loud } = useMemo(() => shapeOf(analysis), [analysis]);
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      className="absolute inset-0 w-full h-full"
    >
      {loud.map(([a, b]) => (
        <rect key={a} x={a} y={0} width={b - a} height={H} className="fill-accent/20" />
      ))}
      <path d={peakPath} className="fill-dim/35" />
      <path d={rmsPath} className="fill-ink/70" />
      {at != null && (
        <line
          x1={at * W}
          x2={at * W}
          y1={0}
          y2={H}
          className="stroke-accent"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  );
}

/** The start and the end, in time, under the waveform, and every whole minute between them there is
 *  room for (axisLabels). */
function TimesUnder({ duration }: { duration: number | null }): React.JSX.Element | null {
  const [attach, width] = useWidth();
  if (duration == null) return null;
  return (
    <div
      ref={attach}
      className="relative flex justify-between font-mono text-[10px] text-faint tabular-nums"
      data-liner-times
    >
      <span>{fmtTime(0)}</span>
      {minutesNamed(duration, width, fmtTime).map((at) => (
        <span
          key={at}
          className="absolute -translate-x-1/2"
          style={{ left: `${(at / duration) * 100}%` }}
        >
          {fmtTime(at)}
        </span>
      ))}
      <span>{fmtTime(duration)}</span>
    </div>
  );
}

/** The envelopes as mirrored areas about the middle, and the loud stretches as spans. */
function shapeOf(a: Analysis): {
  peakPath: string;
  rmsPath: string;
  loud: Array<[number, number]>;
} {
  const n = a.partial ? a.partial.ready : a.peak.length;
  const of = a.partial ? a.partial.of : a.peak.length;
  const x = (i: number): number => (i / Math.max(of - 1, 1)) * W;
  const area = (env: Float32Array): string => {
    if (n === 0) return "";
    let top = `M0 ${H / 2}`;
    let bottom = "";
    for (let i = 0; i < n; i++) {
      const v = Math.min(env[i] ?? 0, 1) * (H / 2);
      top += ` L${x(i).toFixed(1)} ${(H / 2 - v).toFixed(1)}`;
      bottom = ` L${x(i).toFixed(1)} ${(H / 2 + v).toFixed(1)}` + bottom;
    }
    return `${top}${bottom} Z`;
  };
  const levels = Array.from(a.rms.subarray(0, n));
  const sorted = [...levels].sort((p, q) => p - q);
  const bar = sorted[Math.floor(sorted.length * LOUD_SHARE)] ?? Infinity;
  const loud: Array<[number, number]> = [];
  let from = -1;
  levels.forEach((v, i) => {
    if (v >= bar && from < 0) from = i;
    if ((v < bar || i === levels.length - 1) && from >= 0) {
      loud.push([x(from), x(i)]);
      from = -1;
    }
  });
  return { peakPath: area(a.peak), rmsPath: area(a.rms), loud };
}

function MeasuredPanel({ analysis }: { analysis: Analysis }): React.JSX.Element {
  const bands = useMemo(() => bandBalance(analysis), [analysis]);
  const width = useMemo(() => stereoWidth(analysis), [analysis]);
  const over = analysis.truePeakDb != null && analysis.truePeakDb > 0;
  const dr = analysis.dr > 0 ? analysis.dr : null;
  return (
    <section
      className="grid grid-cols-[repeat(auto-fit,minmax(122px,1fr))] gap-2.5 pt-4"
      data-liner-measured
    >
      {analysis.lufs != null && (
        <Card label="Loudness" value={analysis.lufs.toFixed(1)} unit="LUFS">
          {analysis.lra != null && `range ${analysis.lra.toFixed(1)} LU`}
        </Card>
      )}
      {analysis.truePeakDb != null && (
        <Card
          label="True peak"
          value={`${analysis.truePeakDb > 0 ? "+" : ""}${analysis.truePeakDb.toFixed(1)}`}
          unit="dBTP"
          bad={over}
        >
          {over ? "goes over full scale" : "stays under full scale"}
        </Card>
      )}
      {dr != null && (
        <Card label="Dynamic range" value={`DR${dr}`} bad={drTone(dr).word === "compressed"}>
          {drTone(dr).word}, by the DR database's method
        </Card>
      )}
      {bands && (
        <Card label="Tonal balance">
          <div className="flex items-end gap-1 h-[30px]" aria-hidden>
            {bands.map((b, i) => (
              <i
                key={i}
                className="flex-1 bg-accent/85 rounded-t-[2px]"
                style={{ height: `${Math.max(b * 100, 4)}%` }}
              />
            ))}
          </div>
          {`${STRIP_BAND_EDGES_HZ[0]} Hz to ${STRIP_BAND_EDGES_HZ[STRIP_BAND_EDGES_HZ.length - 1] / 1000} kHz`}
        </Card>
      )}
      {width != null && (
        <Card label="Stereo width">
          <div className="relative h-2 rounded bg-edge2 my-[11px]" aria-hidden>
            <i
              className="absolute inset-y-0 rounded bg-accent"
              style={{ left: `${(1 - width) * 50}%`, right: `${(1 - width) * 50}%` }}
            />
          </div>
          {width < 0.15
            ? "nearly mono"
            : width < 0.35
              ? "narrow"
              : width < 0.6
                ? "about half the field"
                : "wide"}
        </Card>
      )}
    </section>
  );
}

function Card({
  label,
  value,
  unit,
  bad = false,
  children,
}: {
  label: string;
  value?: string;
  /** The value's unit, set smaller beside it so a figure stays on its line. */
  unit?: string;
  bad?: boolean;
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="ring-1 ring-edge rounded-[10px] px-[11px] py-2.5 bg-veil flex flex-col gap-[5px] min-w-0">
      <div className="microlabel text-dim">{label}</div>
      {value && (
        <b
          className={cx(
            "font-mono font-medium text-[17px] leading-[1.1] tabular-nums",
            bad ? "text-alert" : "text-ink",
          )}
        >
          {value}
          {unit && <span className="ml-1 text-[11px] font-normal text-dim">{unit}</span>}
        </b>
      )}
      {children && <small className="text-[11.5px] leading-[1.35] text-faint">{children}</small>}
    </div>
  );
}

/** The track's tonal balance (shared/analysisCodec toneOf, one home with the album comparison). */
const bandBalance = (a: Analysis): number[] | null => toneOf(a.strip?.bands);

/** The track's stereo width, 0 mono to 1 wide, averaged over its frames. */
const stereoWidth = (a: Analysis): number | null => meanOf(a.features?.stereo?.width);
