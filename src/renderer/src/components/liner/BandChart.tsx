import { useMemo } from "react";
import type { ArtistAlbum, BandMember, MbArtistFacts } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { cx } from "@/lib/format";
import { artSrc } from "@/lib/artSrc";
import { albumNodeOf } from "@/lib/mediaRef";
import { useWidth } from "@/hooks/useWidth";
import { ArtImage } from "@/components/media/ArtImage";
import { useAlbumKinds } from "./ArtistRun";

/**
 * WHO PLAYED, AND WHEN (0.18.0, Liner Notes; Wikipedia's members chart, from the band chart
 * calls), under the albums shelf: a band's lineup across the years as MusicBrainz lists it (its
 * "member of band" relations, read with the artist's notes), a row a member in their main
 * instrument's color with thin stripes for their others, or a row an instrument with its players
 * in turn (settings.linerBandChartBy); additional members hatched and lighter. The albums the
 * shelf shows (its kind toggles) are lines where they came out, a small cover above each, yours
 * solid and in color, the rest dashed and dimmed, staggered where they come close. An artist
 * with no dated lineup (a person, a band MusicBrainz lists no years for) gets the albums alone on
 * the years, so the gaps between them still show. A member with no years is named under it.
 */
export function BandChart({
  albums,
  facts,
}: {
  albums: ArtistAlbum[] | null | undefined;
  facts: MbArtistFacts | null;
}): React.JSX.Element | null {
  const by = useStore((s) => s.settings.linerBandChartBy);
  const saveSettings = useStore((s) => s.saveSettings);
  const setLinerHold = useStore((s) => s.setLinerHold);
  const { shown } = useAlbumKinds(albums);
  const [attach, width] = useWidth();
  const lineup = useMemo(() => facts?.lineup ?? [], [facts]);
  const dated = lineup.filter((m) => m.begin && (m.end || !m.ended));
  const undated = lineup.filter((m) => !dated.includes(m));
  const list = useMemo(
    () => (albums ?? []).filter((a) => shown.includes(a.kind) && a.year != null),
    [albums, shown],
  );
  const now = yearsOf(new Date());
  // the years: from the band's first stint or first album to today (or the last of either, for
  // a band whose members have all left)
  const starts = [...dated.map((m) => at(m.begin)), ...list.map((a) => a.year as number)];
  const current = dated.some((m) => !m.ended);
  const ends = [...dated.map((m) => until(m, now)), ...list.map((a) => (a.year as number) + 1)];
  if (starts.length === 0 || (dated.length === 0 && list.length < 2)) return null;
  const t0 = Math.floor(Math.min(...starts));
  const t1 = current ? now : Math.min(now, Math.max(...ends) + 0.5);
  const x = (t: number): number => ((t - t0) / Math.max(t1 - t0, 1)) * 100;

  const rows =
    dated.length === 0 ? [] : by === "instrument" ? byInstrument(dated) : byMember(dated);
  const plotW = Number.isFinite(width) ? width : 600;
  const tiers = coverTiers(
    list.map((a) => (x(a.year as number) / 100) * plotW),
    COVER + 3,
  );
  const tierCount = list.length ? Math.max(...tiers) + 1 : 0;
  const coversH = tierCount * (COVER + 5) + 6;
  const rowTops: number[] = [];
  let y = coversH;
  for (const r of rows) {
    rowTops.push(y);
    y += r.lanes.length * (BAR + 3) - 3 + ROW_GAP;
  }
  const rowsBottom = rows.length ? y - ROW_GAP + 4 : coversH + 26;
  const height = rowsBottom + 22;
  const ticks = yearTicks(t0, t1);
  const solo = rows.length === 0;
  return (
    <section
      className="liner-arrives flex flex-col gap-3 pt-2"
      data-liner-band={solo ? "albums" : by}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="microlabel text-dim">
          {solo ? "The albums over time" : "Who played, and when"}
        </div>
        {!solo && (
          <div
            className="inline-flex rounded-full ring-1 ring-edge2 p-0.5 text-[11.5px]"
            role="group"
            aria-label="Rows of the chart"
          >
            {(["member", "instrument"] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={by === k}
                onClick={() => void saveSettings({ linerBandChartBy: k })}
                className={cx(
                  "rounded-full px-2.5 py-1 transition-colors",
                  by === k ? "bg-raised text-ink" : "text-dim hover:text-ink",
                )}
                data-liner-band-by={k}
              >
                {k === "member" ? "By member" : "By instrument"}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="flex">
        {!solo && (
          <div className="w-[112px] shrink-0 pr-3" style={{ paddingTop: coversH }} aria-hidden>
            {rows.map((r, i) => (
              <div
                key={r.label}
                className={cx(
                  "text-[11.5px] leading-[15px] truncate text-right",
                  r.additional ? "text-faint" : "text-ink",
                )}
                style={{
                  height: r.lanes.length * (BAR + 3) - 3,
                  marginBottom: i < rows.length - 1 ? ROW_GAP : 0,
                }}
              >
                {r.label}
              </div>
            ))}
          </div>
        )}
        <div ref={attach} className="relative flex-1 min-w-0" style={{ height }}>
          {/* the years */}
          {ticks.map((t) => (
            <span
              key={t.year}
              aria-hidden
              className={cx("absolute w-px", t.major ? "bg-edge" : "bg-edge/50")}
              style={{ left: `${x(t.year)}%`, top: coversH - 2, bottom: 22 }}
            />
          ))}
          {ticks
            .filter((t) => t.major)
            .map((t) => (
              <span
                key={`l${t.year}`}
                aria-hidden
                className="absolute bottom-0 -translate-x-1/2 font-mono text-[10px] text-faint tabular-nums"
                style={{ left: `${x(t.year)}%` }}
              >
                {t.year}
              </span>
            ))}
          {/* the members */}
          {rows.map((r, ri) =>
            r.lanes.map((lane, li) =>
              lane.map(({ m, key, others }) => {
                const b = at(m.begin);
                const e = until(m, now);
                const top = rowTops[ri] + li * (BAR + 3);
                return (
                  <span
                    key={`${m.name}|${m.begin ?? ""}|${ri}`}
                    className={cx(
                      "absolute rounded-[3px] overflow-hidden tip-bottom",
                      m.additional && "band-hatch",
                    )}
                    style={{
                      left: `${x(b)}%`,
                      width: `max(3px, ${x(e) - x(b)}%)`,
                      top,
                      height: BAR,
                      background: `var(--color-role-${key})`,
                      opacity: m.additional ? 0.5 : 0.92,
                    }}
                    data-tip={memberTip(m, now)}
                    data-liner-band-bar={m.name}
                  >
                    {others.map((o, i) => (
                      <span
                        key={o}
                        aria-hidden
                        className="absolute inset-x-0 h-[2.5px]"
                        style={{ bottom: 1 + i * 3.5, background: `var(--color-role-${o})` }}
                      />
                    ))}
                    {by === "instrument" && (
                      <span className="absolute inset-y-0 left-1.5 flex items-center text-[10.5px] font-semibold text-bg whitespace-nowrap">
                        {m.name}
                      </span>
                    )}
                  </span>
                );
              }),
            ),
          )}
          {/* the albums: a line where each came out, its cover above */}
          {list.map((a, i) => {
            const left = `${x(a.year as number)}%`;
            const own = a.copy != null;
            const tier = tiers[i];
            const coverTop = 4 + (tierCount - 1 - tier) * (COVER + 5);
            const named = a.note ? `${a.title} (${a.note})` : a.title;
            return (
              <div key={a.id} data-liner-band-album={a.title} data-owned={own || undefined}>
                <span
                  aria-hidden
                  className={cx(
                    "absolute w-0 border-l",
                    own ? "border-accent/90" : "border-dashed border-faint/70",
                  )}
                  style={{ left, top: coverTop + COVER, bottom: 22 + (solo ? 0 : 2) }}
                />
                <button
                  type="button"
                  onClick={() =>
                    own && a.copy
                      ? setLinerHold({ album: albumNodeOf(a.copy) })
                      : void tt.openExternal(`https://musicbrainz.org/release-group/${a.id}`)
                  }
                  aria-label={`${named}, ${a.year}${own ? ", in your library" : ", open on MusicBrainz"}`}
                  data-tip={`${named} · ${a.year}`}
                  className="tip-bottom absolute -translate-x-1/2 rounded-[3px] overflow-hidden ring-1 ring-edge2 bg-raised hover:ring-accent/70"
                  style={{ left, top: coverTop, width: COVER, height: COVER }}
                >
                  <span className={cx("block w-full h-full", !own && "grayscale opacity-[0.38]")}>
                    <ArtImage
                      src={artSrc(a.cover, COVER)}
                      lazy
                      className="w-full h-full object-cover"
                      fallback={<span className="block w-full h-full bg-raised" />}
                    />
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      </div>
      {!solo && <Legend rows={rows} />}
      {undated.length > 0 && (
        <div className="text-[11.5px] text-faint">
          {`Also in the band, years unknown: ${[...new Set(undated.map((m) => m.name))].join(", ")}`}
        </div>
      )}
    </section>
  );
}

/** A bar's height, the gap between rows, a cover's side. */
const BAR = 15;
const ROW_GAP = 8;
const COVER = 26;

type RoleKey = "voc" | "drm" | "bass" | "gtr" | "key" | "other";
/** The instruments, in the order that picks a member's main one, and how each reads. */
const ROLES: ReadonlyArray<readonly [RoleKey, RegExp, string]> = [
  ["voc", /^(lead )?vocals?$/i, "Vocals"],
  ["drm", /drum|percussion/i, "Drums"],
  ["bass", /bass/i, "Bass"],
  ["gtr", /guitar|banjo|mandolin/i, "Guitar"],
  ["key", /keyboard|piano|synth|organ|mellotron/i, "Keyboards"],
];
/** A member's instruments as role keys, their main one first; background vocals aren't one. */
function rolesOf(m: BandMember): RoleKey[] {
  const keys = ROLES.filter(([, re]) => m.roles.some((r) => re.test(r))).map(([k]) => k);
  const other = m.roles.some(
    (r) => !/background vocals/i.test(r) && !ROLES.some(([, re]) => re.test(r)),
  );
  return other ? [...keys, "other"] : keys.length ? keys : ["other"];
}

interface Row {
  label: string;
  additional: boolean;
  /** Lanes of stints that don't overlap; a row a member has one. */
  lanes: Array<Array<{ m: BandMember; key: RoleKey; others: RoleKey[] }>>;
}

/** A stint into a row's first lane it doesn't overlap, a new lane when it overlaps them all (one
 *  rule for both views: a member's drums and later lead vocals as well, two players of one
 *  instrument at once). */
function placeInLane(lanes: Row["lanes"], item: Row["lanes"][number][number], now: number): void {
  const b = at(item.m.begin);
  const e = until(item.m, now);
  let lane = lanes.findIndex((ln) => ln.every((p) => e <= at(p.m.begin) || b >= until(p.m, now)));
  if (lane < 0) lane = lanes.push([]) - 1;
  lanes[lane].push(item);
}

/** A row a member (a person's stints share it, overlapping ones in lanes), the band first. */
function byMember(members: readonly BandMember[]): Row[] {
  const now = yearsOf(new Date());
  const rows = new Map<string, Row>();
  for (const m of members) {
    const k = `${m.id ?? m.name}|${m.additional}`;
    const [key, ...others] = rolesOf(m);
    const row = rows.get(k) ?? { label: m.name, additional: m.additional, lanes: [] };
    placeInLane(row.lanes, { m, key, others: others.slice(0, 3) }, now);
    rows.set(k, row);
  }
  return [...rows.values()];
}

/** A row an instrument, its players in turn by when they joined, overlapping ones in lanes. */
function byInstrument(members: readonly BandMember[]): Row[] {
  const now = yearsOf(new Date());
  const out: Row[] = [];
  for (const [key, , label] of [...ROLES, ["other", /./, "Other"] as const]) {
    const players = members.filter((m) => rolesOf(m)[0] === key);
    if (players.length === 0) continue;
    const lanes: Row["lanes"] = [];
    for (const m of players) placeInLane(lanes, { m, key, others: [] }, now);
    out.push({ label, additional: players.every((m) => m.additional), lanes });
  }
  return out;
}

/** A MusicBrainz date as a fraction of years ("1998-02" is early 1998). */
function at(date: string | null): number {
  const [y, m, d] = (date ?? "").split("-").map(Number);
  if (!y) return Number.NaN;
  return y + ((m || 1) - 1) / 12 + ((d || 1) - 1) / 365;
}
/** When a stint ends on the chart: its end (a year alone, the middle of it), today while they're
 *  in the band. */
function until(m: BandMember, now: number): number {
  if (!m.end) return now;
  const [y, mo] = m.end.split("-").map(Number);
  return mo ? at(m.end) + 1 / 24 : y + 0.5;
}
function yearsOf(d: Date): number {
  return d.getFullYear() + d.getMonth() / 12 + (d.getDate() - 1) / 365;
}

/** The years marked along the bottom: every year, a label every five (every ten past 40 years). */
function yearTicks(t0: number, t1: number): Array<{ year: number; major: boolean }> {
  const step = t1 - t0 > 40 ? 10 : 5;
  const out: Array<{ year: number; major: boolean }> = [];
  for (let year = Math.ceil(t0); year <= t1; year++) out.push({ year, major: year % step === 0 });
  return out;
}

/** Each cover's tier above the lines: the lowest whose last cover it clears. */
function coverTiers(xs: readonly number[], room: number): number[] {
  const last: number[] = [];
  return xs.map((px) => {
    let tier = last.findIndex((l) => px - l >= room);
    if (tier < 0) tier = last.length < 3 ? last.length : 0;
    last[tier] = px;
    return tier;
  });
}

function memberTip(m: BandMember, now: number): string {
  const years = `${m.begin?.slice(0, 4) ?? "?"}–${m.end ? m.end.slice(0, 4) : until(m, now) >= now ? "today" : "?"}`;
  const roles = m.roles.map((r) => r.replace(/\s*\(.*\)$/, "")).join(", ");
  return [m.name, m.additional ? "additional" : null, roles || null, years]
    .filter(Boolean)
    .join(" · ");
}

/** The instruments the chart shows, and what its marks mean. */
function Legend({ rows }: { rows: readonly Row[] }): React.JSX.Element {
  const keys = new Set(rows.flatMap((r) => r.lanes.flat().flatMap((p) => [p.key, ...p.others])));
  const additional = rows.some((r) => r.lanes.flat().some((p) => p.m.additional));
  return (
    <div className="flex flex-wrap gap-x-3.5 gap-y-1.5 text-[11px] text-dim" aria-hidden>
      {[...ROLES.map(([k, , l]) => [k, l] as const), ["other", "Other"] as const]
        .filter(([k]) => keys.has(k))
        .map(([k, l]) => (
          <span key={k} className="inline-flex items-center gap-1.5">
            <i
              className="inline-block w-3.5 h-2 rounded-[2px]"
              style={{ background: `var(--color-role-${k})` }}
            />
            {l}
          </span>
        ))}
      {additional && (
        <span className="inline-flex items-center gap-1.5">
          <i className="inline-block w-3.5 h-2 rounded-[2px] bg-dim/60 band-hatch" />
          Additional
        </span>
      )}
      <span className="inline-flex items-center gap-1.5">
        <i className="inline-block h-3 border-l border-accent" />
        In your library
      </span>
      <span className="inline-flex items-center gap-1.5">
        <i className="inline-block h-3 border-l border-dashed border-faint" />
        Not in your library
      </span>
    </div>
  );
}
