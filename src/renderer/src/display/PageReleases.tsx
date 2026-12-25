import { useState } from "react";
import { Disc3 } from "lucide-react";
import { RELEASES_SPANS, type NewRelease, type ReleasesSpan } from "@shared/model";
import { useStore } from "@/store";
import { Chip } from "@/components/chrome/Chrome";
import { Segmented } from "@/components/controls/Segmented";
import { ShowMoreChip, STEP_ROWS } from "@/components/controls/ShowMoreChip";
import { ArtImage } from "@/components/media/ArtImage";
import { useColumns } from "@/hooks/useColumns";
import { useScrollMemory } from "@/hooks/useScrollMemory";
import { artSrc } from "@/lib/artSrc";
import { cx } from "@/lib/format";
import {
  FIRST_ROWS,
  LIST_LABEL,
  listOptions,
  listShown,
  outNowAsked,
  releaseHold,
  releaseNote,
  SPAN_LABEL,
  usePlaysRead,
  useReleasesList,
  type ReleasesAnswer,
  type ReleasesList,
} from "@/lib/newReleases";
import { CARD_BUTTON, CARD_GAP, CARD_PX, CARD_SHADOW } from "./pageCards";
import { PagePicker } from "./PagePicker";
import { PageQuiet } from "./PageQuiet";
import { usePhone } from "./upright";

/** How many rows each list shows while the page lives, so a swipe back from an album finds them
 *  as they were. */
const rowsMem = new Map<string, number>();

/**
 * NEW RELEASES ON A SECOND SCREEN (0.19.0), the Library's third view there: the window's two lists,
 * what is out (as far back as chosen beside them) and what is coming, one at a time by the same
 * switch, on the page's own cards. Whose they are is chosen at the head (display/PageLibrary); a
 * screen the owner hasn't allowed is shown the popular ones alone, since the others say who is
 * played here. A tap opens the album in Liner Notes, its artist a tab away.
 */
export function PageReleases({
  span,
  onSpan,
  ...answer
}: ReleasesAnswer & {
  span: ReleasesSpan;
  onSpan(span: ReleasesSpan): void;
}): React.JSX.Element {
  const { value, near, unanswered, again } = answer;
  const playsRead = usePlaysRead();
  const [list, setList] = useReleasesList();
  const phone = usePhone();
  const shown = value ?? near;
  const by = shown?.by ?? "asked";
  const page = `${by}:${list === "out" ? span : list}`;
  const spot = useScrollMemory(`page:new-releases:${page}`);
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
  const { releases, line, failed } = listShown(list, answer, span, playsRead);
  const lists = (
    <Segmented<ReleasesList>
      className={cx(phone && "max-[520px]:w-full max-[520px]:*:flex-1")}
      size="touch"
      value={list}
      onChange={setList}
      options={listOptions(answer)}
    />
  );
  const howFar = list === "out" && (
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
  );
  return (
    <div data-page-releases={by} className="flex min-h-0 flex-1 flex-col">
      {!phone && (
        <div className="flex shrink-0 items-center justify-between gap-3 pb-2 pl-[var(--sheet-side)] pr-8">
          {lists}
          {howFar}
        </div>
      )}
      <div
        key={page}
        ref={spot}
        data-page-releases-scroll
        className="fade-edges min-h-0 flex-1 overflow-y-auto overscroll-contain pt-2 pb-[calc(env(safe-area-inset-bottom,0px)+2rem)] pl-[var(--sheet-side)] pr-8 max-sm:pr-4 [--fade-top-solid:8px] [--fade-bottom:16px]"
      >
        {phone ? (
          // the switch the row's width, then the line with how far back beside it; on its side, one row
          <div className="flex flex-wrap items-center gap-3">
            {lists}
            <div className="min-w-0 flex-1 text-[13px] text-faint">{line}</div>
            {howFar}
          </div>
        ) : (
          <div className="max-w-2xl text-[13px] text-faint">{line}</div>
        )}
        <List list={list} mem={page} releases={releases ?? []} again={failed ? again : undefined} />
      </div>
    </div>
  );
}

/** The list shown: its first rows and the rest a few at a time. */
function List({
  list,
  mem,
  releases,
  again,
}: {
  list: ReleasesList;
  mem: string;
  releases: readonly NewRelease[];
  /** They weren't answered: asks again. */
  again?: () => void;
}): React.JSX.Element {
  const [attach, columns] = useColumns(CARD_PX, CARD_GAP);
  const [rows, setRowsState] = useState(rowsMem.get(mem) ?? FIRST_ROWS);
  const setRows = (n: number): void => {
    rowsMem.set(mem, n);
    setRowsState(n);
  };
  const remaining = Math.max(0, releases.length - columns * rows);
  return (
    <section ref={attach} data-page-releases-list={list} aria-label={LIST_LABEL[list]}>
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
            <ReleaseCard key={r.id} release={r} group={list} />
          ))}
        </div>
      )}
      {(remaining > 0 || rows > FIRST_ROWS) && (
        <div className="pt-5">
          <ShowMoreChip
            size="touch"
            data-page-releases-more={list}
            more={Math.min(remaining, columns * STEP_ROWS)}
            onMore={() => setRows(rows + STEP_ROWS)}
            onCollapse={() => setRows(FIRST_ROWS)}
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
  group: ReleasesList;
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
