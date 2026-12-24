import { Minus, Plus } from "lucide-react";
import type { DisplayControl } from "@shared/displayControl";
import { VolumeArc } from "@/components/playback/VolumeDial";
import { cx } from "@/lib/format";
import { discFace, MuteDisc, useVerbPress } from "./pagePress";
import type { ButtonVerb } from "./control";

/**
 * THE VOLUME ON A SECOND SCREEN (0.18.0): minus, the level and plus in one capsule wherever a
 * second screen shows the volume (beside the transport, in a phone's row under it, along the foot
 * of the screens over the page), mute a round button before it. The level is drawn as the tray
 * panel's arc (VolumeArc), filled to the level and full at the volume limit, the number inside it;
 * beside the transport a tap on it opens the volume ring. One control where three circles stood.
 */

type Volume = NonNullable<DisplayControl["volume"]>;

/** The capsule at a round button's size beside the transport (56px), or the controls bar's (44px:
 *  a phone's row, the foot of the screens over the page, larger there where it has the width, as
 *  its discs are: styles.css --bar-disc). */
type CapsuleSize = "side" | "bar";
const CAPSULE: Record<CapsuleSize, { tall: string; step: string; level: string; icon: number }> = {
  side: { tall: "h-14", step: "h-14 w-14", level: "h-14 w-14", icon: 22 },
  bar: {
    tall: "h-[var(--bar-disc,44px)]",
    step: "h-[var(--bar-disc,44px)] w-[var(--bar-disc,44px)]",
    level: "h-[var(--bar-disc,44px)] w-[var(--bar-level,40px)]",
    icon: 18,
  },
};

/** The arc for a level as a second screen is told it: its percent where the streamer reports one,
 *  its steps (Control Bus) said with the arc left empty. */
function LevelArc({ vol, size }: { vol: Volume; size: CapsuleSize }): React.JSX.Element {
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

/** One of the capsule's steps: a press's verb, one at a time, as a round button's. */
function Step({
  verb,
  label,
  size,
  children,
}: {
  verb: ButtonVerb;
  label: string;
  size: CapsuleSize;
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
      className={cx(
        "grid touch-manipulation place-items-center rounded-full text-ink [-webkit-tap-highlight-color:transparent] transition-transform duration-100 active:scale-90 motion-reduce:transition-none",
        CAPSULE[size].step,
      )}
    >
      {children}
    </button>
  );
}

/** THE VOLUME CAPSULE: minus, the level in its arc and plus, in one pill. The level opens the ring
 *  where there is one to open (`onVolume`), and only says the level where there isn't (the foot of
 *  the screens over the page). */
export function VolumeCapsule({
  vol,
  size,
  open = false,
  onVolume,
}: {
  vol: Volume;
  size: CapsuleSize;
  open?: boolean;
  onVolume?(open: boolean): void;
}): React.JSX.Element {
  const level = vol.percent ?? vol.step ?? null;
  const { tall, level: slot, icon } = CAPSULE[size];
  return (
    <div
      data-page-volume-capsule={size}
      className={cx(
        "flex items-center rounded-full bg-panel/85 shadow-lg ring-1 ring-edge backdrop-blur",
        tall,
      )}
    >
      <Step verb="volumeDown" label="Volume down" size={size}>
        <Minus size={icon} />
      </Step>
      {level != null &&
        (onVolume ? (
          <button
            type="button"
            data-page-volume-level
            aria-label={`Volume ${level}, turn to change`}
            onClick={() => onVolume(!open)}
            className={cx(
              "grid place-items-center [-webkit-tap-highlight-color:transparent] transition-transform duration-100 active:scale-95 motion-reduce:transition-none",
              slot,
            )}
          >
            <LevelArc vol={vol} size={size} />
          </button>
        ) : (
          <span data-page-volume-level className={cx("grid place-items-center", slot)}>
            <LevelArc vol={vol} size={size} />
          </span>
        ))}
      <Step verb="volumeUp" label="Volume up" size={size}>
        <Plus size={icon} />
      </Step>
    </div>
  );
}

/** THE VOLUME BESIDE THE TRANSPORT, on a tablet or a computer: mute, then the capsule at the round
 *  buttons' size. */
export function VolumeRow({
  vol,
  open,
  onVolume,
  className,
}: {
  vol: Volume;
  open: boolean;
  onVolume(open: boolean): void;
  /** Its place in a row that sets one (the bottom row's left column, PageTransport). */
  className?: string;
}): React.JSX.Element {
  return (
    <div data-page-volume className={cx("flex items-center gap-2", className)}>
      <MuteDisc muted={vol.muted === true} size="side" />
      <VolumeCapsule vol={vol} size="side" open={open} onVolume={onVolume} />
    </div>
  );
}

/** One notch up or down on a volume that turns (the phone remote's dial, a tablet's fader): a
 *  side-size round button that bumps the screen's one ask (display/VolumeRing useVolumeAsk), so the
 *  number moves at once and the notch is sent with whatever the finger has asked for. A tap is one
 *  notch, never repeating. */
export function DialStep({
  up,
  onStep,
  children,
  size = "side",
}: {
  up: boolean;
  onStep(): void;
  children: React.ReactNode;
  /** The side buttons' 56 (the phone's dial), or the controls bar's 44 (inside the fader). */
  size?: "side" | "bar";
}): React.JSX.Element {
  return (
    <button
      type="button"
      data-page-dial-step={up ? "up" : "down"}
      aria-label={up ? "Volume up" : "Volume down"}
      onClick={onStep}
      className="group grid touch-manipulation place-items-center p-1 [-webkit-tap-highlight-color:transparent]"
    >
      <span className={discFace(size, false)}>{children}</span>
    </button>
  );
}
