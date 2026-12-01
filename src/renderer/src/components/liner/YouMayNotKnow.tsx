import { useMemo, useState } from "react";
import { audioAnalysisKey, type MediaNode, type TrackOnCopy } from "@shared/model";
import { ChevronRight } from "lucide-react";
import { cx, fmtTime } from "@/lib/format";
import { useKnownDrs } from "@/lib/audioAnalysis";
import { usePlayStats } from "@/lib/playStats";
import { usePlayingDr } from "@/components/media/waveformAnalysis";

/**
 * ONE THING YOU MAY NOT KNOW (0.18.0, Liner Notes step 4): a line about the track playing, built
 * from facts the app already holds and the leaf doesn't already say, never written prose: your
 * most played track on the album, its most or least dynamic, its shortest or longest, its opening
 * or closing track. Personal first, then the measured, then the plain. With more than one, "1 of
 * 3" with its arrow shows the next, and Show all lists them in place. Nothing when none applies.
 */
export function YouMayNotKnow({ copy }: { copy: TrackOnCopy }): React.JSX.Element | null {
  const lines = useMayNotKnow(copy);
  const [at, setAt] = useState(0);
  const [all, setAll] = useState(false);
  if (lines.length === 0) return null;
  const i = at % lines.length;
  const quiet = "text-[11.5px] text-faint hover:text-ink transition-colors";
  return (
    <section
      className="flex flex-col gap-1.5 rounded-lg ring-1 ring-edge bg-veil px-3 py-2"
      data-liner-may-not-know
    >
      <div className="flex items-baseline gap-2.5 min-w-0">
        <span className="text-[12px] text-faint whitespace-nowrap">You may not know</span>
        {!all && (
          <span className="min-w-0 text-[13px] text-ink" data-liner-may-not-know-line>
            {lines[i]}
          </span>
        )}
        {lines.length > 1 && (
          <span className="ml-auto flex shrink-0 items-baseline gap-3 pl-2">
            {!all && (
              <button
                type="button"
                onClick={() => setAt((n) => n + 1)}
                aria-label={`The next of ${lines.length}`}
                className={cx(quiet, "inline-flex items-center gap-0.5 tabular-nums")}
              >
                {`${i + 1} of ${lines.length}`}
                <ChevronRight size={12} className="self-center" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setAll((a) => !a)}
              aria-expanded={all}
              className={quiet}
            >
              {all ? "Show one" : "Show all"}
            </button>
          </span>
        )}
      </div>
      {all && (
        <ul className="flex flex-col gap-1 text-[13px] text-ink" data-liner-may-not-know-all>
          {lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

const NO_TRACKS: MediaNode[] = [];

/** The album's tracks' known DRs, the playing one's live (as the leaf's bars read them). */
function useDrs(tracks: readonly MediaNode[], at: number): Array<number | null> {
  const keys = useMemo(() => tracks.map((t) => audioAnalysisKey(t)), [tracks]);
  const known = useKnownDrs(keys);
  const playing = usePlayingDr();
  return keys.map((k, i) => (i === at && playing != null ? playing : (known[k] ?? null)));
}

/** The one extreme of a list, when exactly one track holds it among at least three known. */
function onlyExtreme(values: Array<number | null>, pick: "max" | "min"): number | null {
  const known = values.flatMap((v, i) => (v != null ? [[v, i] as const] : []));
  if (known.length < 3) return null;
  const best =
    pick === "max" ? Math.max(...known.map(([v]) => v)) : Math.min(...known.map(([v]) => v));
  const holders = known.filter(([v]) => v === best);
  return holders.length === 1 ? holders[0][1] : null;
}

/** The facts the line chooses from, in its order (the Gallery's last moment says the first). */
export function useMayNotKnow(copy: TrackOnCopy | null): string[] {
  const stats = usePlayStats();
  const drs = useDrs(copy?.tracks ?? NO_TRACKS, copy?.at ?? -1);
  return useMemo(() => {
    if (!copy) return [];
    const { tracks, at } = copy;
    if (at < 0 || tracks.length < 2) return [];
    const out: string[] = [];
    // personal: your most played on the album
    const plays = tracks.map((t) => stats.track(t)?.plays ?? 0);
    const mostPlayed = onlyExtreme(
      plays.map((p) => (p > 0 ? p : null)),
      "max",
    );
    if (mostPlayed === at && plays[at] >= 2)
      out.push(`Your most played track on the album, ${plays[at]} plays`);
    // measured: the most or least dynamic
    const most = onlyExtreme(drs, "max");
    const least = onlyExtreme(drs, "min");
    if (most === at) out.push(`The most dynamic track on the album, DR${drs[at]}`);
    else if (least === at) out.push(`The least dynamic track on the album, DR${drs[at]}`);
    // plain: the shortest or longest, the opening or closing
    const secs = tracks.map((t) => t.durationSecs ?? null);
    const longest = onlyExtreme(secs, "max");
    const shortest = onlyExtreme(secs, "min");
    if (longest === at) out.push(`The longest track on the album, at ${fmtTime(secs[at] ?? 0)}`);
    else if (shortest === at)
      out.push(`The shortest track on the album, at ${fmtTime(secs[at] ?? 0)}`);
    if (at === 0) out.push(`The opening track, of ${tracks.length}`);
    else if (at === tracks.length - 1) out.push(`The closing track, of ${tracks.length}`);
    return out;
  }, [copy, stats, drs]);
}
