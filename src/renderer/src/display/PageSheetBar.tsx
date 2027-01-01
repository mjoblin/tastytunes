import { Pause, Play, SkipBack, SkipForward, Square } from "lucide-react";
import { useStore } from "@/store";
import { useVolume } from "./control";
import { Disc, MuteDisc } from "./pagePress";
import { PageHeartDisc } from "./PageHeartDisc";
import { PageBarNow } from "./PageBarNow";
import { PageModeDisc } from "./PageModeDisc";
import { VolumeCapsule } from "./PageVolume";
import { useAbilities } from "./abilities";
import { musicGoing } from "./rest";
import { useBarShows } from "./sheetBar";
import { QueueDisc, type SheetQueue } from "./PageSheetQueue";

/**
 * The bar along the foot of Liner Notes, the Library and Radio on a second screen (display/sheetBar):
 * what plays at the start (PageBarNow, the way to its album) and its heart, previous, play or
 * pause and next in the middle, between shuffle and repeat where there is the width
 * (PageModeDisc), and the queue's button (PageSheetQueue) and the volume with mute at the end,
 * each the display's own disc at a bar's size and on the same rules (a disc the source can't use
 * now dimmed in its place, Stop in pause's place for a station, the volume only where the streamer
 * has one to change and its switch is on). A press the app didn't do is said
 * over the bar, on the screen's own line (PageLiner's SheetLine).
 */
export function PageSheetBar({
  queue = null,
}: {
  /** The queue's button and whether it is open, where this screen may have it. */
  queue?: SheetQueue | null;
}): React.JSX.Element | null {
  const shows = useBarShows();
  const can = useAbilities();
  const playing = useStore((s) => musicGoing(s.playState?.state));
  // the volume on its own line (display/control): the bar drawn again at a step, the page not
  const vol = useVolume();
  if (!shows) return null;
  return (
    <div
      data-page-sheet-bar
      // on the screen's own wash, as the screen above it is (the art showing through), its rule
      // the line between them. THE HOME BAR'S ROOM IS THE BAR'S OWN (0.19.0): shared over and
      // under it (less the 4px each disc's target adds), where all of it stood under the bar and
      // its content sat high; the column over it keeps none while the bar shows (PageLiner)
      // PLAY IN THE MIDDLE while the end fits its half; where it doesn't (the smallest iPad upright)
      // the end keeps its size and the song's name gives way, the three nearer each other first
      className="relative grid shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(max-content,1fr)] items-center gap-4 max-[1079px]:gap-2.5 border-t border-edge px-8 py-[max(10px,calc(env(safe-area-inset-bottom,0px)-4px))] select-none"
    >
      <div className="flex min-w-0 items-center gap-2">
        <PageBarNow list={queue?.open ? () => queue.onOpen(false) : null} />
        <PageHeartDisc bare="panel" />
      </div>
      <div className="flex items-center gap-[var(--bar-gap,8px)]">
        <PageModeDisc mode="shuffle" can={can} place="bar" />
        <Disc verb="previous" label="Previous" size="bar" disabled={!can.canPrev}>
          <SkipBack size={18} fill="currentColor" />
        </Disc>
        {!can.canToggle && can.canStop ? (
          <Disc verb="stop" label="Stop" size="barMain">
            <Square size={20} fill="currentColor" />
          </Disc>
        ) : (
          <Disc
            verb="toggle"
            label={playing ? "Pause" : "Play"}
            size="barMain"
            disabled={!can.canToggle}
          >
            {playing ? (
              <Pause size={24} fill="currentColor" />
            ) : (
              <Play size={24} fill="currentColor" className="translate-x-0.5" />
            )}
          </Disc>
        )}
        <Disc verb="next" label="Next" size="bar" disabled={!can.canNext}>
          <SkipForward size={18} fill="currentColor" />
        </Disc>
        <PageModeDisc mode="repeat" can={can} place="bar" />
      </div>
      <div
        className="flex items-center justify-end gap-[var(--bar-gap,8px)]"
        data-page-sheet-bar-volume
      >
        {queue && <QueueDisc queue={queue} />}
        {vol && (
          <>
            <MuteDisc muted={vol.muted === true} size="bar" />
            {/* minus, the level and plus in one capsule, as beside the transport; the level here
                says it and opens nothing (display/PageVolume) */}
            <VolumeCapsule vol={vol} size="bar" />
          </>
        )}
      </div>
    </div>
  );
}
