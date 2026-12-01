import { Fragment, useEffect, useRef, useState } from "react";
import type { AlbumCreditGrid, AlbumRecord, TrackOnCopy } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { cx } from "@/lib/format";
import type { LinerSubject } from "./useLinerSubject";
import { releaseRefOf } from "./useLinerRecord";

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
}: {
  subject: LinerSubject;
  copy: TrackOnCopy | null;
  record: AlbumRecord | null | undefined;
}): React.JSX.Element | null {
  const grid = useAlbumCredits(subject, copy, record);
  const [all, setAll] = useState(false);
  if (!grid) return null;
  const n = grid.tracks.length;
  // the playing track's column, when the copy's tracks are the release's one for one
  const now = subject.playing && copy && copy.tracks.length === n ? copy.at : -1;
  const shown = all ? grid.people : grid.people.slice(0, ROWS);
  const more = grid.people.length - shown.length;
  return (
    <section className="flex flex-col gap-2 pt-2" data-liner-credit-grid={grid.people.length}>
      <div className="microlabel text-dim">Who played on which track</div>
      <div className="overflow-x-auto -mx-1 px-1 pb-1">
        <table className="border-separate border-spacing-0 text-[12px]">
          <thead>
            <tr>
              <th />
              {grid.tracks.map((t, i) => (
                <th
                  key={i}
                  scope="col"
                  data-tip={t.title}
                  className={cx(
                    "tip-top w-[22px] pb-1 font-mono text-[10px] font-normal tabular-nums",
                    i === now ? "text-accent" : "text-faint",
                  )}
                >
                  {t.number}
                </th>
              ))}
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
                        title={`${p.name}: ${p.roles.join(", ")}`}
                      >
                        <span className="text-ink">{p.name}</span>{" "}
                        <span className="text-faint">{p.roles.slice(0, 3).join(", ")}</span>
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
                                data-tip={`${cell.roles.join(", ")} · ${t.title}`}
                                className="tip-top inline-block w-[7px] h-[7px] rounded-full bg-accent/85"
                                data-liner-credit-on={i}
                              />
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
      {more > 0 && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="self-start text-[11.5px] text-faint hover:text-ink"
        >
          {`And ${more} more credited`}
        </button>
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

/** The grid from main, asked once a matched release. */
function useAlbumCredits(
  subject: LinerSubject,
  copy: TrackOnCopy | null,
  record: AlbumRecord | null | undefined,
): AlbumCreditGrid | null {
  const notesOn = useStore((s) => s.settings.artistInfo);
  const release = record?.state.match?.release ?? null;
  const [got, setGot] = useState<{ of: string; grid: AlbumCreditGrid | null } | null>(null);
  const latest = useRef({ subject, copy });
  // kept current before the ask below runs (effects run in the order they're declared)
  useEffect(() => {
    latest.current = { subject, copy };
  });
  useEffect(() => {
    const ref = releaseRefOf(latest.current.subject, latest.current.copy);
    if (!release || !notesOn || !ref) return;
    let stale = false;
    void tt
      .albumCredits(ref)
      .then((grid) => {
        if (!stale) setGot({ of: release, grid });
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [release, notesOn]);
  return got?.of === release ? got.grid : null;
}
