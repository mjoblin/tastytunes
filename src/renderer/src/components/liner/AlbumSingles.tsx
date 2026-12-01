import { useEffect, useRef, useState } from "react";
import type { AlbumSingle, TrackOnCopy } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import type { LinerSubject } from "./useLinerSubject";
import { releaseRefOf } from "./useLinerRecord";

/**
 * THE SINGLES FROM IT (0.18.0, the Album tab, from the architecture calls): which of the album's
 * tracks came out as singles, and when, from the artist's singles as MusicBrainz lists them
 * (lookups/artistAlbums albumSingles: one request an artist, kept). Asked once a copy; nothing
 * when none of its tracks was a single, or with Liner notes off.
 */
export function AlbumSingles({
  subject,
  copy,
}: {
  subject: LinerSubject;
  copy: TrackOnCopy | null;
}): React.JSX.Element | null {
  const notesOn = useStore((s) => s.settings.artistInfo);
  const key = copy?.album.copy?.key ?? null;
  const [got, setGot] = useState<{ of: string; singles: AlbumSingle[] | null } | null>(null);
  const latest = useRef({ subject, copy });
  // kept current before the ask below runs (effects run in the order they're declared)
  useEffect(() => {
    latest.current = { subject, copy };
  });
  useEffect(() => {
    const ref = releaseRefOf(latest.current.subject, latest.current.copy);
    if (!key || !notesOn || !ref) return;
    let stale = false;
    void tt
      .albumSingles(ref)
      .then((singles) => {
        if (!stale) setGot({ of: key, singles });
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [key, notesOn]);
  const singles = got?.of === key ? got.singles : null;
  if (!copy || !singles?.length) return null;
  return (
    <section className="flex flex-col gap-2 pt-2" data-liner-singles={singles.length}>
      <div className="microlabel text-dim">The singles</div>
      <ul className="flex flex-col gap-1 text-[13px] leading-snug">
        {singles.map((s) => (
          <li
            key={`${s.title}|${s.date ?? ""}`}
            className="flex items-baseline gap-2"
            data-liner-single={s.title}
          >
            <span className="w-5 shrink-0 text-right font-mono text-[11px] text-faint tabular-nums">
              {s.track + 1}
            </span>
            <span className="text-ink">{s.title}</span>
            {s.date && <span className="text-dim">{dateWords(s.date)}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** A MusicBrainz date as words: "September 1994", "1994". */
function dateWords(date: string): string {
  const [y, m] = date.split("-");
  const month = m ? MONTHS[Number(m) - 1] : null;
  return month ? `${month} ${y}` : y;
}
