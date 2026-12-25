import { useState } from "react";
import { CalendarDays, RotateCw } from "lucide-react";
import { RELEASES_SPANS, type NewRelease, type ReleasesBy, type ReleasesSpan } from "@shared/model";
import { useStore } from "@/store";
import { Chip } from "@/components/chrome/Chrome";
import { EmptyState } from "@/components/chrome/EmptyState";
import { Segmented } from "@/components/controls/Segmented";
import { COLLAPSED_ROWS, ShowMoreChip, STEP_ROWS } from "@/components/controls/ShowMoreChip";
import { ReleaseCards, ReleaseCardsAsked } from "@/components/library/ReleaseCards";
import { useColumns } from "@/hooks/useColumns";
import { useScrollMemory } from "@/hooks/useScrollMemory";
import { fmtCount } from "@/lib/format";
import {
  choiceIn,
  COMING_LINE,
  COMING_NONE,
  OUT_NOW_FAILED,
  outNowAsked,
  outNowLine,
  RELEASES_LABEL,
  SPAN_LABEL,
  useNewReleases,
  usePlaysRead,
  useReleaseChoices,
} from "@/lib/newReleases";

const BUTTON =
  "mt-1 flex items-center gap-2 px-3 py-1.5 rounded-lg ring-1 ring-edge bg-panel/70 text-[12.5px] text-dim hover:text-ink hover:ring-edge2 hover:bg-raised/70 motion-safe:active:scale-90 transition-all";

/** How many rows each group shows, for the session, so a step to an album and back finds the page
 *  as it was (its scroll is useScrollMemory's). */
const rowsMem: Record<"out" | "coming", number> = { out: COLLAPSED_ROWS, coming: COLLAPSED_ROWS };

/**
 * THE LIBRARY'S NEW RELEASES (0.19.0): the albums and EPs out lately, as far back as chosen beside
 * their heading, and the ones on their way, by the artists chosen at the top: the most played,
 * everyone played, or the popular ones. A view beside Albums, Artists and Tracks, its toolbar staying put over its own scroller as
 * theirs do, though what it shows comes from outside the library.
 */
export function ReleasesView(): React.JSX.Element {
  const on = useStore((s) => s.settings.newReleases);
  const saveSettings = useStore((s) => s.saveSettings);
  const jumpToSettingsTab = useStore((s) => s.jumpToSettingsTab);
  const offered = useReleaseChoices();
  const by = choiceIn(
    useStore((s) => s.settings.newReleasesBy),
    offered,
  );
  const playsRead = usePlaysRead();
  const span = useStore((s) => s.settings.newReleasesSpan);
  const { value, near, unanswered, again } = useNewReleases(by, span);
  const shown = value ?? near;
  const shownBy = by ?? shown?.by ?? offered[0];
  const spot = useScrollMemory(`library:new-releases:${shownBy}`);

  if (!on)
    return (
      <EmptyState
        className="h-full"
        icon={CalendarDays}
        title="New releases is off"
        caption="Turn it on in Settings › Connections to see new albums and EPs here."
      >
        <button onClick={() => jumpToSettingsTab("connections")} className={BUTTON}>
          Open Settings
        </button>
      </EmptyState>
    );
  if (unanswered && !near)
    return (
      <EmptyState
        className="h-full"
        icon={CalendarDays}
        title="ListenBrainz unreachable"
        caption="New releases come from ListenBrainz, which didn't answer. Check the connection and try again."
      >
        <button data-new-releases-retry onClick={again} className={BUTTON}>
          <RotateCw size={13} /> Retry
        </button>
      </EmptyState>
    );
  return (
    <div data-new-releases={value?.by ?? "asked"} className="h-full min-h-0 flex flex-col">
      <div className="flex items-start pb-3 shrink-0">
        <Segmented<ReleasesBy>
          value={shownBy}
          onChange={(newReleasesBy) => {
            // another choice's lists start at their top, on their first rows
            rowsMem.out = rowsMem.coming = COLLAPSED_ROWS;
            void saveSettings({ newReleasesBy });
          }}
          options={offered.map((b) => ({ value: b, label: RELEASES_LABEL[b] }))}
        />
      </div>
      <div
        // each choice is a page of its own, from its top or where it was left
        key={shownBy}
        ref={spot}
        data-new-releases-scroll
        className="min-h-0 flex-1 overflow-y-auto px-8 -mx-8 pt-1 -mt-1 pb-2"
      >
        <div className="space-y-8">
          <Group
            // another span is another list, on its first rows
            key={span}
            id="out"
            title="Out now"
            line={
              value
                ? outNowLine(value.by, playsRead, span, value.out.length > 0)
                : unanswered
                  ? OUT_NOW_FAILED
                  : outNowAsked(span)
            }
            releases={value?.out ?? null}
            again={unanswered ? again : undefined}
            control={
              <Segmented<ReleasesSpan>
                value={span}
                onChange={(newReleasesSpan) => {
                  rowsMem.out = COLLAPSED_ROWS;
                  void saveSettings({ newReleasesSpan });
                }}
                options={RELEASES_SPANS.map((s) => ({ value: s, label: SPAN_LABEL[s] }))}
              />
            }
          />
          {shown && (
            <Group
              id="coming"
              title="Coming up"
              line={shown.coming.length > 0 ? COMING_LINE : COMING_NONE}
              releases={shown.coming}
            />
          )}
        </div>
      </div>
    </div>
  );
}

/** One of the two groups: its heading and count, its line, its first rows and the rest a few at a
 *  time. */
function Group({
  id,
  title,
  line,
  releases,
  control,
  again,
}: {
  id: "out" | "coming";
  title: string;
  line: string;
  /** null while they are asked for, or when they weren't answered (`again`). */
  releases: readonly NewRelease[] | null;
  /** Beside the heading: how far back they reach. */
  control?: React.ReactNode;
  again?: () => void;
}): React.JSX.Element {
  const cardSize = useStore((s) => s.settings.presetCardSize);
  const gap = useStore((s) => s.settings.presetGap);
  const fill = useStore((s) => s.settings.presetFillRows);
  const [rows, setRowsState] = useState(rowsMem[id]);
  const setRows = (n: number): void => {
    rowsMem[id] = n;
    setRowsState(n);
  };
  const [attach, columns] = useColumns(cardSize, gap);
  const count = releases?.length ?? 0;
  const remaining = Math.max(0, count - columns * rows);
  return (
    <section ref={attach} data-new-releases-group={id}>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-1">
        <div className="min-w-0 flex-1 basis-64">
          <div className="flex items-baseline gap-2">
            <div className="microlabel">{title}</div>
            {count > 0 && (
              <span className="text-[11px] text-faint tabular-nums">{fmtCount(count)}</span>
            )}
          </div>
          <div className="mt-1 text-[12px] text-faint max-w-xl">{line}</div>
        </div>
        {control}
      </div>
      {releases && count > 0 && (
        <ReleaseCards releases={releases} rows={rows} group={id} label={title} fill={fill} />
      )}
      {!releases && !again && <ReleaseCardsAsked fill={fill} />}
      {again && (
        <div className="mt-3 px-1">
          <Chip data-new-releases-retry onClick={again}>
            <RotateCw size={13} /> Retry
          </Chip>
        </div>
      )}
      {(remaining > 0 || rows > COLLAPSED_ROWS) && (
        <div className="mt-4 px-1">
          <ShowMoreChip
            data-new-releases-more={id}
            more={Math.min(remaining, columns * STEP_ROWS)}
            onMore={() => setRows(rows + STEP_ROWS)}
            onCollapse={() => setRows(COLLAPSED_ROWS)}
          />
        </div>
      )}
    </section>
  );
}
