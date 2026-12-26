import { useStore } from "@/store";
import { Chip } from "@/components/chrome/Chrome";
import { ReleaseCards, ReleaseCardsAsked } from "@/components/library/ReleaseCards";
import { cx, fmtCount } from "@/lib/format";
import {
  choiceIn,
  inRow,
  noneLine,
  openOnOutNow,
  useNewReleases,
  usePlaysRead,
  useReleaseChoices,
} from "@/lib/newReleases";

/**
 * NEW RELEASES ON THE LIBRARY'S FRONT PAGE (0.19.0), under Recently added: what has arrived here,
 * then what is new out there. One row, the view's lists in their own order: what is out, newest first,
 * then what is coming, soonest first, each card saying which; See all opens the view, with its choices of whose and how far back (the row
 * is always the last 30 days', being what is new now). It needs no library, so
 * it stands under the empty Library's own words too. Not there with its switch off, or with no
 * answer.
 */
export function NewReleasesShelf({
  seeAll,
  className,
}: {
  seeAll(): void;
  className?: string;
}): React.JSX.Element | null {
  const offered = useReleaseChoices();
  const by = choiceIn(
    useStore((s) => s.settings.newReleasesBy),
    offered,
  );
  const playsRead = usePlaysRead();
  const { value } = useNewReleases(by, "month");
  if (value === null) return null;
  const releases = value ? inRow(value) : [];
  return (
    <section data-new-releases-shelf={value ? releases.length : "asked"} className={cx(className)}>
      <div className="flex items-center gap-2 mb-0.5 px-1">
        <div className="microlabel">New releases</div>
        {releases.length > 0 && (
          <span className="text-[11px] text-faint tabular-nums">{fmtCount(releases.length)}</span>
        )}
        <Chip
          data-new-releases-all
          onClick={() => {
            openOnOutNow();
            seeAll();
          }}
          className="ml-auto"
        >
          See all
        </Chip>
      </div>
      {!value ? (
        <ReleaseCardsAsked />
      ) : releases.length === 0 ? (
        // the choice made has none just now: the view, a click away, has the others
        <div className="px-1 pt-2 text-[12.5px] text-faint">{noneLine(value.by, playsRead)}</div>
      ) : (
        <ReleaseCards releases={releases} rows={1} group={null} label="New releases" />
      )}
    </section>
  );
}
