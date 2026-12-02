import { useEffect, useMemo, useState } from "react";
import { audioAnalysisKey, type MediaNode, type TrackOnCopy } from "@shared/model";
import { unb64 } from "@shared/analysisCodec";
import { tt } from "@/api";
import { analyzedKeys } from "@/lib/audioAnalysis";
import { useStore } from "@/store";
import { cx, fmtTime } from "@/lib/format";
import { playTrackAt } from "@/lib/mediaActions";
import { onDisplayPage } from "@/lib/onDisplayPage";
import { usePlayingDr } from "@/components/media/waveformAnalysis";
import type { LinerSubject } from "./useLinerSubject";

/**
 * THE ALBUM AS A RIDGELINE (0.18.0, Liner Notes step 2): each track's loudness from start to
 * finish as one line, the album's tracks stacked in order, the playing one in the accent. A track
 * mastered flat and loud shows as a slab; one with room in it rises and falls. A click on a line
 * plays that track from that moment; under the pointer, a line at that moment with its time says
 * where a click would start it. Read from each track's stored analysis (its feature strip's
 * loudness, a byte a frame); a track not measured yet is a dashed line until it is.
 */
export function AlbumRidge({
  subject,
  copy,
  lines,
}: {
  subject: LinerSubject;
  copy: TrackOnCopy;
  /** Each track's loudness (useAlbumLoudness), read by the section the ridgeline sits in. */
  lines: Array<Float32Array | null> | null;
}): React.JSX.Element | null {
  const playing = subject.playing ? copy.at : -1;
  // where a click would start: the row and the share of its track under the pointer
  const [hover, setHover] = useState<{ row: number; frac: number } | null>(null);
  if (!ridgeDrawn(copy, lines)) return null;
  const n = copy.tracks.length;
  const H = TOP + n * ROW + AMP / 2;
  const { lo, hi } = range(lines);
  // a second screen only looks (decision 0018): a line plays nothing there, so offers nothing
  const plays = !onDisplayPage();
  const svgOf = (e: React.MouseEvent<SVGElement>): SVGSVGElement | null =>
    e.currentTarget instanceof SVGSVGElement ? e.currentTarget : e.currentTarget.ownerSVGElement;
  const fracAt = (e: React.MouseEvent<SVGElement>): number => {
    const r = svgOf(e)?.getBoundingClientRect();
    return r ? Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1) : 0;
  };
  // THE LINE UNDER THE POINTER, not the row: a line rises into the rows above its own (a
  // ridgeline), so the one nearest the pointer at that moment is the one meant, within a row
  const lineAt = (e: React.MouseEvent<SVGElement>): { row: number; frac: number } | null => {
    const r = svgOf(e)?.getBoundingClientRect();
    if (!r) return null;
    const frac = fracAt(e);
    const y = e.clientY - r.top;
    let row = -1;
    let dist = Infinity;
    lines.forEach((l, i) => {
      const base = TOP + (i + 1) * ROW;
      const v = l ? l[Math.round(frac * (l.length - 1))] : null;
      const at = v == null ? base : base - Math.max(0, (v - lo) / Math.max(hi - lo, 1e-6)) * AMP;
      const d = Math.abs(y - at);
      // the later line drawn over the earlier where they meet
      if (d <= dist) {
        row = i;
        dist = d;
      }
    });
    return row >= 0 && dist <= ROW ? { row, frac } : null;
  };
  const pick = (i: number, e: React.MouseEvent<SVGRectElement>): void => {
    if (!plays) return;
    // the line under the pointer where one is, else the row clicked
    const at = lineAt(e) ?? { row: i, frac: fracAt(e) };
    void playTrackAt(copy.album, copy.tracks[at.row], at.frac, at.row === playing);
  };
  const hovered = hover && plays ? copy.tracks[hover.row] : null;
  return (
    <section className="liner-arrives flex flex-col gap-[11px] pt-3" data-liner-ridge>
      <div className="microlabel text-dim">The shape of every track</div>
      <div className="grid grid-cols-[minmax(96px,150px)_minmax(0,1fr)] gap-x-2.5">
        <div style={{ paddingTop: TOP + ROW - 13 }}>
          {copy.tracks.map((t, i) => (
            <div
              key={t.id}
              className={cx(
                "h-[17px] flex items-end gap-[7px] text-[11.5px] leading-none whitespace-nowrap overflow-hidden",
                i === playing
                  ? "text-accent"
                  : hovered && hover?.row === i
                    ? "text-ink"
                    : "text-dim",
              )}
            >
              <em className="not-italic font-mono text-[9.5px] text-faint w-3.5 text-right flex-none">
                {t.trackNumber ?? i + 1}
              </em>
              <span className="truncate">{t.title}</span>
            </div>
          ))}
        </div>
        <div className="relative min-w-0">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            className={cx("w-full block", hover && plays && "cursor-pointer")}
            style={{ height: H }}
            role="img"
            aria-label="Each track's loudness from start to finish"
            onMouseMove={plays ? (e) => setHover(lineAt(e)) : undefined}
            onMouseLeave={() => setHover(null)}
          >
            {lines.map((l, i) => {
              const base = TOP + (i + 1) * ROW;
              const on = i === playing;
              const near = !on && hovered != null && hover?.row === i;
              if (!l)
                return (
                  <line
                    key={i}
                    x1={0}
                    x2={W}
                    y1={base}
                    y2={base}
                    strokeDasharray="4 6"
                    vectorEffect="non-scaling-stroke"
                    className="stroke-faint/50"
                  />
                );
              const pts = Array.from(l, (v, j) => {
                const x = (j / (l.length - 1)) * W;
                const y = base - Math.max(0, (v - lo) / Math.max(hi - lo, 1e-6)) * AMP;
                return `${x.toFixed(1)} ${y.toFixed(1)}`;
              });
              return (
                <g key={i}>
                  <path
                    d={`M0 ${base} L${pts.join(" L")} L${W} ${base} Z`}
                    className="fill-ink/[0.035]"
                  />
                  <path
                    d={`M${pts.join(" L")}`}
                    fill="none"
                    vectorEffect="non-scaling-stroke"
                    strokeWidth={on || near ? 1.8 : 1.1}
                    className={on ? "stroke-accent" : near ? "stroke-ink" : "stroke-dim/70"}
                  />
                </g>
              );
            })}
            {copy.tracks.map((t, i) => (
              <rect
                key={t.id}
                x={0}
                y={TOP + i * ROW}
                width={W}
                height={ROW}
                fill="transparent"
                onClick={(e) => pick(i, e)}
                data-liner-ridge-row={i}
              />
            ))}
          </svg>
          {hover && hovered && (
            <div
              className="pointer-events-none absolute w-px bg-accent/80"
              style={{
                left: `${hover.frac * 100}%`,
                top: TOP + (hover.row + 1) * ROW - AMP,
                height: AMP + 3,
              }}
              data-liner-ridge-at={hover.row}
            >
              <span
                className="absolute bottom-full mb-1 rounded-md bg-raised px-1.5 py-0.5 font-mono text-[10px] leading-none text-ink ring-1 ring-edge2 tabular-nums whitespace-nowrap"
                style={{
                  transform: `translateX(${hover.frac < 0.08 ? "0" : hover.frac > 0.92 ? "-100%" : "-50%"})`,
                }}
              >
                {fmtTime(Math.round((hovered.durationSecs ?? 0) * hover.frac))}
              </span>
            </div>
          )}
        </div>
      </div>
      <div className="text-[12.5px] text-dim">
        {plays
          ? "Each line is one track's loudness from start to finish. Click anywhere on a line to play that track from that point."
          : "Each line is one track's loudness from start to finish."}
      </div>
    </section>
  );
}

/** The drawing's width in its own units, the space above the first line, each line's row and the
 *  height its loudest moment rises to (lines overlap the rows above, as a ridgeline does). */
const W = 1000;
const TOP = 28;
const ROW = 17;
const AMP = 40;
/** Points kept of each track's loudness. */
const POINTS = 160;

function range(lines: ReadonlyArray<Float32Array | null>): { lo: number; hi: number } {
  let lo = Infinity;
  let hi = -Infinity;
  for (const l of lines)
    if (l)
      for (const v of l) {
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
  return { lo: Number.isFinite(lo) ? lo : 0, hi: Number.isFinite(hi) ? hi : 1 };
}

/** Each track's loudness, POINTS long (the frames' mean over each stretch), from its stored
 *  analysis; null for a track not measured. Read again as a sweep ends, main remakes the
 *  summaries, or the playing track finishes measuring. */
/** Whether there is a ridgeline to draw: two tracks or more, one measured. */
export function ridgeDrawn(
  copy: TrackOnCopy | null,
  lines: Array<Float32Array | null> | null,
): lines is Array<Float32Array | null> {
  return !!copy && copy.tracks.length >= 2 && !!lines && lines.some((l) => l != null);
}

/** Each measured track's loudness line, by its analysis key: a measured track's line doesn't
 *  change, so it is read once a session (and let go once the track is no longer measured). */
const loudLines = new Map<string, Float32Array>();

export function useAlbumLoudness(tracks: readonly MediaNode[]): Array<Float32Array | null> | null {
  const epoch = useStore((s) => s.analysisStatsEpoch);
  const sweeping = useStore((s) => s.analysisProgress != null);
  const playingDr = usePlayingDr();
  const keys = useMemo(() => tracks.map((t) => audioAnalysisKey(t)), [tracks]);
  const sig = keys.join("\u0000");
  // kept with the tracks they were read for: another album's lines are never drawn under these
  const [got, setGot] = useState<{ sig: string; lines: Array<Float32Array | null> } | null>(null);
  useEffect(() => {
    // no album (an artist held, a stream): nothing to read
    if (!sig) return;
    let stale = false;
    const list = sig.split("\u0000");
    // which tracks are measured, from the store's index alone (analyzedKeys); a track's loudness
    // strip is read only the first time it is (a track measured as the album plays read every one
    // again), the strips alone in one ask (audioLoudMany, a second screen's read as well: its own
    // analysis reads reach only the playing track, so the shape waited for each to play there)
    void analyzedKeys(list)
      .then(async (measured) => {
        const known = new Set(measured);
        for (const k of list) if (!known.has(k)) loudLines.delete(k);
        const wanted = list.filter((k) => known.has(k) && !loudLines.has(k));
        const strips: Record<string, string> = wanted.length
          ? await tt.audioLoudMany(wanted).catch(() => ({}))
          : {};
        for (const [k, loud] of Object.entries(strips)) {
          const line = downsample(unb64(loud));
          if (line) loudLines.set(k, line);
        }
        return list.map((k) => (known.has(k) ? (loudLines.get(k) ?? null) : null));
      })
      .then((lines) => {
        if (!stale) setGot({ sig, lines });
      });
    return () => {
      stale = true;
    };
  }, [sig, epoch, sweeping, playingDr]);
  return sig && got?.sig === sig ? got.lines : null;
}

function downsample(frames: Uint8Array): Float32Array | null {
  if (frames.length < 2) return null;
  const out = new Float32Array(POINTS);
  for (let j = 0; j < POINTS; j++) {
    const a = Math.floor((j / POINTS) * frames.length);
    const b = Math.max(a + 1, Math.floor(((j + 1) / POINTS) * frames.length));
    let sum = 0;
    for (let i = a; i < b; i++) sum += frames[i];
    out[j] = sum / (b - a);
  }
  return out;
}
