import { onDisplayPage } from "@/lib/onDisplayPage";
import { Fragment, useState } from "react";
import {
  pressingKnown,
  type AlbumRecord,
  type DiscogsPressing,
  type TrackOnCopy,
} from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { LinerHint } from "./LinerHint";
import { useKeySaved } from "./useKeySaved";
import { cx } from "@/lib/format";
import { FACT_SEP } from "@/lib/mediaFacts";
import type { LinerSubject } from "./useLinerSubject";
import { useMatchedAsk } from "./useMatchedAsk";

/**
 * THIS PRESSING (0.18.0, with the reader's own Discogs token): the copy's own release as Discogs
 * lists it, under its tracks: who recorded, mastered, cut and pressed it, and what is stamped in
 * its run-out groove, with its notes. Asked only when the match names the pressing (pressingKnown),
 * since another pressing's details would be wrong for this copy. Discogs's text alone, no pictures
 * and no prices, and "Data provided by Discogs." beside it, linked to the release's page there, as
 * Discogs asks.
 */
/** How long Discogs's text may show from when it was read: six hours, its terms' most. */
const DISCOGS_SHOWS_MS = 6 * 60 * 60 * 1000;
const discogsUntil = (p: DiscogsPressing): number => p.readAt + DISCOGS_SHOWS_MS;

export function usePressing(
  subject: LinerSubject,
  copy: TrackOnCopy,
  record: AlbumRecord | null,
): DiscogsPressing | null {
  // Discogs's terms: its text shows six hours from when it was read at most
  return (
    useMatchedAsk(
      "discogs-pressing",
      subject,
      copy,
      record,
      tt.discogsPressing,
      pressingKnown,
      discogsUntil,
    ) ?? null
  );
}

/** "Mastered By" as a row's label: "Mastered by". */
const roleWords = (role: string): string => role.charAt(0) + role.slice(1).toLowerCase();

/** A Discogs date in words: "October 30, 2000", "October 2000", "2000". */
export function releasedWords(released: string | null): string | null {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(released ?? "");
  if (!m) return released;
  const [, y, mo, d] = m;
  if (!mo) return y;
  const at = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d ?? 1)));
  return at.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    ...(d ? { day: "numeric" } : {}),
    timeZone: "UTC",
  });
}

interface Row {
  label: string;
  values: { text: string; aside: string | null }[];
  /** Stamped codes, set in the etched line's type. */
  stamped: boolean;
}

/** The pressing's rows: its companies, then its credits, then what is stamped on it, each role
 *  once with its names in Discogs's order. */
export function pressingRows(p: DiscogsPressing): Row[] {
  const rows = new Map<string, Row>();
  const add = (label: string, text: string, aside: string | null, stamped: boolean): void => {
    let row = rows.get(label);
    if (!row) rows.set(label, (row = { label, values: [], stamped }));
    if (!row.values.some((v) => v.text === text && v.aside === aside))
      row.values.push({ text, aside });
  };
  for (const c of p.companies) add(roleWords(c.role), c.name, null, false);
  for (const c of p.credits)
    add(roleWords(c.role), c.name, c.tracks ? `tracks ${c.tracks}` : null, false);
  for (const i of p.identifiers) add(roleWords(i.type), i.value, i.description, true);
  return [...rows.values()];
}

/** Notes longer than this open with More. */
const NOTES_SHORT = 280;

export function PressingDetails({ pressing }: { pressing: DiscogsPressing }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const rows = pressingRows(pressing);
  const head = [pressing.formats.join("; "), pressing.country, releasedWords(pressing.released)]
    .filter((p): p is string => !!p)
    .join(FACT_SEP);
  const notes = pressing.notes;
  const long = notes != null && (notes.length > NOTES_SHORT || notes.split("\n").length > 4);
  return (
    <section className="liner-arrives flex flex-col gap-2 pt-3" data-liner-pressing>
      <div className="flex flex-col gap-0.5">
        <div className="microlabel text-dim">This edition</div>
        {head && <div className="text-[12px] text-dim">{head}</div>}
      </div>
      {rows.length > 0 && (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[12px] leading-[1.45]">
          {rows.map((r) => (
            <Fragment key={r.label}>
              <dt className="text-faint">{r.label}</dt>
              <dd className="flex flex-col gap-0.5 min-w-0">
                {r.values.map((v) => (
                  <span
                    key={`${v.text}|${v.aside ?? ""}`}
                    className={cx("break-words", r.stamped && "font-mono text-[11px]")}
                  >
                    {v.text}
                    {v.aside && <span className="text-faint font-sans">{` (${v.aside})`}</span>}
                  </span>
                ))}
              </dd>
            </Fragment>
          ))}
        </dl>
      )}
      {notes && (
        <div className="flex flex-col items-start gap-1">
          <p
            className={cx(
              "text-[11.5px] leading-[1.5] text-dim whitespace-pre-line break-words",
              long && !open && "line-clamp-4",
            )}
          >
            {notes}
          </p>
          {long && (
            <button
              type="button"
              onClick={() => setOpen(!open)}
              className="microlabel text-faint hover:text-ink"
            >
              {open ? "Less" : "More"}
            </button>
          )}
        </div>
      )}
      {onDisplayPage() ? (
        // on a second screen no real link: a long press on one opened it with no ask, past the
        // card every link out waits in (display/leaving)
        <button
          type="button"
          onClick={() => void tt.openExternal(pressing.url)}
          className="self-start text-left text-[11px] text-faint underline underline-offset-2 hover:text-ink"
          data-liner-discogs
        >
          Data provided by Discogs.
        </button>
      ) : (
        <a
          href={pressing.url}
          onClick={(e) => {
            e.preventDefault();
            void tt.openExternal(pressing.url);
          }}
          className="self-start text-[11px] text-faint underline underline-offset-2 hover:text-ink"
          data-liner-discogs
        >
          Data provided by Discogs.
        </a>
      )}
    </section>
  );
}

/** The copy's pressing under its tracks, once Discogs has said which it is; nothing until then,
 *  or with no token saved. */
export function ThisPressing({
  subject,
  copy,
  record,
}: {
  subject: LinerSubject;
  copy: TrackOnCopy;
  record: AlbumRecord | null;
}): React.JSX.Element | null {
  const pressing = usePressing(subject, copy, record);
  const notesOn = useStore((s) => s.settings.artistInfo);
  const token = useKeySaved("discogsToken");
  const match = record?.state.match ?? null;
  if (pressing) return <PressingDetails pressing={pressing} />;
  // where Discogs would have this edition's details and no token is saved: the hint (LinerHint)
  return notesOn && token === false && match?.release && pressingKnown(match) ? (
    <LinerHint id="discogs" />
  ) : null;
}
