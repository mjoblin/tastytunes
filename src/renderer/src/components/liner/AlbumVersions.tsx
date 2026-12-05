import { useState } from "react";
import type { AlbumRecord, TrackOnCopy } from "@shared/model";
import { tt } from "@/api";
import { cx } from "@/lib/format";
import { useAlbumDrOf } from "@/lib/audioAnalysis";
import { albumNodeOf } from "@/lib/mediaRef";
import { releaseLabelLine, releaseLine } from "@/lib/releaseFacts";
import type { LinerSubject } from "./useLinerSubject";
import { useMatchedAsk } from "./useMatchedAsk";
import { Asking } from "./Arriving";

/**
 * EVERY VERSION OF THE ALBUM (0.18.0, the Album tab, from the architecture calls): its pressings and
 * editions as MusicBrainz lists them (the matched release's group), worded as the release chooser
 * words them; yours first (the copy's own marked), each with the dynamic range measured on your
 * copy of it, so a remaster and an original you have both say how they measure, then the rest by
 * date, the first few until asked for all. Nothing until the copy is matched.
 */
export function AlbumVersions({
  subject,
  copy,
  record,
}: {
  subject: LinerSubject;
  copy: TrackOnCopy | null;
  record: AlbumRecord | null | undefined;
}): React.JSX.Element | null {
  const found = useMatchedAsk("album-versions", subject, copy, record, tt.albumVersions);
  const drOf = useAlbumDrOf();
  const [all, setAll] = useState(false);
  if (found === undefined) return <Asking label="Versions" />;
  if (!found || found.versions.length < 2) return null;
  const yours = found.versions.filter((v) => v.yours.length > 0 || v.current);
  const rest = found.versions.filter((v) => !yours.includes(v));
  const shown = all ? rest : rest.slice(0, OTHERS);
  const years = found.versions.map((v) => v.date?.slice(0, 4)).filter((y): y is string => !!y);
  const span =
    years.length > 1 && years[0] !== years[years.length - 1]
      ? `, ${years[0]} to ${years[years.length - 1]}`
      : "";
  const row = (v: (typeof found.versions)[number]): React.JSX.Element => (
    <li
      key={v.id}
      className={cx("flex flex-col py-2.5 leading-snug", v.current && "text-accent")}
      data-liner-version={v.id}
      data-current={v.current || undefined}
    >
      {/* the copies you have of it at the end of its first line, each chip whole */}
      <span className="flex items-baseline gap-3">
        <span className={cx("flex-1 min-w-0 text-[13px]", v.current ? "text-accent" : "text-ink")}>
          {releaseLine(v)}
        </span>
        {v.yours.map((c) => {
          const dr = drOf(albumNodeOf({ ...c, artUrl: null }));
          return (
            <span
              key={`${c.serverUdn}|${c.id}`}
              className="badge shrink-0 whitespace-nowrap"
              data-liner-version-copy
            >
              {v.current ? "This edition" : "Yours"}
              {dr != null && dr.dr > 0 ? ` · DR${dr.dr}` : ""}
            </span>
          );
        })}
      </span>
      {releaseLabelLine(v) && (
        <span className="text-[11.5px] text-faint">{releaseLabelLine(v)}</span>
      )}
    </li>
  );
  return (
    <section
      className="liner-arrives flex flex-col gap-2 pt-2"
      data-liner-versions={found.versions.length}
    >
      <div className="microlabel text-dim">Versions</div>
      <div className="text-[12.5px] text-dim">{`${found.versions.length} versions${span}.`}</div>
      <ul className="flex flex-col divide-y divide-edge">
        {yours.map(row)}
        {shown.map(row)}
      </ul>
      {/* the whole list, and back to the first few: a list opened can be closed again */}
      {rest.length > OTHERS && (
        <button
          type="button"
          onClick={() => setAll((a) => !a)}
          aria-expanded={all}
          className="self-start text-[11.5px] text-faint hover:text-ink"
          data-liner-versions-all={all || undefined}
        >
          {all ? "Show fewer" : `Show all ${found.versions.length}`}
        </button>
      )}
    </section>
  );
}

/** Other versions shown before "Show all". */
const OTHERS = 6;
