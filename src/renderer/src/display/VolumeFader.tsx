import { useRef } from "react";
import { Minus, Plus } from "lucide-react";
import type { DisplayControl } from "@shared/displayControl";
import { volumeRatio } from "@/components/playback/VolumeDial";
import { cx } from "@/lib/format";
import { DialStep } from "./PageVolume";
import { MuteDisc } from "./pagePress";
import { useVolumeAsk } from "./VolumeRing";
import { faderNotches, useFaderRoom } from "./faderNotches";
import { useVolume } from "./control";
import { useUpright } from "./upright";
import type { FaderSide } from "./pageSettings";
import { useVolumeSide } from "./controlSettings";

/**
 * THE VOLUME FADER (0.18.0-rc.5): on a screen tall enough for it (display/faderNotches FADER_ROOM,
 * both iPads either way up), the volume stands at one side of the screen as a tall fader, shown with
 * the playback buttons, in place of the capsule in their row, mute under it (all of the volume in
 * one place). Top to bottom: the level, plus, the fader, minus, then mute apart. A drag along it moves the level with the finger from
 * where it was, never jumping to where the finger lands, the whole length the whole range (nothing
 * to the volume limit); plus and minus are one notch a tap, never repeating, for the fine moves.
 * One ask for all three (display/VolumeRing useVolumeAsk): the level drawn at once, the streamer's
 * report a faint mark until it catches up, and what is owed sent as counted steps at the ring's
 * pace, so main's one command path and its limit apply (decisions/0017, 0018). Which side it stands
 * on is the screen's own setting (display/pageSettings volumeSide), every screen starting on the
 * right. Its lowest button on the play row's line, the fader reaching up toward the corner
 * buttons, its own shape apart from the cover's; the strip of buttons keeps clear of it
 * (PageTransport). Power and the sleep timer stand bottom-right on either side (PowerCorner). It steps aside while the list or the sleep timer's sheet is open; the Sleeve's
 * words step back while the buttons show, so it never meets them.
 */
/** Whether this screen is one the fader can stand on: tall enough (FADER_ROOM), not in a phone's
 *  layouts, with a volume to turn. Its Settings row offers the side, and the list's button stands
 *  in the corner beside Liner Notes whichever side it keeps (useCornerList). */
export function useFaderScreen(remote: boolean): boolean {
  const phone = useUpright();
  const room = useFaderRoom();
  const vol = useVolume();
  return !phone && !remote && room && vol != null;
}

/** Whether this screen draws the volume at the side (the fader and mute there, power and the sleep
 *  timer in the corner, PowerCorner; the row the transport alone): a fader's screen kept to the left or the right, the bottom
 *  keeping them all in the row as before the fader. One rule for the row (PageTransport) and the
 *  fader. */
export function useSideVolume(remote: boolean): boolean {
  const [side] = useVolumeSide();
  return useFaderScreen(remote) && side !== "bottom";
}

export function VolumeFader({
  vol,
  side,
  shown,
  standby,
}: {
  vol: NonNullable<DisplayControl["volume"]>;
  side: FaderSide;
  /** The page's buttons show, and nothing is open over them: the fader takes touches. */
  shown: boolean;
  /** The streamer has a standby: power's slot under mute is kept, power standing there in the
   *  corner on the right (PowerCorner) and the same room left empty on the left, so the two sides
   *  mirror. Without one, mute is the column's foot, on the play row's line. */
  standby: boolean;
}): React.JSX.Element {
  const level = vol.percent ?? null;
  const limit = vol.limit ?? null;
  const muted = vol.muted === true;
  const ask = useVolumeAsk(level, limit, true);
  const ceiling = limit ?? 100;
  const track = useRef<HTMLDivElement | null>(null);
  // ONE FINGER MOVES IT, as one turns the ring: the first down, the rest ignored
  const finger = useRef<number | null>(null);
  const last = useRef<{ y: number; travel: number; length: number } | null>(null);
  const move = (e: React.PointerEvent): void => {
    const was = last.current;
    if (!was || e.pointerId !== finger.current) return;
    // up the screen is up the fader
    const { notches, rest } = faderNotches(was.travel + (was.y - e.clientY), was.length, ceiling);
    last.current = { y: e.clientY, travel: rest, length: was.length };
    // the ask holds it between nothing and the limit, and draws it at once
    if (notches !== 0) ask.bump(notches);
  };
  const letGo = (e: React.PointerEvent): void => {
    if (e.pointerId !== finger.current) return;
    finger.current = null;
    last.current = null;
    ask.lift();
  };
  const asked = ask.asked();
  // what the finger asked for while it asks, else the streamer's report
  const now = asked ?? level;
  const ratio = volumeRatio(now, limit);
  // the streamer's report, faint, while it hasn't caught up with the ask
  const behind =
    asked != null && level != null && level !== asked ? volumeRatio(level, limit) : null;
  // nothing glides under a finger: the fill follows it in the same frame
  const glide = ask.held() ? "" : "transition-[height] duration-200";
  return (
    // the fader with mute under it, one group. OVER THE STRIP: the
    // buttons' strip spans the screen's width along the foot (z-46, PageTransport) and mute reaches
    // down into its band, where a touch met the strip's empty middle, not mute, and put the
    // buttons away; one level up, the group takes its own touches
    <div
      data-page-volume-fader={side}
      className={cx(
        // ITS LOWEST SLOT ON THE PLAY ROW'S LINE: the group stands where the strip of buttons
        // does, on the same lift (higher over a scene, --page-transport-lift), 8 points up, so
        // power's 64-point slot (mute's, with no standby) is centred on the row's 80 (play's 72
        // and its padding); the fader reaches up from there to 48 points under the corner buttons
        "absolute bottom-[calc(env(safe-area-inset-bottom,0px)+var(--page-transport-lift,0.75rem)+8px)] z-[47] flex flex-col items-center gap-3 transition-opacity duration-300 select-none",
        // centred on its line (below), whatever the group's width: mute's tap padding makes it 64
        side === "right" ? "translate-x-1/2" : "-translate-x-1/2",
        // UPRIGHT, THE VOLUME ON ITS OWN, CENTRED (0.18.0-rc.5): the column too short there to
        // reach from the corner button down to power, anchored to the row it stood in the bottom
        // half beside the seek bar and the next track, the top half bare; so the fader and mute,
        // power's slot left out, stand centred between the corner button's foot and power's top
        // (power in its corner on the row's line, PowerCorner). Sideways it fills that span as before
        "portrait:bottom-auto portrait:top-[calc((env(safe-area-inset-top,0px)+1rem+var(--page-corner)+100dvh-env(safe-area-inset-bottom,0px)-var(--page-transport-lift,0.75rem)-72px)/2)] portrait:-translate-y-1/2",
        shown ? "opacity-100" : "pointer-events-none opacity-0",
      )}
      // UNDER THE CORNER BUTTON ON ITS SIDE: centred on the same line as "…" on the right and
      // Liner Notes on the left (16 points in, half a corner button more: ScenePanel, PageLiner),
      // so the three round shapes share one centre. Placed by its edge it sat 4 points off, the
      // group 64 wide for mute's padding against the corner's 56
      style={{ [side]: "calc(1rem + var(--page-corner) / 2)" }}
    >
      <div
        data-page-volume-column
        // what stands under the column, each round button 64 with its 12-point gap: mute, and
        // power's slot (power itself in the corner, PowerCorner)
        style={
          {
            "--fader-below": `${76 * (1 + (standby ? 1 : 0))}px`,
          } as React.CSSProperties
        }
        className={cx(
          "flex w-14 flex-col items-center rounded-full bg-panel/85 pt-2 pb-0.5 shadow-lg ring-1 ring-edge backdrop-blur",
          // sideways the most of the height it can take, from the group's foot on the row's line
          // up to 48 points under the corner buttons, less what stands under the column
          // (--fader-below: the mini's 744 gives the column 452 with mute and power's slot under
          // it);
          // upright about the cover's
          "h-[min(62dvh,calc(100dvh-env(safe-area-inset-top,0px)-1rem-var(--page-corner)-48px-env(safe-area-inset-bottom,0px)-var(--page-transport-lift,0.75rem)-8px-var(--fader-below)),40rem)] portrait:h-[min(40dvh,35rem)]",
        )}
      >
        <div
          data-page-volume-number
          className={cx(
            "py-1.5 font-mono text-[16px] tabular-nums",
            muted ? "text-faint" : "text-ink",
          )}
        >
          {now ?? "–"}
        </div>
        <DialStep up size="bar" onStep={() => ask.bump(1)}>
          <Plus size={18} />
        </DialStep>
        {/* the fader: the whole column's width takes the finger, the narrow bar inside is drawn.
          SLIM (0.18.0-rc.5): the column as wide as mute under it is round, 56 points, plus and
          minus the controls bar's 44 inside it, the level's number 16 to fit the column's round
          top, and the bar 18; at 88 and 32 it read heavy on a large tablet.
          MINUS ON THE COLUMN'S CURVE: the column's foot is a half circle of 28 points, and minus
          sits 6 points in from its sides, so 6 from its foot too (pb-0.5 and the button's p-1),
          its round face drawn on the same centre as the column's */}
        <div
          ref={track}
          data-page-volume-track
          data-asking={asked != null || undefined}
          role="slider"
          aria-label="Volume"
          aria-orientation="vertical"
          aria-valuemin={0}
          aria-valuemax={ceiling}
          aria-valuenow={now ?? undefined}
          tabIndex={0}
          className="relative my-2 grid w-full flex-1 touch-none place-items-center outline-none focus-kbd:ring-2 focus-kbd:ring-gold/60 rounded-2xl"
          onKeyDown={(e) => {
            const up = e.key === "ArrowUp" || e.key === "ArrowRight";
            if (!up && e.key !== "ArrowDown" && e.key !== "ArrowLeft") return;
            e.preventDefault();
            ask.bump(up ? 1 : -1);
          }}
          onPointerDown={(e) => {
            if (finger.current != null) return;
            finger.current = e.pointerId;
            // the fader keeps the finger as it travels off it; a pointer the browser no longer
            // tracks can't be captured, and the drag goes on without
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // moved without the capture
            }
            const length = track.current?.getBoundingClientRect().height ?? 0;
            last.current = { y: e.clientY, travel: 0, length };
            ask.press();
          }}
          onPointerMove={move}
          onPointerUp={letGo}
          onPointerCancel={letGo}
        >
          <div className="relative h-full w-[18px] overflow-hidden rounded-full bg-edge2">
            <div
              data-page-volume-fill
              className={cx("absolute inset-x-0 bottom-0 bg-gold", glide, muted && "opacity-40")}
              style={{ height: `${ratio * 100}%` }}
            />
            {behind != null && (
              <div
                aria-hidden
                className="absolute inset-x-0 h-1 bg-ink/30"
                style={{ bottom: `calc(${behind * 100}% - 2px)` }}
              />
            )}
          </div>
        </div>
        <DialStep up={false} size="bar" onStep={() => ask.bump(-1)}>
          <Minus size={18} />
        </DialStep>
      </div>
      {/* mute under the fader, out of the row: all of the volume in one place. Under it power's
          slot on the play row's line, power itself in the corner (PowerCorner), on the right
          standing there and on the left the room kept empty, so the sides mirror; with no standby
          mute is the foot */}
      <MuteDisc muted={muted} size="side" />
      {standby && <div aria-hidden data-page-power-slot className="h-16 w-16 portrait:hidden" />}
    </div>
  );
}
