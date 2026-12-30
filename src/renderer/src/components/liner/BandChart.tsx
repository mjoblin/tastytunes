import { useMemo, useRef, useState } from "react";
import type { ArtistAlbum, MbArtistFacts } from "@shared/model";
import { useStore } from "@/store";
import { cx } from "@/lib/format";
import { FACT_SEP } from "@/lib/mediaFacts";
import { touchSized } from "@/lib/onDisplayPage";
import { Segmented } from "@/components/controls/Segmented";
import { artSrc } from "@/lib/artSrc";
import { useWidth } from "@/hooks/useWidth";
import { ArtImage } from "@/components/media/ArtImage";
import { useAlbumKinds } from "./ArtistRun";
import { fitName, sharedSurnames } from "./bandNames";
import { comingLine } from "./releaseLine";
import { ROLES } from "@shared/bandRoles";
import {
  at,
  byInstrument,
  byMember,
  isDated,
  undrawn,
  until,
  yearsOf,
  type Row,
} from "./bandLayout";
import { KIND_ONE, useAlbumOpen } from "./AlbumCard";
import { PersonLink } from "./PersonLink";

/**
 * WHO PLAYED, AND WHEN (0.18.0, Liner Notes; Wikipedia's members chart, from the band chart
 * calls), under the albums shelf: a band's lineup across the years as MusicBrainz lists it (its
 * "member of band" relations, read with the artist's notes), a row a member, one bar along their
 * years in their main instrument's color with thin stripes for their others only where they played
 * them, or a row an instrument with its players in turn (settings.linerBandChartBy; the layout is
 * bandLayout's); additional members hatched and lighter. The albums the
 * shelf shows (its kind toggles) are lines where they came out, a small cover above each (too small
 * for the shelf's library mark), yours solid and the rest dashed, staggered where they come close. An artist
 * with no dated lineup (a person, a band MusicBrainz lists no years for) gets the albums alone on
 * the years, so the gaps between them still show. A member with no years has a row all the same,
 * the words where the bar would be; by instrument, or with no one to draw, they are named under it.
 */
export function BandChart({
  albums,
  facts,
  artist,
  artistId = null,
  playing = null,
}: {
  albums: ArtistAlbum[] | null | undefined;
  facts: MbArtistFacts | null;
  /** Whose albums they are (a missing album's page is held under them). */
  artist: string;
  /** Their MusicBrainz id, where they're held by it. */
  artistId?: string | null;
  /** Their album that is playing (playingAlbum): its line and its cover's ring in gold, the line still
   *  dashed where the library lacks it. */
  playing?: string | null;
}): React.JSX.Element | null {
  const by = useStore((s) => s.settings.linerBandChartBy);
  const setLinerHold = useStore((s) => s.setLinerHold);
  const saveSettings = useStore((s) => s.saveSettings);
  // a cover opens its album's page (useAlbumOpen), in the library or not
  const openAlbum = useAlbumOpen(artist, artistId);
  const { shown } = useAlbumKinds(albums);
  const [attach, width] = useWidth();
  // the cover under the pointer or reached by Tab, its card shown (AlbumPeek)
  const [peek, setPeek] = useState<string | null>(null);
  const measure = useNameMeasure();
  const lineup = useMemo(() => facts?.lineup ?? [], [facts]);
  const dated = lineup.filter(isDated);
  const list = useMemo(
    () => (albums ?? []).filter((a) => shown.includes(a.kind) && a.year != null),
    [albums, shown],
  );
  const now = yearsOf(new Date());
  // the years: from the band's first stint or first album to today (or the last of either, for
  // a band whose members have all left), and on to an album still to come
  const starts = [...dated.map((m) => at(m.begin)), ...list.map((a) => a.year as number)];
  const current = dated.some((m) => !m.ended);
  const ends = [...dated.map((m) => until(m, now)), ...list.map((a) => (a.year as number) + 1)];
  if (starts.length === 0 || (dated.length === 0 && list.length < 2)) return null;
  const t0 = Math.floor(Math.min(...starts));
  const t1 = Math.max(
    current ? now : Math.min(now, Math.max(...ends) + 0.5),
    ...list.map((a) => a.year as number),
  );
  const x = (t: number): number => ((t - t0) / Math.max(t1 - t0, 1)) * 100;

  const rows =
    dated.length === 0
      ? []
      : by === "instrument"
        ? byInstrument(lineup, now)
        : byMember(lineup, now);
  const plotW = Number.isFinite(width) ? width : 600;
  // surnames two people share, so each is told apart by an initial (fitName), among the names
  // the bars are drawn under (a persona's, for a person the band credits under several)
  const shared = sharedSurnames(rows.flatMap((r) => r.lanes.flat()));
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
  // named under the chart where they have no row of their own: by instrument, or with no one drawn
  const named = solo || by === "instrument" ? undrawn(lineup) : [];
  return (
    <section
      className="liner-arrives flex flex-col gap-3 pt-2"
      data-liner-band={solo ? "albums" : by}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="microlabel text-dim">{solo ? "Timeline" : "Lineup"}</div>
        {/* the app's one exclusive choice (controls/Segmented), the chosen one in the accent; on a
            second screen a step under the tabs above (mid: the tabs' own size stood too tall) */}
        {!solo && (
          <Segmented<"member" | "instrument">
            className="w-fit"
            size={touchSized() ? "mid" : "md"}
            value={by}
            onChange={(k) => void saveSettings({ linerBandChartBy: k })}
            options={[
              { value: "member", label: "By member", attrs: { "data-liner-band-by": "member" } },
              {
                value: "instrument",
                label: "By instrument",
                attrs: { "data-liner-band-by": "instrument" },
              },
            ]}
          />
        )}
      </div>
      <div className="flex">
        {!solo && (
          // as wide as its longest name needs, to a third of the chart
          <div
            className="min-w-[112px] max-w-[min(34%,210px)] shrink-0 pr-3"
            style={{ paddingTop: coversH }}
          >
            {rows.map((r, i) => (
              <div
                key={`${r.label}|${i}`}
                data-liner-band-row={r.label}
                className={cx(
                  "text-[11.5px] leading-[15px] truncate text-right",
                  r.additional ? "text-faint" : "text-ink",
                )}
                style={{
                  height: r.lanes.length * (BAR + 3) - 3,
                  marginBottom: i < rows.length - 1 ? ROW_GAP : 0,
                }}
              >
                {/* a member's name leads to their Liner Notes, by their id (PersonLink); an
                    instrument's is words */}
                {by === "member" ? (
                  // a persona's row leads to the person, under their own name
                  <PersonLink
                    name={r.m?.name ?? r.label}
                    id={r.m?.id}
                    className="max-w-full truncate text-right"
                  >
                    {r.label}
                  </PersonLink>
                ) : (
                  r.label
                )}
              </div>
            ))}
          </div>
        )}
        {/* the plot inset half a cover each side, so the first album's and the last's covers,
            centered on their years, stay inside the chart (0.18.0: they reached the panel's edge) */}
        <div className="flex-1 min-w-0" style={{ paddingInline: COVER / 2 }}>
          <div ref={attach} className="relative" style={{ height }}>
            {/* the years: a baseline the album lines and the year ticks stand on, the labels under it */}
            <span
              aria-hidden
              className="absolute inset-x-0 h-px bg-edge"
              style={{ bottom: 22 }}
              data-liner-band-axis
            />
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
                lane.map(({ m, key, stripes, b, e, name, tip }) => {
                  const top = rowTops[ri] + li * (BAR + 3);
                  return (
                    <span
                      key={`${m.name}|${b}|${ri}`}
                      className={cx(
                        "absolute rounded-[3px] overflow-hidden tip-bottom",
                        m.additional && "band-hatch",
                        by === "instrument" && m.id && "cursor-pointer",
                      )}
                      style={{
                        left: `${x(b)}%`,
                        width: `max(3px, ${x(e) - x(b)}%)`,
                        top,
                        height: BAR,
                        background: `var(--color-role-${key})`,
                        opacity: m.additional ? 0.5 : 0.92,
                      }}
                      data-tip={tip}
                      data-liner-band-bar={m.name}
                      // by instrument a bar names its player: it leads to them, by their id
                      {...(by === "instrument" && m.id
                        ? {
                            role: "button",
                            tabIndex: 0,
                            "aria-label": `Liner Notes for ${m.name}`,
                            onClick: () =>
                              setLinerHold({ artist: m.name, mbid: m.id ?? undefined }),
                            onKeyDown: (e: React.KeyboardEvent) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                setLinerHold({ artist: m.name, mbid: m.id ?? undefined });
                              }
                            },
                          }
                        : {})}
                    >
                      {/* another instrument, a thin stripe at its row's height, only along the
                          years it was played */}
                      {stripes.map((st) => (
                        <span
                          key={`${st.key}|${st.b}`}
                          aria-hidden
                          className="absolute h-[2.5px]"
                          data-liner-band-stripe={st.key}
                          style={{
                            left: `${((st.b - b) / (e - b)) * 100}%`,
                            width: `${((st.e - st.b) / (e - b)) * 100}%`,
                            bottom: 1 + st.slot * 3.5,
                            background: `var(--color-role-${st.key})`,
                          }}
                        />
                      ))}
                      {by === "instrument" &&
                        (() => {
                          // as much of the name as the bar holds, never cut (its tip says it whole)
                          const fit = fitName(
                            name,
                            ((x(e) - x(b)) / 100) * plotW - LABEL_INSET,
                            measure,
                            shared,
                          );
                          return fit ? (
                            <span
                              className="absolute inset-y-0 left-1.5 flex items-center text-[10.5px] font-semibold text-bg whitespace-nowrap"
                              data-liner-band-name={fit}
                            >
                              {fit}
                            </span>
                          ) : null;
                        })()}
                    </span>
                  );
                }),
              ),
            )}
            {/* a member no one dates: what is known, in words where the bar would be, on a ground of
                their own that the albums' lines pass behind */}
            {rows.map(
              (r, ri) =>
                r.undated && (
                  <span
                    key={`u${r.label}|${ri}`}
                    className="absolute z-[1] left-0 flex items-center px-1.5 rounded-[3px] bg-raised text-[10.5px] text-dim whitespace-nowrap tip-bottom tip-start"
                    style={{ top: rowTops[ri], height: BAR }}
                    data-tip={r.undated.tip}
                    data-liner-band-undated={r.label}
                  >
                    {r.undated.said}
                  </span>
                ),
            )}
            {/* the albums: a line where each came out, its cover above */}
            {list.map((a, i) => {
              const left = `${x(a.year as number)}%`;
              const own = a.copy != null;
              const lit = a.id === playing;
              const tier = tiers[i];
              const coverTop = 4 + (tierCount - 1 - tier) * (COVER + 5);
              const named = a.note ? `${a.title} (${a.note})` : a.title;
              return (
                <div
                  key={a.id}
                  data-liner-band-album={a.title}
                  data-owned={own || undefined}
                  data-playing={lit || undefined}
                >
                  <span
                    aria-hidden
                    className={cx(
                      "absolute w-0 border-l",
                      !own && "border-dashed",
                      lit ? "border-gold" : own ? "border-accent/90" : "border-faint/70",
                    )}
                    style={{ left, top: coverTop + COVER, bottom: 22 + (solo ? 0 : 2) }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPeek(null);
                      openAlbum(a);
                    }}
                    // a mouse's peek alone: under a finger the card only flashed before the tap
                    // opened the album
                    onPointerEnter={(e) => e.pointerType === "mouse" && setPeek(a.id)}
                    onPointerLeave={() => setPeek((p) => (p === a.id ? null : p))}
                    // reached by Tab, as a tip shows on keyboard focus; a click's focus shows none
                    onFocus={() => {
                      if (document.documentElement.hasAttribute("data-keyboard-nav")) setPeek(a.id);
                    }}
                    onBlur={() => setPeek((p) => (p === a.id ? null : p))}
                    aria-label={`${named}, ${a.coming ? comingLine(a.coming) : a.year}${lit ? ", playing" : ""}${own ? ", in your library" : a.coming ? "" : ", not in your library"}`}
                    className={cx(
                      "absolute -translate-x-1/2 rounded-[3px] overflow-hidden bg-raised",
                      lit ? "ring-2 ring-gold" : "ring-1 ring-edge2 hover:ring-accent/70",
                    )}
                    style={{ left, top: coverTop, width: COVER, height: COVER }}
                  >
                    <ArtImage
                      src={artSrc(a.cover, COVER)}
                      lazy
                      className="w-full h-full object-cover"
                      fallback={<span className="block w-full h-full bg-raised" />}
                    />
                  </button>
                  {peek === a.id && (
                    <AlbumPeek
                      album={a}
                      named={named}
                      own={own}
                      at={x(a.year as number)}
                      top={coverTop + COVER + 8}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {!solo && <Legend rows={rows} />}
      {/* the members without years in words, and the touring players without years apart (they
          weren't in the band) */}
      {[
        [solo ? "In the band" : "Also in the band", named.filter((m) => !m.supporting)] as const,
        [solo ? "On tour" : "Also on tour", named.filter((m) => m.supporting)] as const,
      ]
        .filter(([, who]) => who.length > 0)
        .map(([lead, who]) => (
          <div key={lead} className="text-[11.5px] text-faint">
            {`${lead}, years unknown: ${who.map((m) => m.name).join(", ")}`}
          </div>
        ))}
    </section>
  );
}

/** A bar's height, the gap between rows, a cover's side. */
const BAR = 15;
const ROW_GAP = 8;
const COVER = 30;
/** A bar's room around its name: the inset before it (left-1.5) and a little after. */
const LABEL_INSET = 10;
/** The card's width, and its cover's side. */
const PEEK_W = 152;
const PEEK_COVER = 132;

/**
 * A cover's card, shown under it after the tips' pause while the pointer is on it (or Tab has
 * reached it): the cover larger, the album's title and year, its kind, and whether it is in the
 * library or not (a click holds the screen on its page either way). Kept inside
 * the chart: centered under its cover, or held to the cover's edge near either end.
 */
function AlbumPeek({
  album,
  named,
  own,
  at,
  top,
}: {
  album: ArtistAlbum;
  named: string;
  own: boolean;
  /** The cover's place across the chart, in percent. */
  at: number;
  top: number;
}): React.JSX.Element {
  const kind = KIND_ONE[album.kind];
  const align =
    at < 20
      ? { left: `calc(${at}% - ${COVER / 2}px)` }
      : at > 80
        ? { right: `calc(${100 - at}% - ${COVER / 2}px)` }
        : { left: `calc(${at}% - ${PEEK_W / 2}px)` };
  return (
    <div
      aria-hidden
      className="band-peek pointer-events-none absolute z-20 flex flex-col gap-2 rounded-lg bg-raised p-2.5 ring-1 ring-edge2 shadow-[0_8px_24px_rgb(0_0_0/0.35)]"
      style={{ ...align, top, width: PEEK_W }}
      data-liner-band-peek={album.title}
    >
      <span
        className="block overflow-hidden rounded-[4px] bg-panel"
        style={{ width: PEEK_COVER, height: PEEK_COVER }}
      >
        <ArtImage
          src={artSrc(album.cover, PEEK_COVER)}
          className="h-full w-full object-cover"
          fallback={<span className="block h-full w-full bg-panel" />}
        />
      </span>
      <span className="flex flex-col gap-0.5">
        <span className="text-[12.5px] font-semibold leading-snug text-ink">{named}</span>
        <span className="text-[11px] text-dim">
          {[album.coming ? comingLine(album.coming) : album.year, kind]
            .filter((p) => p != null)
            .join(FACT_SEP)}
        </span>
        {!album.coming && (
          <span className={cx("text-[11px]", own ? "text-accent" : "text-faint")}>
            {own ? "In your library" : "Not found in your library"}
          </span>
        )}
      </span>
    </div>
  );
}

/** How wide a name is in a bar's face, measured once a text (a canvas's measure; an estimate
 *  where there is none). */
function useNameMeasure(): (text: string) => number {
  const cache = useRef(new Map<string, number>());
  return useMemo(() => {
    const ctx = document.createElement("canvas").getContext("2d");
    const family = getComputedStyle(document.documentElement).getPropertyValue("--font-sans");
    if (ctx) ctx.font = `600 10.5px ${family || "sans-serif"}`;
    return (text: string): number => {
      const held = cache.current.get(text);
      if (held != null) return held;
      const w = ctx ? ctx.measureText(text).width : text.length * 6.2;
      cache.current.set(text, w);
      return w;
    };
  }, []);
}

/** The years marked along the bottom: every year, a label every five (every ten past 40 years,
 *  and every year across eight or fewer, where a five-year step named one year or none). */
function yearTicks(t0: number, t1: number): Array<{ year: number; major: boolean }> {
  const step = t1 - t0 > 40 ? 10 : t1 - t0 > 8 ? 5 : 1;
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

/** The instruments the chart shows, and what its hatching means: touring players, additional
 *  members, or both, as the chart has them (yours or not is an album's line, solid or dashed, and
 *  its card's words: the legend doesn't say it). */
function Legend({ rows }: { rows: readonly Row[] }): React.JSX.Element {
  const keys = new Set(
    rows.flatMap((r) => r.lanes.flat().flatMap((p) => [p.key, ...p.stripes.map((st) => st.key)])),
  );
  const bars = rows.flatMap((r) => r.lanes.flat());
  const touring = bars.some((p) => p.m.supporting);
  const added = bars.some((p) => p.m.additional && !p.m.supporting);
  const hatched =
    touring && added ? "Touring or additional" : touring ? "Touring" : added ? "Additional" : null;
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
      {hatched && (
        <span className="inline-flex items-center gap-1.5" data-liner-band-hatched={hatched}>
          <i className="inline-block w-3.5 h-2 rounded-[2px] bg-dim/60 band-hatch" />
          {hatched}
        </span>
      )}
    </div>
  );
}
