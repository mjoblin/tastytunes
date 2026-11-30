import { Disc3, RadioTower } from "lucide-react";
import { useStore } from "@/store";
import { cx, deriveNowPlaying } from "@/lib/format";
import { FACT_SEP } from "@/lib/mediaFacts";
import { ScreenTitle, GAP_BETWEEN } from "@/components/chrome/Chrome";
import { ArtImage } from "@/components/media/ArtImage";
import { useDecodedArt } from "@/hooks/useDecodedArt";
import { useBestArt } from "@/lib/bestArt";
import { useRadioCover } from "@/lib/radioCover";
import { useQueueSourceActive } from "@/hooks/useQueueSourceActive";
import type { TrackOnCopy } from "@shared/model";
import { useLinerSubject, type LinerSubject } from "@/components/liner/useLinerSubject";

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

/** One leaf of the open sleeve: its own scroll, the glass the side panels wear. */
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
        "min-h-0 overflow-y-auto p-[22px] flex flex-col bg-panel/60 backdrop-blur-md border border-edge",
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
  return (
    <div className="flex-1 min-h-0 px-8 pb-8 grid grid-cols-1 gap-3 overflow-y-auto @min-[56rem]:overflow-visible @min-[56rem]:gap-0 @min-[56rem]:grid-cols-[minmax(270px,0.82fr)_1px_minmax(0,1.25fr)]">
      <Leaf side="left" label="The record">
        <Sleeve subject={subject} copy={copy} />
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
      </Leaf>
    </div>
  );
}

/** The cover as the hero shows it, the album's name and its first facts. */
function Sleeve({
  subject,
  copy,
}: {
  subject: LinerSubject;
  copy: TrackOnCopy | null;
}): React.JSX.Element {
  const playState = useStore((s) => s.playState);
  const nowPlaying = useStore((s) => s.nowPlaying);
  const queueSourceActive = useQueueSourceActive();
  const meta = deriveNowPlaying(playState, nowPlaying);
  const heroQuery =
    !meta.isRadio && meta.title
      ? { title: meta.title, artist: meta.subtitle ?? null, album: meta.album ?? null }
      : null;
  const playingArt = useRadioCover(meta, useBestArt(meta.artUrl, heroQuery, queueSourceActive));
  const { art } = useDecodedArt(subject.playing ? playingArt : subject.artUrl);
  const year = copy?.album.year ?? null;
  const facts = [year != null ? String(year) : null, copy?.album.artist ?? subject.artist]
    .filter((p): p is string => !!p)
    .join(FACT_SEP);
  return (
    <>
      <div className="self-center w-full max-w-[250px]" data-liner-sleeve>
        <div className="aspect-square rounded-xl overflow-hidden ring-1 ring-edge2 shadow-[0_16px_40px_rgb(0_0_0/0.4)]">
          <ArtImage
            src={art}
            className="w-full h-full object-cover"
            fallback={
              <div className="w-full h-full bg-raised flex items-center justify-center">
                {subject.isRadio ? (
                  <RadioTower size={56} strokeWidth={1} className="text-faint" />
                ) : (
                  <Disc3 size={56} strokeWidth={1} className="text-faint" />
                )}
              </div>
            }
          />
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <div className="font-display font-bold text-[22px] leading-[1.15] tracking-tight">
          {copy?.album.title ?? subject.album ?? subject.title}
        </div>
        {facts && <div className="text-[12.5px] text-dim">{facts}</div>}
      </div>
    </>
  );
}
