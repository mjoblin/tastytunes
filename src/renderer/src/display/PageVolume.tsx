import { Minus, Plus } from "lucide-react";
import type { DisplayControl } from "@shared/displayControl";
import { VolumeArc } from "@/components/playback/VolumeDial";
import { Disc, MuteDisc, discFace, useVerbPress, type DiscSize } from "./pagePress";
import type { ButtonVerb } from "./control";

/**
 * THE VOLUME ON A SECOND SCREEN (0.18.0): the level drawn as the tray panel's arc (VolumeArc),
 * filled to the level and full at the volume limit, the number inside it, wherever a second
 * screen shows it: among the round buttons, where a tap opens the volume ring, and along the foot
 * of the screens over the page. On a phone held upright, minus, the level and plus share one
 * capsule, so the row under the transport reads as one control rather than three more circles.
 */

type Volume = NonNullable<DisplayControl["volume"]>;

/** The arc for a level as a second screen is told it: its percent where the streamer reports one,
 *  its steps (Control Bus) said with the arc left empty. */
function LevelArc({ vol, size }: { vol: Volume; size: "side" | "bar" }): React.JSX.Element {
  return (
    <VolumeArc
      size={size}
      level={vol.percent ?? null}
      readout={vol.step ?? null}
      limit={vol.limit}
      muted={vol.muted === true}
      enabled
    />
  );
}

/** The level among the round buttons, in a button's face: a tap opens the ring, to turn as the
 *  streamer's knob turns. */
export function LevelButton({
  vol,
  size,
  open,
  onVolume,
}: {
  vol: Volume;
  size: DiscSize;
  open: boolean;
  onVolume(open: boolean): void;
}): React.JSX.Element {
  const level = vol.percent ?? vol.step ?? null;
  return (
    <button
      type="button"
      data-page-volume-level
      aria-label={`Volume ${level ?? ""}, turn to change`}
      onClick={() => onVolume(!open)}
      className="group grid touch-manipulation place-items-center p-1 [-webkit-tap-highlight-color:transparent]"
    >
      <span className={discFace(size, false)}>
        <LevelArc vol={vol} size={size === "side" || size === "main" ? "side" : "bar"} />
      </span>
    </button>
  );
}

/** THE VOLUME AMONG THE ROUND BUTTONS, on a tablet or a computer: mute, minus, the level in its arc
 *  (a tap opens the ring) and plus, at the buttons' size beside the transport. */
export function VolumeDiscs({
  vol,
  open,
  onVolume,
}: {
  vol: Volume;
  open: boolean;
  onVolume(open: boolean): void;
}): React.JSX.Element {
  const level = vol.percent ?? vol.step ?? null;
  return (
    <div data-page-volume className="flex items-center gap-1">
      <MuteDisc muted={vol.muted === true} size="side" />
      <Disc verb="volumeDown" label="Volume down" size="side">
        <Minus size={22} />
      </Disc>
      {level != null && <LevelButton vol={vol} size="side" open={open} onVolume={onVolume} />}
      <Disc verb="volumeUp" label="Volume up" size="side">
        <Plus size={22} />
      </Disc>
    </div>
  );
}

/** The level along the foot of the screens over the page, where it says and opens nothing. */
export function LevelFace({ vol }: { vol: Volume }): React.JSX.Element {
  return (
    <span data-page-volume-level className="grid place-items-center p-1">
      <span className={discFace("bar", false)}>
        <LevelArc vol={vol} size="bar" />
      </span>
    </span>
  );
}

/** One of the capsule's steps: a press's verb, one at a time, as a round button's. */
function Step({
  verb,
  label,
  children,
}: {
  verb: ButtonVerb;
  label: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const { press, busy } = useVerbPress();
  return (
    <button
      type="button"
      data-page-verb={verb}
      aria-label={label}
      aria-busy={busy || undefined}
      onClick={() => press(verb)}
      className="grid h-11 w-11 touch-manipulation place-items-center rounded-full text-ink [-webkit-tap-highlight-color:transparent] transition-transform duration-100 active:scale-90 motion-reduce:transition-none"
    >
      {children}
    </button>
  );
}

/** A PHONE'S VOLUME CAPSULE: minus, the level in its arc (a tap opens the ring) and plus, in one
 *  pill at the controls bar's height, beside the mute, sleep timer and power buttons. */
export function VolumeCapsule({
  vol,
  open,
  onVolume,
}: {
  vol: Volume;
  open: boolean;
  onVolume(open: boolean): void;
}): React.JSX.Element {
  const level = vol.percent ?? vol.step ?? null;
  return (
    <div
      data-page-volume-capsule
      className="flex h-11 items-center rounded-full bg-panel/85 shadow-lg ring-1 ring-edge backdrop-blur"
    >
      <Step verb="volumeDown" label="Volume down">
        <Minus size={18} />
      </Step>
      {level != null && (
        <button
          type="button"
          data-page-volume-level
          aria-label={`Volume ${level}, turn to change`}
          onClick={() => onVolume(!open)}
          className="grid h-11 w-10 place-items-center [-webkit-tap-highlight-color:transparent] transition-transform duration-100 active:scale-95 motion-reduce:transition-none"
        >
          <LevelArc vol={vol} size="bar" />
        </button>
      )}
      <Step verb="volumeUp" label="Volume up">
        <Plus size={18} />
      </Step>
    </div>
  );
}
