import { useState } from "react";
import { CalendarDays, RotateCw } from "lucide-react";
import type { NewRelease, ReleasesBy } from "@shared/model";
import { useStore } from "@/store";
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
  noneLine,
  outNowLine,
  releasesLabel,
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
 * THE LIBRARY'S NEW RELEASES (0.19.0): the albums and EPs out in the last 30 days and the ones on
 * their way, by the artists chosen at the top: the most played, everyone played, or the popular
 * ones. A view beside Albums, Artists and Tracks, its toolbar staying put over its own scroller as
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
  const { value, unanswered, again } = useNewReleases(by);
  const shownBy = by ?? value?.by ?? offered[0];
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
  if (unanswered)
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
          options={offered.map((b) => ({ value: b, label: releasesLabel(b, playsRead) }))}
        />
      </div>
      <div
        // each choice is a page of its own, from its top or where it was left
        key={shownBy}
        ref={spot}
        data-new-releases-scroll
        className="min-h-0 flex-1 overflow-y-auto px-8 -mx-8 pt-1 -mt-1 pb-2"
      >
        {!value ? (
          <ReleaseCardsAsked />
        ) : value.out.length + value.coming.length === 0 ? (
          <EmptyState
            className="h-full"
            icon={CalendarDays}
            title="No new releases yet"
            caption={noneLine(value.by, playsRead)}
          />
        ) : (
          <div className="space-y-8">
            <Group
              id="out"
              title="Out now"
              line={outNowLine(value.by, playsRead)}
              releases={value.out}
              none="Nothing in the last 30 days."
            />
            <Group
              id="coming"
              title="Coming up"
              line={COMING_LINE}
              releases={value.coming}
              none="Nothing announced yet."
            />
          </div>
        )}
      </div>
    </div>
  );
}

/** One of the two groups: its heading and count, whose they are and in what order, its first rows
 *  and the rest a few at a time. */
function Group({
  id,
  title,
  line,
  releases,
  none,
}: {
  id: "out" | "coming";
  title: string;
  line: string;
  releases: readonly NewRelease[];
  /** What it says with nothing in it, the other group having some. */
  none: string;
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
  const remaining = Math.max(0, releases.length - columns * rows);
  return (
    <section ref={attach} data-new-releases-group={id}>
      <div className="flex items-baseline gap-2 px-1">
        <div className="microlabel">{title}</div>
        {releases.length > 0 && (
          <span className="text-[11px] text-faint tabular-nums">{fmtCount(releases.length)}</span>
        )}
      </div>
      <div className="mt-1 px-1 text-[12px] text-faint max-w-xl">
        {releases.length > 0 ? line : none}
      </div>
      {releases.length > 0 && (
        <ReleaseCards releases={releases} rows={rows} group={id} label={title} fill={fill} />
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
