import { useState } from "react";
import { CalendarDays, RotateCw } from "lucide-react";
import { RELEASES_SPANS, type NewRelease, type ReleasesBy, type ReleasesSpan } from "@shared/model";
import { useStore } from "@/store";
import { Chip } from "@/components/chrome/Chrome";
import { LENS_BAR_AT_EDGE } from "./lenses/lensShared";
import { EmptyState } from "@/components/chrome/EmptyState";
import { Segmented } from "@/components/controls/Segmented";
import { ShowMoreChip, STEP_ROWS } from "@/components/controls/ShowMoreChip";
import { ReleaseCards, ReleaseCardsAsked } from "@/components/library/ReleaseCards";
import { useColumns } from "@/hooks/useColumns";
import { useScrollMemory } from "@/hooks/useScrollMemory";
import {
  choiceIn,
  FIRST_ROWS,
  LIST_LABEL,
  listOptions,
  listShown,
  RELEASES_LABEL,
  SPAN_LABEL,
  useNewReleases,
  useReleaseChoices,
  useReleasesList,
  type ReleasesList,
} from "@/lib/newReleases";

const BUTTON =
  "mt-1 flex items-center gap-2 px-3 py-1.5 rounded-lg ring-1 ring-edge bg-panel/70 text-[12.5px] text-dim hover:text-ink hover:ring-edge2 hover:bg-raised/70 motion-safe:active:scale-90 transition-all";

/** How many rows each list shows, for the session, so a step to an album and back finds the page
 *  as it was (its scroll is useScrollMemory's). */
const rowsMem: Record<ReleasesList, number> = { out: FIRST_ROWS, coming: FIRST_ROWS };

/**
 * THE LIBRARY'S NEW RELEASES (0.19.0): the albums and EPs out lately, or the ones on their way, a
 * switch between the two with how many each holds, by the artists chosen at the top: the most
 * played, the library's own, or the popular ones. A view beside Albums, Artists and Tracks, its
 * toolbar staying put over its own scroller as theirs do, though what it shows comes from outside
 * the library. How far back they reach is Out now's alone, so it leaves with it.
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
  const span = useStore((s) => s.settings.newReleasesSpan);
  const answer = useNewReleases(by, span);
  const { value, near, unanswered, again } = answer;
  const shownBy = by ?? (value ?? near)?.by ?? offered[0];
  const [list, setList] = useReleasesList();
  // each choice, list and span is a page of its own, from its top or where it was left
  const page = `${shownBy}:${list === "out" ? span : list}`;
  const spot = useScrollMemory(`library:new-releases:${page}`);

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
  const { releases, line, failed } = listShown(list, answer, span);
  // a choice that isn't answered leaves the others there to choose
  const unreached = unanswered && !near;
  return (
    <div data-new-releases={value?.by ?? "asked"} className="h-full min-h-0 flex flex-col">
      <div className="flex items-start pb-3 shrink-0">
        <Segmented<ReleasesBy>
          value={shownBy}
          onChange={(newReleasesBy) => {
            // another choice's lists start on their first rows
            rowsMem.out = rowsMem.coming = FIRST_ROWS;
            void saveSettings({ newReleasesBy });
          }}
          options={offered.map((b) => ({ value: b, label: RELEASES_LABEL[b] }))}
        />
      </div>
      {unreached ? (
        <EmptyState
          className="min-h-0 flex-1"
          icon={CalendarDays}
          title="ListenBrainz unreachable"
          caption="New releases come from ListenBrainz, which didn't answer. Check the connection and try again."
        >
          <button data-new-releases-retry onClick={again} className={BUTTON}>
            <RotateCw size={13} /> Retry
          </button>
        </EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pb-2 shrink-0">
            <Segmented<ReleasesList>
              value={list}
              onChange={setList}
              options={listOptions(answer)}
            />
            {list === "out" && (
              <Segmented<ReleasesSpan>
                className="ml-auto"
                value={span}
                onChange={(newReleasesSpan) => {
                  rowsMem.out = FIRST_ROWS;
                  void saveSettings({ newReleasesSpan });
                }}
                options={RELEASES_SPANS.map((s) => ({ value: s, label: SPAN_LABEL[s] }))}
              />
            )}
          </div>
          <div
            key={page}
            ref={spot}
            data-new-releases-scroll
            className={`min-h-0 flex-1 overflow-y-auto pl-8 -ml-8 pt-1 -mt-1 pb-2 ${LENS_BAR_AT_EDGE}`}
          >
            <List list={list} line={line} releases={releases} again={failed ? again : undefined} />
          </div>
        </>
      )}
    </div>
  );
}

/** The list shown: its line, its first rows and the rest a few at a time. */
function List({
  list,
  line,
  releases,
  again,
}: {
  list: ReleasesList;
  line: string;
  /** null while they are asked for, or when they weren't answered (`again`). */
  releases: readonly NewRelease[] | null;
  again?: () => void;
}): React.JSX.Element {
  const cardSize = useStore((s) => s.settings.presetCardSize);
  const gap = useStore((s) => s.settings.presetGap);
  const fill = useStore((s) => s.settings.presetFillRows);
  const [rows, setRowsState] = useState(rowsMem[list]);
  const setRows = (n: number): void => {
    rowsMem[list] = n;
    setRowsState(n);
  };
  const [attach, columns] = useColumns(cardSize, gap);
  const count = releases?.length ?? 0;
  const remaining = Math.max(0, count - columns * rows);
  return (
    <section ref={attach} data-new-releases-list={list}>
      <div className="px-1 text-[12px] text-faint max-w-xl">{line}</div>
      {releases && count > 0 && (
        <ReleaseCards
          releases={releases}
          rows={rows}
          group={list}
          label={LIST_LABEL[list]}
          fill={fill}
        />
      )}
      {!releases && !again && <ReleaseCardsAsked fill={fill} />}
      {again && (
        <div className="mt-3 px-1">
          <Chip data-new-releases-retry onClick={again}>
            <RotateCw size={13} /> Retry
          </Chip>
        </div>
      )}
      {(remaining > 0 || rows > FIRST_ROWS) && (
        <div className="mt-4 px-1">
          <ShowMoreChip
            data-new-releases-more={list}
            more={Math.min(remaining, columns * STEP_ROWS)}
            onMore={() => setRows(rows + STEP_ROWS)}
            onCollapse={() => setRows(FIRST_ROWS)}
          />
        </div>
      )}
    </section>
  );
}
