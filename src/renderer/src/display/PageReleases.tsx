import { useState } from "react";
import { Disc3 } from "lucide-react";
import { RELEASES_SPANS, type NewRelease, type ReleasesSpan } from "@shared/model";
import { useStore } from "@/store";
import { Chip } from "@/components/chrome/Chrome";
import { COLLAPSED_ROWS, ShowMoreChip, STEP_ROWS } from "@/components/controls/ShowMoreChip";
import { ArtImage } from "@/components/media/ArtImage";
import { useColumns } from "@/hooks/useColumns";
import { useScrollMemory } from "@/hooks/useScrollMemory";
import { artSrc } from "@/lib/artSrc";
import { cx, fmtCount } from "@/lib/format";
import {
  COMING_LINE,
  COMING_NONE,
  OUT_NOW_FAILED,
  outNowAsked,
  outNowLine,
  releaseHold,
  releaseNote,
  SPAN_LABEL,
  usePlaysRead,
  type ReleasesAnswer,
} from "@/lib/newReleases";
import { CARD_BUTTON, CARD_GAP, CARD_PX, CARD_SHADOW } from "./pageCards";
import { PagePicker } from "./PagePicker";
import { PageQuiet } from "./PageQuiet";

/** How many rows each group shows while the page lives, so a swipe back from an album finds them
 *  as they were. */
const rowsMem = new Map<string, number>();

/**
 * NEW RELEASES ON A SECOND SCREEN (0.19.0), the Library's third view there: the window's two groups,
 * what is out (as far back as chosen beside its heading) and what is coming, on the page's own
 * cards. Whose they are is chosen at the head (display/PageLibrary); a screen the owner hasn't allowed is shown the popular ones alone, since
 * the others say who is played here. A tap opens the album in Liner Notes, its artist a tab away.
 */
export function PageReleases({
  value,
  near,
  unanswered,
  again,
  span,
  onSpan,
}: ReleasesAnswer & {
  span: ReleasesSpan;
  onSpan(span: ReleasesSpan): void;
}): React.JSX.Element {
  const playsRead = usePlaysRead();
  const shown = value ?? near;
  const by = shown?.by ?? "asked";
  const spot = useScrollMemory(`page:new-releases:${by}`);
  if (unanswered && !near)
    return (
      <PageQuiet>
        <span className="flex flex-col items-center gap-4">
          New releases come from ListenBrainz, which didn&apos;t answer.
          <Chip type="button" size="touch" data-page-releases-retry onClick={again}>
            Try again
          </Chip>
        </span>
      </PageQuiet>
    );
  if (!shown) return <PageQuiet>{outNowAsked(span)}</PageQuiet>;
  return (
    <div
      key={by}
      ref={spot}
      data-page-releases={by}
      className="fade-edges min-h-0 flex-1 overflow-y-auto overscroll-contain pt-2 pb-[calc(env(safe-area-inset-bottom,0px)+2rem)] pl-[var(--sheet-side)] pr-8 max-sm:pr-4 [--fade-top-solid:8px] [--fade-bottom:16px]"
    >
      <div className="space-y-9">
        <Group
          key={span}
          id="out"
          mem={`${by}|${span}`}
          title="Out now"
          line={
            value
              ? outNowLine(value.by, playsRead, span, value.out.length > 0)
              : unanswered
                ? OUT_NOW_FAILED
                : outNowAsked(span)
          }
          releases={value?.out ?? []}
          again={unanswered ? again : undefined}
          control={
            <PagePicker
              options={RELEASES_SPANS.map((s) => ({ value: s, label: SPAN_LABEL[s] }))}
              value={span}
              label={SPAN_LABEL[span]}
              listLabel="How far back"
              align="right"
              chevron
              attrs={{ "data-page-releases-span": span }}
              listAttrs={{ "data-page-releases-spans": "" }}
              onChange={onSpan}
            />
          }
        />
        <Group
          id="coming"
          mem={by}
          title="Coming up"
          line={shown.coming.length > 0 ? COMING_LINE : COMING_NONE}
          releases={shown.coming}
        />
      </div>
    </div>
  );
}

/** One of the two groups: its heading and count, its line, its first rows and the rest a few at a
 *  time. */
function Group({
  id,
  mem,
  title,
  line,
  releases,
  control,
  again,
}: {
  id: "out" | "coming";
  mem: string;
  title: string;
  line: string;
  releases: readonly NewRelease[];
  /** Beside the heading: how far back they reach. */
  control?: React.ReactNode;
  /** They weren't answered: asks again. */
  again?: () => void;
}): React.JSX.Element {
  const [attach, columns] = useColumns(CARD_PX, CARD_GAP);
  const [rows, setRowsState] = useState(rowsMem.get(`${mem}|${id}`) ?? COLLAPSED_ROWS);
  const setRows = (n: number): void => {
    rowsMem.set(`${mem}|${id}`, n);
    setRowsState(n);
  };
  const remaining = Math.max(0, releases.length - columns * rows);
  return (
    <section ref={attach} data-page-releases-group={id}>
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <div className="microlabel text-dim">{title}</div>
            {releases.length > 0 && (
              <span className="text-[12px] text-faint tabular-nums">
                {fmtCount(releases.length)}
              </span>
            )}
          </div>
          <div className="mt-1 max-w-2xl text-[13px] text-faint">{line}</div>
        </div>
        {control}
      </div>
      {again && (
        <div className="pt-4">
          <Chip type="button" size="touch" data-page-releases-retry onClick={again}>
            Try again
          </Chip>
        </div>
      )}
      {releases.length > 0 && (
        <div
          className="grid pt-4"
          style={{
            gap: CARD_GAP,
            gridTemplateColumns: `repeat(auto-fill, minmax(${CARD_PX}px, 1fr))`,
          }}
        >
          {releases.slice(0, columns * rows).map((r) => (
            <ReleaseCard key={r.id} release={r} group={id} />
          ))}
        </div>
      )}
      {(remaining > 0 || rows > COLLAPSED_ROWS) && (
        <div className="pt-5">
          <ShowMoreChip
            size="touch"
            data-page-releases-more={id}
            more={Math.min(remaining, columns * STEP_ROWS)}
            onMore={() => setRows(rows + STEP_ROWS)}
            onCollapse={() => setRows(COLLAPSED_ROWS)}
          />
        </div>
      )}
    </section>
  );
}

/** A release's card: its cover, its title, its artist and its day. */
function ReleaseCard({
  release,
  group,
}: {
  release: NewRelease;
  group: "out" | "coming";
}): React.JSX.Element {
  const openLinerNotes = useStore((s) => s.openLinerNotes);
  return (
    <button
      type="button"
      data-page-release-card
      onClick={() => openLinerNotes(releaseHold(release))}
      className={cx(CARD_BUTTON, "text-left")}
    >
      <div
        className={cx(
          "relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl bg-veil ring-1 ring-edge2",
          CARD_SHADOW,
        )}
      >
        <ArtImage
          src={artSrc(release.cover, 240)}
          lazy
          shimmer
          fallback={<Disc3 size={34} strokeWidth={1.2} className="text-dim" />}
        />
      </div>
      <div className="min-w-0 px-0.5">
        <div className="truncate text-[14px] leading-snug text-ink">{release.title}</div>
        <div className="truncate text-[12.5px] leading-snug text-dim">{release.artist}</div>
        <div className="truncate text-[11.5px] leading-snug text-faint tabular-nums">
          {releaseNote(release, group)}
        </div>
      </div>
    </button>
  );
}
