import { useCallback } from "react";
import { Pause, Play, SkipBack, SkipForward, Square } from "lucide-react";
import { cx } from "@/lib/format";
import { deriveNowPlaying } from "@/lib/format";
import { FACT_SEP } from "@/lib/mediaFacts";
import { useStore } from "@/store";
import { useControl, useVolume } from "./control";
import { useLocked, useSheetBarSetting } from "./controlSettings";
import { Disc, HINT_PILL, MuteDisc, PASSING_LINE_MS, PressSay, useLine } from "./pagePress";
import { VolumeCapsule } from "./PageVolume";
import { useAbilities } from "./PageTransport";
import { musicGoing } from "./rest";
import { barShows, useBarRoom } from "./sheetBar";

/**
 * The bar along the foot of Liner Notes, the Library and Radio on a second screen (display/sheetBar):
 * what plays at the start, previous, play or pause and next in the middle, and the volume with
 * mute at the end, each the display's own disc at a bar's size and on the same rules (a disc the
 * source can't use now dimmed in its place, Stop in pause's place for a station, the volume only
 * where the streamer has one to change and its switch is on). A press the app didn't do is said over
 * the bar, as the display says it over its buttons.
 */
export function PageSheetBar(): React.JSX.Element | null {
  const control = useControl();
  const [locked] = useLocked();
  const [on] = useSheetBarSetting();
  const room = useBarRoom();
  const can = useAbilities();
  const playing = useStore((s) => musicGoing(s.playState?.state));
  // what plays, a string at a time: a selector handing back a new object each read loops the
  // store's subscription (zustand 5 compares by identity) until React gives up, and the sheet with it
  const title = useStore((s) => deriveNowPlaying(s.playState, s.nowPlaying).title);
  const subtitle = useStore((s) => deriveNowPlaying(s.playState, s.nowPlaying).subtitle);
  // the volume on its own line (display/control): the bar drawn again at a step, the page not
  const vol = useVolume();
  const [line, say] = useLine();
  const sayPress = useCallback((text: string) => say(text, PASSING_LINE_MS), [say]);
  if (!barShows({ room, on, locked, state: control.state })) return null;
  return (
    <PressSay.Provider value={sayPress}>
      <div
        data-page-sheet-bar
        // on the screen's own wash, as the screen above it is (the art showing through), its rule
        // the line between them
        className="relative grid shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-4 border-t border-edge px-8 py-2.5 select-none"
      >
        {line && (
          <div
            role="status"
            data-page-sheet-bar-hint
            className={cx(
              HINT_PILL,
              "pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2 whitespace-nowrap",
            )}
          >
            {line}
          </div>
        )}
        <div className="min-w-0 truncate text-[14px] text-dim" data-page-sheet-bar-now>
          {title && (
            <>
              <span className="text-ink">{title}</span>
              {subtitle && `${FACT_SEP}${subtitle}`}
            </>
          )}
        </div>
        <div className="flex items-center gap-2">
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
        </div>
        <div className="flex items-center justify-end gap-2" data-page-sheet-bar-volume>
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
    </PressSay.Provider>
  );
}
