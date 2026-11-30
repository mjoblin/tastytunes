import { cx } from "@/lib/format";
import { ScreenTitle, GAP_BETWEEN } from "@/components/chrome/Chrome";
import type { TrackOnCopy } from "@shared/model";
import { useLinerSubject, type LinerSubject } from "@/components/liner/useLinerSubject";
import { useLinerRecord } from "@/components/liner/useLinerRecord";
import { RecordLeaf } from "@/components/liner/RecordLeaf";
import { useMeasureOnOpen } from "@/components/liner/useMeasureOnOpen";
import { TrackMeasures } from "@/components/liner/TrackMeasures";
import { LyricsFollowing } from "@/components/liner/LyricsFollowing";
import { AlbumRidge } from "@/components/liner/AlbumRidge";

/**
 * THE LINER NOTES SCREEN (0.18.0, Liner Notes step 2): the sleeve opened flat. The left leaf is
 * the record in hand (the cover and its scans, the copy's facts, its tracks, its plays, the
 * signal); the right leaf what can be measured and read of the track playing (its shape, its
 * measures, the album's loudness track by track, the lyrics). It follows what is playing, and
 * keeps the last thing played once nothing does. Below about 56rem the leaves stack.
 */
export function LinerNotesScreen(): React.JSX.Element {
  const { subject, copy } = useLinerSubject();
  return (
    <div className="@container h-full flex flex-col" data-liner-notes>
      <header className={`drag-region flex items-center ${GAP_BETWEEN} px-8 pt-8 pb-4`}>
        <ScreenTitle>Liner Notes</ScreenTitle>
        {subject && <FollowChip playing={subject.playing} />}
      </header>
      {subject ? (
        <Leaves subject={subject} copy={copy} />
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center gap-1 px-8 pb-16 text-center">
          <div className="text-[15px] text-ink">Nothing playing yet</div>
          <div className="text-[12.5px] text-dim">Play an album to see its liner notes.</div>
        </div>
      )}
    </div>
  );
}

/** Whether the screen follows the music or holds the last thing played. */
function FollowChip({ playing }: { playing: boolean }): React.JSX.Element {
  return (
    <span
      data-liner-following={playing ? "playing" : "last"}
      className={cx(
        "microlabel inline-flex items-center gap-2 rounded-lg px-2.5 py-1.5 ring-1",
        playing ? "ring-accent/50 text-accent" : "ring-edge2 text-dim",
      )}
    >
      {playing && <span className="w-[7px] h-[7px] rounded-full bg-accent" />}
      {playing ? "Following what's playing" : "Last played"}
    </span>
  );
}

/** One leaf of the open sleeve: its own scroll side by side (stacked, the page scrolls as one), the glass the side panels wear. */
function Leaf({
  side,
  children,
  label,
}: {
  side: "left" | "right";
  children: React.ReactNode;
  label: string;
}): React.JSX.Element {
  return (
    <section
      aria-label={label}
      data-liner-leaf={side}
      className={cx(
        "@min-[56rem]:min-h-0 @min-[56rem]:overflow-y-auto p-[22px] flex flex-col bg-panel/60 backdrop-blur-md border border-edge",
        side === "left"
          ? "gap-4 rounded-2xl @min-[56rem]:rounded-r-none @min-[56rem]:border-r-0"
          : "gap-0 rounded-2xl @min-[56rem]:rounded-l-none @min-[56rem]:border-l-0",
      )}
    >
      {children}
    </section>
  );
}

function Leaves({
  subject,
  copy,
}: {
  subject: LinerSubject;
  copy: TrackOnCopy | null;
}): React.JSX.Element {
  const record = useLinerRecord(subject, copy);
  // its tracks measured on opening, so every figure arrives (the pass while it plays, or a sweep)
  const measuring = useMeasureOnOpen(copy);
  return (
    <div className="flex-1 min-h-0 px-8 pb-8 grid grid-cols-1 gap-3 overflow-y-auto @min-[56rem]:overflow-visible @min-[56rem]:gap-0 @min-[56rem]:grid-cols-[minmax(270px,0.82fr)_1px_minmax(0,1.25fr)]">
      <Leaf side="left" label="The record">
        <RecordLeaf subject={subject} copy={copy} record={record} measuring={measuring} />
      </Leaf>
      <div
        aria-hidden
        className="hidden @min-[56rem]:block bg-edge2 shadow-[0_0_22px_6px_rgb(0_0_0/0.28)]"
      />
      <Leaf side="right" label="The track">
        <section className="flex flex-col gap-[11px] pb-5" data-liner-track>
          <div className="microlabel text-dim">This track</div>
          <div className="font-display font-bold text-[34px] leading-[1.05] tracking-tight">
            {subject.title}
          </div>
          {subject.artist && <div className="text-[12.5px] text-dim">{subject.artist}</div>}
        </section>
        {subject.playing && !subject.isRadio && <TrackMeasures />}
        {subject.playing && !subject.isRadio && <LyricsFollowing />}
        {copy && <AlbumRidge subject={subject} copy={copy} />}
      </Leaf>
    </div>
  );
}
