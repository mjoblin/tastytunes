import { useMemo } from "react";
import { STRIP_BAND_EDGES_HZ } from "@shared/analysisCodec";
import { tt } from "@/api";
import { useStore } from "@/store";
import { cx, fmtTime } from "@/lib/format";
import { usePlayingAnalysis, type Analysis } from "@/components/media/waveformAnalysis";
import { drTone } from "@/components/media/Waveform";

/**
 * THE TRACK'S SHAPE AND ITS MEASURES (0.18.0, Liner Notes step 2), the right leaf's local part:
 * the song's own waveform with its loudest stretches shaded and the playhead on it, a click
 * jumping there; then the measured panel: loudness and its range, true peak, DR with the method
 * named (never a DR alone as a verdict), the tonal balance across the strip's six bands, and the
 * stereo width. All from the file's own analysis, measured as it plays (or by Analyze audio).
 */
export function TrackMeasures(): React.JSX.Element | null {
  const waveforms = useStore((s) => s.settings.waveforms);
  const analysis = usePlayingAnalysis(waveforms);
  if (!waveforms || analysis == null) return null;
  if (analysis === "loading")
    return (
      <div className="text-[12.5px] text-faint motion-safe:animate-pulse" data-liner-measuring>
        Measuring the track…
      </div>
    );
  return (
    <>
      <SongShape analysis={analysis} />
      {!analysis.partial && <MeasuredPanel analysis={analysis} />}
    </>
  );
}

/** The waveform's width in the drawing's own units (the SVG scales it to the leaf). */
const W = 1000;
const H = 84;
/** A stretch is loud when its level is in the track's top fifth. */
const LOUD_SHARE = 0.8;

function SongShape({ analysis }: { analysis: Analysis }): React.JSX.Element {
  const position = useStore((s) => s.playhead?.secs ?? null);
  const duration = useStore((s) => s.playState?.metadata?.duration ?? null);
  const { peakPath, rmsPath, loud } = useMemo(() => shapeOf(analysis), [analysis]);
  const at = position != null && duration ? Math.min(position / duration, 1) : null;
  const seek = (e: React.MouseEvent<HTMLDivElement>): void => {
    if (!duration) return;
    const r = e.currentTarget.getBoundingClientRect();
    const f = Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1);
    void tt.command({ type: "seek", positionSecs: f * duration });
  };
  return (
    <section className="flex flex-col gap-1 pt-4" data-liner-shape>
      <div className="microlabel text-dim">The shape of the song</div>
      <div
        className="relative h-[84px] cursor-pointer"
        onClick={seek}
        role="slider"
        aria-label="Song position"
        aria-valuemin={0}
        aria-valuemax={duration ?? 0}
        aria-valuenow={position ?? 0}
        tabIndex={-1}
      >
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
      </div>
      {duration != null && (
        <div className="flex justify-between font-mono text-[10px] text-faint tabular-nums">
          <span>0:00</span>
          <span>{fmtTime(duration / 2)}</span>
          <span>{fmtTime(duration)}</span>
        </div>
      )}
      <div className="text-[12.5px] text-dim">
        The shaded parts are the loudest. Click to jump there.
      </div>
    </section>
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
        <Card label="Dynamic range" value={`DR${dr}`} bad={dr <= 7}>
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

/** The tonal balance: each band's mean level over the track, in the strip's own scale (decibels
 *  above its floor, a byte a frame), as a share of the loudest band's. A picture of the balance,
 *  not a linear energy share: a band 20 dB down draws at about half the height. */
function bandBalance(a: Analysis): number[] | null {
  const s = a.strip;
  if (!s || s.bands.length === 0) return null;
  const k = STRIP_BAND_EDGES_HZ.length - 1;
  const sums = new Array<number>(k).fill(0);
  const frames = Math.floor(s.bands.length / k);
  for (let f = 0; f < frames; f++) for (let b = 0; b < k; b++) sums[b] += s.bands[f * k + b];
  const top = Math.max(...sums);
  return top > 0 ? sums.map((v) => v / top) : null;
}

/** The track's stereo width, 0 mono to 1 wide, averaged over its frames. */
function stereoWidth(a: Analysis): number | null {
  const w = a.features?.stereo?.width;
  if (!w || w.length === 0) return null;
  let sum = 0;
  for (const v of w) sum += v;
  return sum / w.length;
}
