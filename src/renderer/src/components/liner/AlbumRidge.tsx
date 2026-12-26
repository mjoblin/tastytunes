import { useEffect, useId, useMemo, useState } from "react";
import { audioAnalysisKey, trackPosition, type MediaNode, type TrackOnCopy } from "@shared/model";
import { unb64 } from "@shared/analysisCodec";
import { tt } from "@/api";
import { analyzedKeys } from "@/lib/audioAnalysis";
import { useStore } from "@/store";
import { cx, fmtTime } from "@/lib/format";
import { playTrackAt } from "@/lib/mediaActions";
import { onDisplayPage, touchSized } from "@/lib/onDisplayPage";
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
  // A TRACK PICKED BY A TOUCH (0.18.0): where a line plays nothing (a second screen, or an album
  // not playing), a touch on a line or a name picks that track, its line drawn whole on top and
  // its name lit, a second touch letting it go: three states, the playing one, the picked one and
  // the rest. Kept with the album it was picked on
  const [picked, setPicked] = useState<{ album: string; row: number } | null>(null);
  const maskId = useId().replace(/[^\w-]/g, "");
  // a finger's rows on a second screen, the window's own in the window
  const touch = touchSized();
  // each line's drawing worked out once for the album (a hover redraws, these stay)
  const shape = useMemo(() => (lines ? ridgeShape(lines, ridgeSize(touch)) : null), [lines, touch]);
  if (!ridgeDrawn(copy, lines) || !shape) return null;
  const n = copy.tracks.length;
  const { ROW, AMP, TOP, LABEL } = ridgeSize(touch);
  const H = TOP + n * ROW + AMP / 2;
  const { rise } = shape;
  const chosen = picked?.album === copy.album.id ? picked.row : null;
  const choose = (row: number): void =>
    setPicked(chosen === row ? null : { album: copy.album.id, row });
  // a line moves within what plays, so only on the playing album (lib/queueJump), and a second
  // screen only looks (decision 0018): a line plays nothing there, so offers nothing
  const plays = !onDisplayPage() && subject.playing === true;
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
      const at = v == null ? base : base - rise(v);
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
    // the line under the pointer where one is, else the row clicked
    const at = lineAt(e) ?? { row: i, frac: fracAt(e) };
    if (!plays) return choose(at.row);
    void playTrackAt(copy.album, copy.tracks[at.row], at.frac, at.row === playing);
  };
  const hovered = hover && plays ? copy.tracks[hover.row] : null;
  return (
    <section className="liner-arrives flex flex-col gap-[11px] pt-3" data-liner-ridge>
      <div className="microlabel text-dim">Track loudness</div>
      <div className="grid grid-cols-[minmax(96px,150px)_minmax(0,1fr)] gap-x-2.5">
        <div style={{ paddingTop: TOP + ROW - LABEL - 1.5 }}>
          {copy.tracks.map((t, i) => (
            <div
              key={t.id}
              style={{ height: ROW, fontSize: LABEL }}
              onClick={plays ? undefined : () => choose(i)}
              data-liner-ridge-name={i}
              data-picked={chosen === i || undefined}
              className={cx(
                "flex items-end gap-[7px] leading-none whitespace-nowrap overflow-hidden",
                !plays && "cursor-pointer",
                i === playing
                  ? "text-accent"
                  : chosen === i
                    ? "text-ink font-medium"
                    : hovered && hover?.row === i
                      ? "text-ink"
                      : "text-dim",
              )}
            >
              <em className="not-italic font-mono text-[9.5px] text-faint w-3.5 text-right flex-none">
                {trackPosition(t) ?? i + 1}
              </em>
              <span className="truncate">{t.title}</span>
            </div>
          ))}
        </div>
        <div className="relative min-w-0">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            className={cx("w-full block", (plays ? hover != null : true) && "cursor-pointer")}
            style={{ height: H }}
            role="img"
            aria-label="Each track's loudness from start to finish"
            onMouseMove={plays ? (e) => setHover(lineAt(e)) : undefined}
            onMouseLeave={() => setHover(null)}
          >
            {/* SOLID RIDGES (0.18.0): each ridge hides the lines and rules behind it, the rows
                above that it rises into, as hills in front hide the ones behind, so a line reads as
                one track's. A mask rather than a fill, so the wash still shows through */}
            <defs>
              {lines.map((_, j) => (
                <mask key={j} id={`${maskId}-${j}`} maskUnits="userSpaceOnUse">
                  <rect x={0} y={0} width={W} height={H} fill="white" />
                  {/* only the ridges in front that can reach it: a ridge rises AMP, so one more than
                      AMP / ROW rows down never meets this line (all of them grew as the square) */}
                  {lines.map((front, i) =>
                    i > j && (i - j) * ROW < AMP && front ? (
                      <path key={i} d={shape.area[i]!} fill="black" />
                    ) : null,
                  )}
                </mask>
              ))}
            </defs>
            {lines.map((l, i) => {
              const base = TOP + (i + 1) * ROW;
              const on = i === playing;
              const near = !on && hovered != null && hover?.row === i;
              const behind = `url(#${maskId}-${i})`;
              // each row's foot, a faint rule from its name: where its line starts from
              const rule = (
                <line
                  x1={0}
                  x2={W}
                  y1={base}
                  y2={base}
                  vectorEffect="non-scaling-stroke"
                  className="stroke-edge2"
                />
              );
              if (!l)
                return (
                  <g key={i} mask={behind}>
                    <line
                      x1={0}
                      x2={W}
                      y1={base}
                      y2={base}
                      strokeDasharray="4 6"
                      vectorEffect="non-scaling-stroke"
                      className="stroke-faint/50"
                    />
                  </g>
                );
              return (
                <g key={i} mask={behind}>
                  {rule}
                  <path d={shape.area[i]!} className="fill-ink/[0.035]" />
                  <path
                    d={shape.line[i]!}
                    fill="none"
                    vectorEffect="non-scaling-stroke"
                    strokeWidth={on || near ? 1.8 : 1.1}
                    className={on ? "stroke-accent" : near ? "stroke-ink" : "stroke-dim/70"}
                  />
                </g>
              );
            })}
            {/* the picked track's line whole, over the ridges in front of it */}
            {chosen != null && chosen !== playing && shape.line[chosen] && (
              <path
                d={shape.line[chosen]}
                fill="none"
                vectorEffect="non-scaling-stroke"
                strokeWidth={1.8}
                className="stroke-ink pointer-events-none"
                data-liner-ridge-picked={chosen}
              />
            )}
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
    </section>
  );
}

/** The drawing's width in its own units. */
const W = 1000;

/** Each line's row, the height its loudest moment rises to (a row and a half: a ridge reaches into
 *  the row above and no further, where at 40 on 17 it ran beside the names of the tracks two rows
 *  up), the space above the first line for its peaks, and the names' size: a finger's rows on a
 *  second screen. */
function ridgeSize(touch: boolean): { ROW: number; AMP: number; TOP: number; LABEL: number } {
  const ROW = touch ? 24 : 17;
  const AMP = Math.round(ROW * 1.5);
  return { ROW, AMP, TOP: AMP - ROW + 6, LABEL: touch ? 13 : 11.5 };
}

/** Each measured line's path and the area under it down to its row's foot (null for a track not
 *  measured), and how far a moment's loudness lifts a line, in the drawing's units. */
function ridgeShape(
  lines: ReadonlyArray<Float32Array | null>,
  { ROW, AMP, TOP }: { ROW: number; AMP: number; TOP: number },
): { rise(v: number): number; line: Array<string | null>; area: Array<string | null> } {
  const { lo, hi } = range(lines);
  const rise = (v: number): number =>
    Math.min(1, Math.max(0, (v - lo) / Math.max(hi - lo, 1e-6))) * AMP;
  const line: Array<string | null> = [];
  const area: Array<string | null> = [];
  lines.forEach((l, i) => {
    if (!l) {
      line.push(null);
      area.push(null);
      return;
    }
    const base = TOP + (i + 1) * ROW;
    const pts = Array.from(
      l,
      (v, j) => `${((j / (l.length - 1)) * W).toFixed(1)} ${(base - rise(v)).toFixed(1)}`,
    );
    line.push(`M${pts.join(" L")}`);
    area.push(`M0 ${base} L${pts.join(" L")} L${W} ${base} Z`);
  });
  return { rise, line, area };
}
/** Points kept of each track's loudness. */
const POINTS = 160;

/**
 * The loudness a line's foot and its top stand for: the album's loudest moment at the top, and at
 * the foot the level a tenth of the album's moments fall under (RANGE_FLOOR), the quieter all at the
 * foot. Its very quietest moment had set the foot, so one track's quiet stretch (a long intro, a
 * hidden track's silence) lifted every other line higher.
 */
function range(lines: ReadonlyArray<Float32Array | null>): { lo: number; hi: number } {
  const all: number[] = [];
  for (const l of lines) if (l) for (const v of l) all.push(v);
  if (!all.length) return { lo: 0, hi: 1 };
  all.sort((a, b) => a - b);
  return { lo: all[Math.floor((all.length - 1) * RANGE_FLOOR)], hi: all[all.length - 1] };
}
const RANGE_FLOOR = 0.1;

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
          // a track of silence draws no line, and its zeros would lower the foot under the others
          if (line?.some((v) => v > 0)) loudLines.set(k, line);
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
