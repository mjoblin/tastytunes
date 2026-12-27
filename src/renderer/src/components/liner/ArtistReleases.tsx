import type { NewRelease } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { releaseHold } from "@/lib/newReleases";
import { touchSized } from "@/lib/onDisplayPage";
import { cx } from "@/lib/format";
import type { LinerSubject } from "./useLinerSubject";
import { useSettledAsk } from "./useSettledAsk";
import { releaseLine } from "./releaseLine";

/** The most lines: an artist reissuing a catalog would fill the head with them. */
const MOST = 3;

/**
 * WHAT IS NEW FROM THE ARTIST (0.20.0, the Artist tab's head): a line for an album or EP on its way
 * or out in the last 30 days, "New album January 15", its title beside it, from the lists the
 * Library's New releases reads (lookups/newReleases releasesOfArtist), so behind the same switch. A
 * line opens the album's page. Nothing where there is nothing new: no placeholder either, since most
 * artists have none.
 */
export function ArtistReleases({
  name,
  subject,
}: {
  name: string;
  subject: LinerSubject;
}): React.JSX.Element | null {
  const on = useStore((s) => s.settings.artistInfo && s.settings.newReleases);
  const setLinerHold = useStore((s) => s.setLinerHold);
  const mbid = subject.artistId ?? null;
  const found = useSettledAsk<NewRelease[]>(
    "artist-releases",
    subject,
    on ? (mbid ? `${name}\u0000${mbid}` : name) : null,
    () => tt.artistReleases(name, mbid),
  );
  if (!found?.length) return null;
  return (
    <ul className="liner-arrive flex flex-col gap-1" data-liner-artist-releases={found.length}>
      {found.slice(0, MOST).map((r) => (
        <li key={r.id}>
          <button
            type="button"
            onClick={() => setLinerHold(releaseHold(r))}
            data-liner-artist-release={r.title}
            className={cx(
              "group flex max-w-full items-baseline gap-2 text-left text-[13px] leading-snug",
              touchSized() && "py-1.5",
            )}
          >
            <span className="shrink-0 text-accent">{releaseLine(r)}</span>
            <span className="min-w-0 truncate text-ink group-hover:underline decoration-1 decoration-accent/50 underline-offset-[3px]">
              {r.title}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
