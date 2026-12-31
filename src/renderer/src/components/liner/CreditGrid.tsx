import { Fragment, useState } from "react";
import type { AlbumOfGroup, AlbumRecord, TrackOnCopy } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { cx } from "@/lib/format";
import { FACT_SEP } from "@/lib/mediaFacts";
import { onDisplayPage } from "@/lib/onDisplayPage";
import type { LinerSubject } from "./useLinerSubject";
import { useMatchedAsk } from "./useMatchedAsk";
import { Asking } from "./Arriving";
import { PersonLink } from "./PersonLink";
import { MoreLine } from "./MoreLine";
import { gridTrackHold } from "./trackPlace";

/**
 * WHO PLAYED ON WHICH TRACK (0.18.0, the Album tab, from the architecture calls; the classic liner
 * notes' credits page): the matched release's people down the side (the players, then the writers,
 * then production, each with their roles), its tracks across, a dot where someone is on a track
 * (what they did there on hover), and how many tracks each is on. The playing track's column is
 * lit. Main reads it from the release's kept answer (lookups/albumCredits), asking nothing; nothing
 * shows when no recording of the release names anyone.
 */
export function CreditGrid({
  subject,
  copy,
  record,
  given,
}: {
  subject: LinerSubject;
  copy: TrackOnCopy | null;
  record: AlbumRecord | null | undefined;
  /** An album the library doesn't have: its own read, the grid with it (useMissingAlbum). */
  given?: AlbumOfGroup | null;
}): React.JSX.Element | null {
  const page = onDisplayPage();
  const asked = useMatchedAsk("album-credits", subject, copy, record, tt.albumCredits);
  const grid = given !== undefined ? (given?.credits ?? null) : asked;
  const [all, setAll] = useState(false);
  const setLinerHold = useStore((s) => s.setLinerHold);
  if (grid === undefined) return <Asking label="Who played what" />;
  if (!grid) return null;
  const n = grid.tracks.length;
  // the playing track's column, when the copy's tracks are the release's one for one
  const now = subject.playing && copy && copy.tracks.length === n ? copy.at : -1;
  const shown = all ? grid.people : grid.people.slice(0, ROWS);
  return (
    <section
      className="liner-arrives flex flex-col gap-2 pt-2"
      data-liner-credit-grid={grid.people.length}
    >
      <div className="microlabel text-dim">Who played what</div>
      <div className="overflow-x-auto -mx-1 px-1 pb-1">
        <table className="border-separate border-spacing-0 text-[12px]">
          <thead>
            <tr>
              <th />
              {grid.tracks.map((t, i) => {
                // a number opens its track in the window; under a finger, too small to be a button,
                // it says its title (display/tapTip)
                const hold = page ? null : gridTrackHold(grid, i, subject, copy, given);
                return (
                  <th
                    key={i}
                    scope="col"
                    data-tip={t.title}
                    className={cx(
                      "tip-top w-[22px] p-0 font-mono text-[10px] font-normal tabular-nums",
                      i === now ? "text-accent" : "text-faint",
                    )}
                  >
                    {hold ? (
                      <button
                        type="button"
                        onClick={() => setLinerHold(hold)}
                        aria-label={`Liner Notes for ${t.title}`}
                        data-liner-credit-track={i}
                        className="block w-full rounded-sm py-1 hover:bg-veil2 hover:text-ink"
                      >
                        {t.number}
                      </button>
                    ) : (
                      <span className="block py-1">{t.number}</span>
                    )}
                  </th>
                );
              })}
              <th />
            </tr>
          </thead>
          <tbody>
            {KINDS.map(([kind, label]) => {
              const rows = shown.filter((p) => p.kind === kind);
              if (rows.length === 0) return null;
              return (
                <Fragment key={kind}>
                  <tr>
                    <td colSpan={n + 2} className="microlabel text-faint pt-3 pb-1">
                      {label}
                    </td>
                  </tr>
                  {rows.map((p) => (
                    <tr key={`${p.name}|${p.kind}`} data-liner-credit-row={p.name}>
                      <th
                        scope="row"
                        className="text-left font-normal pr-4 py-[3px] max-w-[260px] truncate"
                        // cut off when long, so its words are a tip: the pointer's own in the
                        // window, a tap's on a second screen (display/tapTip)
                        {...{ [page ? "data-tip" : "title"]: `${p.name}: ${p.roles.join(", ")}` }}
                      >
                        <PersonLink name={p.name} id={p.id} className="text-ink" />{" "}
                        {/* the roles set a little apart from the name they follow, a real space
                            beside the margin so the words copy and read as two */}
                        <span className="ml-1 text-faint">{p.roles.slice(0, 3).join(", ")}</span>
                      </th>
                      {grid.tracks.map((t, i) => {
                        const cell = p.on.find((c) => c.track === i);
                        return (
                          <td
                            key={i}
                            className={cx("text-center align-middle", i === now && "bg-veil")}
                          >
                            {cell ? (
                              <span
                                // the cell's width to point at or tap, the dot small inside it
                                data-tip={`${cell.roles.join(", ")}${FACT_SEP}${t.title}`}
                                className="tip-top inline-grid h-[18px] w-[22px] place-items-center align-middle"
                                data-liner-credit-on={i}
                              >
                                <span className="h-[7px] w-[7px] rounded-full bg-accent/85" />
                              </span>
                            ) : (
                              <span className="inline-block w-[3px] h-[3px] rounded-full bg-edge2" />
                            )}
                          </td>
                        );
                      })}
                      <td className="pl-3 font-mono text-[10.5px] text-faint tabular-nums">
                        {p.on.length}
                      </td>
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {grid.people.length > ROWS && (
        <MoreLine
          open={all}
          more={`And ${grid.people.length - ROWS} more credited`}
          less="Show fewer"
          onToggle={() => setAll(!all)}
        />
      )}
    </section>
  );
}

/** Rows shown before "And N more credited". */
const ROWS = 24;

const KINDS = [
  ["performers", "Performers"],
  ["writing", "Writing"],
  ["production", "Production"],
] as const;
