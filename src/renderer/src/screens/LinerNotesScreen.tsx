import { useState } from "react";
import { cx } from "@/lib/format";
import { Segmented } from "@/components/controls/Segmented";
import { GalleryTab } from "@/components/liner/GalleryTab";
import { useStore } from "@/store";
import { ScreenTitle, GAP_BETWEEN } from "@/components/chrome/Chrome";
import type { TrackOnCopy } from "@shared/model";
import { useLinerSubject, type LinerSubject } from "@/components/liner/useLinerSubject";
import { useLinerRecord } from "@/components/liner/useLinerRecord";
import { RecordLeaf } from "@/components/liner/RecordLeaf";
import { useMeasureOnOpen } from "@/components/liner/useMeasureOnOpen";
import { useSubjectSettled } from "@/components/liner/useSubjectSettled";
import { TheAlbum, TheArtist, ThisTrack } from "@/components/liner/WrittenNotes";
import { ArtistShelf } from "@/components/liner/ArtistShelf";

/**
 * THE LINER NOTES SCREEN (0.18.0, Liner Notes step 2): the sleeve opened flat. The left leaf is
 * the record in hand (the cover and its scans, the copy's facts, its tracks, its plays, the
 * signal); the right leaf what can be measured and read of it (step 3: the track, the album and
 * the artist, each with what is written about it, between the track's shape and measures, its
 * lyrics and the album's loudness track by track). It follows what is playing, and keeps the last
 * thing played once nothing does. Below about 56rem the leaves stack.
 */
/** The tab last shown this session: Liner Notes opens on it again. */
let lastTab: LinerTab = "notes";
type LinerTab = "notes" | "gallery";

export function LinerNotesScreen(): React.JSX.Element {
  const { subject, copy } = useLinerSubject();
  const [tab, setTab] = useState<LinerTab>(lastTab);
  const choose = (t: LinerTab): void => {
    lastTab = t;
    setTab(t);
  };
  return (
    <div className="@container h-full flex flex-col" data-liner-notes data-liner-tab={tab}>
      <header className={`drag-region flex items-center ${GAP_BETWEEN} px-8 pt-8 pb-4`}>
        <ScreenTitle>Liner Notes</ScreenTitle>
        {subject && (
          <Segmented<LinerTab>
            className="w-fit"
            value={tab}
            onChange={choose}
            options={[
              { value: "notes", label: "Notes" },
              { value: "gallery", label: "Gallery" },
            ]}
          />
        )}
        {subject && <FollowChip subject={subject} />}
      </header>
      {subject && tab === "gallery" ? (
        <GalleryTab />
      ) : subject ? (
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

/** Whether the screen follows the music or holds the last thing played; held on an album or an
 *  artist from their page, the way back to following. */
function FollowChip({ subject }: { subject: LinerSubject }): React.JSX.Element {
  const setLinerHold = useStore((s) => s.setLinerHold);
  const chip = "microlabel inline-flex items-center gap-2 rounded-lg px-2.5 py-1.5 ring-1";
  if (subject.held)
    return (
      <button
        type="button"
        onClick={() => setLinerHold(null)}
        data-liner-following="held"
        className={cx(
          chip,
          "ring-edge2 text-dim hover:text-ink hover:ring-accent/50 transition-colors",
        )}
      >
        Follow what's playing
      </button>
    );
  return (
    <span
      data-liner-following={subject.playing ? "playing" : "last"}
      className={cx(chip, subject.playing ? "ring-accent/50 text-accent" : "ring-edge2 text-dim")}
    >
      {subject.playing && <span className="w-[7px] h-[7px] rounded-full bg-accent" />}
      {subject.playing ? "Following what's playing" : "Last played"}
    </span>
  );
}

/** One leaf of the open sleeve: its own scroll side by side (stacked, the page scrolls as one), the glass the side panels wear. */
function Leaf({
  side,
  children,
  label,
  alone = false,
}: {
  side: "left" | "right";
  children: React.ReactNode;
  label: string;
  /** The only leaf (an artist held with Liner notes off: nothing is written to open beside it). */
  alone?: boolean;
}): React.JSX.Element {
  return (
    <section
      aria-label={label}
      data-liner-leaf={side}
      className={cx(
        "@min-[56rem]:min-h-0 @min-[56rem]:overflow-y-auto p-[22px] flex flex-col bg-panel/60 backdrop-blur-md border border-edge",
        alone
          ? "gap-4 rounded-2xl"
          : side === "left"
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
  // one settle for everything the screen asks the world (useSubjectSettled)
  const settled = useSubjectSettled(subject);
  const record = useLinerRecord(subject, copy, settled);
  // its tracks measured on opening, so every figure arrives (the pass while it plays, or a sweep)
  const measuring = useMeasureOnOpen(copy, settled);
  // an artist held with nothing to read of them: their shelf alone, the width its own
  const notesOn = useStore((s) => s.settings.artistInfo);
  const alone = subject.held === "artist" && !notesOn;
  return (
    <div
      className={cx(
        "flex-1 min-h-0 px-8 pb-8 grid grid-cols-1 gap-3 overflow-y-auto @min-[56rem]:overflow-visible @min-[56rem]:gap-0",
        !alone && "@min-[56rem]:grid-cols-[minmax(270px,0.82fr)_1px_minmax(0,1.25fr)]",
      )}
    >
      <Leaf
        side="left"
        alone={alone}
        label={subject.held === "artist" ? "Their albums" : "The record"}
      >
        {subject.held === "artist" && subject.artist ? (
          <ArtistShelf name={subject.artist} />
        ) : (
          <RecordLeaf subject={subject} copy={copy} record={record} measuring={measuring} />
        )}
      </Leaf>
      {!alone && (
        <>
          <div
            aria-hidden
            className="hidden @min-[56rem]:block bg-edge2 shadow-[0_0_22px_6px_rgb(0_0_0/0.28)]"
          />
          <Leaf side="right" label="The notes">
            {!subject.held && <ThisTrack subject={subject} copy={copy} />}
            {subject.held !== "artist" && (
              <TheAlbum subject={subject} copy={copy} settled={settled} />
            )}
            <TheArtist subject={subject} settled={settled} />
          </Leaf>
        </>
      )}
    </div>
  );
}
