import { useEffect, useMemo } from "react";
import { nameKey } from "@shared/keys";
import { playKey, type ListeningPlayEvent, type MediaNode } from "@shared/model";
import { useStore } from "@/store";
import { cx, fmtAgo } from "@/lib/format";

/**
 * YOUR LISTENING, OVER TIME (0.18.0, the Album and Artist tabs, from the architecture calls): when
 * you've played this album, or this artist, from the listening record as History reads it (every
 * year of it, loaded once): how many plays since when and the last, the most played (a track of
 * the album; the artist's album and track), and the plays month by month from the first to now.
 * An album's plays are its copy's own tracks', by the key the play counts beside them use
 * (playKey: each track's title, its own artist and its album), so a compilation's tracks, a
 * guest's, and two albums of one title each count as they are. Local, asking nothing; nothing
 * with the record or its reading surfaces off, or with no plays.
 */
export function YourListening({
  album,
  artist,
}: {
  /** The album's plays: its copy's tracks', else (no copy in the library) by its title and
   *  artist. */
  album?: { title: string; artist: string | null; tracks?: readonly MediaNode[] };
  /** Else the artist's plays, every album of theirs. */
  artist?: string;
}): React.JSX.Element | null {
  const enabled = useStore((s) => s.settings.listeningRecord && s.settings.showListeningHistory);
  const years = useStore((s) => s.history.years);
  const loaded = useStore((s) => s.history.loaded);
  const loadYears = useStore((s) => s.loadHistoryYears);
  const loadYear = useStore((s) => s.loadHistoryYear);
  useEffect(() => {
    if (!enabled) return;
    if (years == null) void loadYears();
    else for (const y of years) if (!loaded[y]) void loadYear(y);
  }, [enabled, years, loaded, loadYears, loadYear]);
  const wantAlbum = album ? nameKey(album.title) : null;
  const wantArtist = nameKey(album ? album.artist : artist);
  // the copy's own tracks, as the play counts beside them read them
  const keys = useMemo(
    () =>
      album?.tracks?.length
        ? new Set(
            album.tracks.map((t) =>
              playKey(t.title, t.artist ?? album.artist, t.album ?? album.title),
            ),
          )
        : null,
    [album?.tracks, album?.artist, album?.title],
  );
  const plays = useMemo(
    () =>
      Object.values(loaded)
        .flat()
        .filter((e): e is ListeningPlayEvent => e.kind === "play")
        .filter((e) =>
          keys
            ? keys.has(playKey(e.title, e.artist, e.album))
            : wantAlbum != null
              ? nameKey(e.album) === wantAlbum && (!wantArtist || nameKey(e.artist) === wantArtist)
              : !!wantArtist && nameKey(e.artist) === wantArtist,
        )
        .sort((a, b) => a.at - b.at),
    [loaded, keys, wantAlbum, wantArtist],
  );
  if (!enabled || plays.length === 0) return null;
  const first = plays[0].at;
  const last = plays[plays.length - 1].at;
  const top = mostOf(plays, (e) => e.title);
  const topAlbum = album ? null : mostOf(plays, (e) => e.album ?? "");
  const words = [
    `${plays.length === 1 ? "Played once" : `${plays.length} plays`} since ${monthName(first)}, the last ${fmtAgo(last)}.`,
    topAlbum && topAlbum.n > 1
      ? `Most played album: ${topAlbum.name}, ${times(topAlbum.n)}.`
      : null,
    top && top.n > 1 ? `Most played: ${top.name}, ${times(top.n)}.` : null,
  ].filter(Boolean);
  const months = byMonth(plays);
  const peak = Math.max(...months.map((m) => m.n));
  return (
    <section className="liner-arrives flex flex-col gap-2 pt-2" data-liner-listening={plays.length}>
      <div className="microlabel text-dim">Your listening</div>
      <div className="text-[13px] text-dim leading-snug">{words.join(" ")}</div>
      {months.length > 1 && (
        <div className="flex flex-col gap-1 pt-1" aria-hidden>
          {/* the months spread from the first to now over one baseline, so the last bar stands
              over the last month's name and the space between bars is time, never a gap in the
              plays; a month without one is a flat mark on the line */}
          <div
            className="flex items-end justify-between gap-[2px] h-12 border-b border-edge2"
            data-liner-listening-months={months.length}
          >
            {months.map((m) => (
              <span
                key={m.key}
                data-tip={`${m.label}: ${m.n === 0 ? "no plays" : times(m.n)}`}
                className="tip-top flex h-full flex-1 min-w-[3px] max-w-[18px] items-end"
              >
                <span
                  className={cx(
                    "w-full rounded-t-[2px]",
                    m.n === 0 ? "h-[2px] bg-faint/60" : "bg-accent/70",
                  )}
                  style={m.n === 0 ? undefined : { height: `${Math.max(8, (m.n / peak) * 100)}%` }}
                />
              </span>
            ))}
          </div>
          <div className="flex justify-between font-mono text-[10px] text-faint tabular-nums">
            <span>{months[0].label}</span>
            <span>{months[months.length - 1].label}</span>
          </div>
        </div>
      )}
    </section>
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const monthName = (at: number): string => {
  const d = new Date(at);
  return `${LONG[d.getMonth()]} ${d.getFullYear()}`;
};
const times = (n: number): string => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);

/** The name played most, and how often; null with none named. */
function mostOf(
  plays: readonly ListeningPlayEvent[],
  of: (e: ListeningPlayEvent) => string,
): { name: string; n: number } | null {
  const counts = new Map<string, { name: string; n: number }>();
  for (const e of plays) {
    const name = of(e).trim();
    if (!name) continue;
    const k = nameKey(name);
    const c = counts.get(k) ?? { name, n: 0 };
    c.n++;
    counts.set(k, c);
  }
  return [...counts.values()].sort((a, b) => b.n - a.n)[0] ?? null;
}

/** The plays month by month from the first play's month to this one, empty months kept. */
function byMonth(
  plays: readonly ListeningPlayEvent[],
): Array<{ key: string; label: string; n: number }> {
  const start = new Date(plays[0].at);
  const now = new Date();
  const out: Array<{ key: string; label: string; n: number }> = [];
  const counts = new Map<string, number>();
  for (const e of plays) {
    const d = new Date(e.at);
    const k = `${d.getFullYear()}-${d.getMonth()}`;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  for (
    let y = start.getFullYear(), m = start.getMonth();
    y < now.getFullYear() || (y === now.getFullYear() && m <= now.getMonth());
    m === 11 ? (y++, (m = 0)) : m++
  ) {
    const k = `${y}-${m}`;
    out.push({ key: k, label: `${MONTHS[m]} ${y}`, n: counts.get(k) ?? 0 });
  }
  return out;
}
