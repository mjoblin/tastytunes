import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { DisplayControlAnswer, DisplaySleep } from "@shared/displayControl";
import { cx } from "@/lib/format";
import { PANEL_FLOATING } from "@/lib/pageSheet";
import { CloseButton } from "@/components/controls/CloseButton";
import { appNow, sleepIn, steer } from "./control";
import {
  badgeChangesIn,
  sheetPlace,
  sleepBadge,
  sleepChoices,
  sleepCountdown,
  sleepRefused,
  sleepThen,
  sheetOverSide,
} from "./sleepTimer";

/**
 * THE SLEEP TIMER ON A PAGE (0.18.0, display/PageTransport's seams): the minutes on the moon, the
 * sheet above it with its choices and its countdown, and the sheet's place over the moon
 * (display/sleepTimer the rules).
 */

/** The minutes left on the moon, over its top edge, changing once a minute (keyed by when the
 *  timer runs out, so a timer armed again starts from now). Counted by the app's clock, as the
 *  timer runs (display/control appNow). */
export function SleepBadge({ firesAt }: { firesAt: number | null }): React.JSX.Element {
  const [now, setNow] = useState(() => appNow());
  useEffect(() => {
    if (firesAt == null) return;
    const t = setTimeout(() => setNow(appNow()), badgeChangesIn(firesAt, now));
    return () => clearTimeout(t);
  }, [firesAt, now]);
  return (
    <span
      data-page-sleep-badge
      className="pointer-events-none absolute -top-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-panel px-1.5 py-[3px] font-mono text-[11px] font-semibold leading-none tabular-nums text-accent ring-1 ring-accent/50"
    >
      {sleepBadge(firesAt, now)}
    </span>
  );
}

/** The time left, by the second while the sheet shows it (keyed as the badge is, and counted by
 *  the app's clock as it is). */
function SleepCountdown({ firesAt }: { firesAt: number | null }): React.JSX.Element {
  const [now, setNow] = useState(() => appNow());
  useEffect(() => {
    if (firesAt == null) return;
    const t = setInterval(() => setNow(appNow()), 1000);
    return () => clearInterval(t);
  }, [firesAt]);
  return (
    <div
      data-page-sleep-countdown
      className="mt-1.5 font-mono text-[30px] leading-none font-semibold tabular-nums text-accent"
    >
      {sleepCountdown(firesAt, now)}
    </div>
  );
}

/** The sheet's place, over the moon and inside the screen (display/sleepTimer sheetPlace):
 *  measured as it opens and again when the screen changes size. */
export function useSheetPlace(
  anchor: React.RefObject<HTMLButtonElement | null>,
  box: React.RefObject<HTMLDivElement | null>,
  on: boolean,
): { left: number; width: number } | null {
  const [at, setAt] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    if (!on) return;
    const place = (): void => {
      const a = anchor.current?.getBoundingClientRect();
      const b = box.current?.getBoundingClientRect();
      if (a && b) setAt(sheetPlace(a.left + a.width / 2 - b.left, b.width));
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchor, box, on]);
  return at;
}

/** The sheet's place over the moon where it stands beside power at a side (display/VolumeFader;
 *  sleepTimer sheetOverSide), measured as the sheet opens and on a resize. */
export function useSheetOverSide(
  anchor: React.RefObject<HTMLButtonElement | null>,
  on: boolean,
  side: "left" | "right",
): { left: number; width: number } | null {
  const [at, setAt] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    if (!on) return;
    const place = (): void => {
      const a = anchor.current?.getBoundingClientRect();
      if (a) setAt(sheetOverSide(a, window.innerWidth, side));
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchor, on, side]);
  return at;
}

/** A choice on the sheet: large enough for a finger across a room. */
const SHEET_CHIP =
  "h-12 rounded-xl bg-veil text-[15px] text-ink ring-1 ring-edge motion-safe:transition-transform motion-safe:active:scale-95 [-webkit-tap-highlight-color:transparent]";

/**
 * THE SLEEP TIMER'S SHEET: above the moon, the list panel's surface. Not armed, the window's
 * lengths and End of track (where the window offers it); armed, the time left and Cancel the
 * timer. Either way, what the app will do then, by its own setting. A tap on a choice sends it
 * and closes the sheet, and a choice the app didn't do (End of track no longer offered, the rate
 * cap) is said in the line above the buttons; a touch outside closes it.
 */
export function SleepSheet({
  sleep,
  bottom,
  at,
  open,
  faded,
  onClose,
  onChosen,
  onRefused,
}: {
  sleep: DisplaySleep;
  /** The top of the buttons: the sheet keeps above them. */
  bottom: string;
  /** Its place across the screen, once measured. */
  at: { left: number; width: number } | null;
  open: boolean;
  faded: string;
  /** Closed without a choice. */
  onClose(): void;
  /** A choice made: closed too, its moon left in sight. */
  onChosen(): void;
  /** A choice the app didn't do, in words. */
  onRefused(text: string): void;
}): React.JSX.Element {
  // A FACE THAT CHANGES UNDER A FINGER TAKES NO TAP FOR A MOMENT: the timer running out turns
  // Cancel into the lengths, and a tap aimed at Cancel armed a new one (and a timer armed from
  // another screen turns a length into Cancel)
  const armed = sleep.armed != null;
  const [settling, setSettling] = useState(false);
  const wasArmed = useRef(armed);
  useEffect(() => {
    if (wasArmed.current === armed) return;
    wasArmed.current = armed;
    setSettling(true);
    const t = setTimeout(() => setSettling(false), SLEEP_FACE_SETTLE_MS);
    return () => clearTimeout(t);
  }, [armed]);
  const choose = (
    verb: "sleep" | "sleepCancel",
    send: () => Promise<DisplayControlAnswer | null>,
  ): void => {
    if (settling) return;
    void send().then((answer) => {
      const refused = sleepRefused(verb, answer);
      if (refused) onRefused(refused);
    });
    onChosen();
  };
  return (
    <>
      {open && <div className="absolute inset-0 z-[45]" onClick={onClose} />}
      <div
        data-page-sleep-sheet={open || undefined}
        data-page-sleep-armed={sleep.armed ? "" : undefined}
        className={cx("absolute z-50 overflow-y-auto p-4 select-none", PANEL_FLOATING, faded)}
        style={{
          bottom,
          // within a phone on its side, whose top it had run past
          maxHeight: `calc(100dvh - ${bottom} - env(safe-area-inset-top, 0px) - 12px)`,
          left: at?.left ?? 16,
          width: at?.width ?? "min(340px, calc(100% - 32px))",
        }}
      >
        <div className="-mr-2 -mt-2 flex items-center justify-between gap-2">
          <div className="text-[15px] font-medium text-ink">Sleep timer</div>
          <CloseButton label="Close the sleep timer" onClick={onClose} />
        </div>
        {sleep.armed ? (
          <>
            <SleepCountdown key={String(sleep.armed.firesAt)} firesAt={sleep.armed.firesAt} />
            <p className="mt-2 text-[13px] text-dim">{sleepThen(sleep.action)}</p>
            <button
              type="button"
              data-page-sleep-cancel
              onClick={() => choose("sleepCancel", () => steer("sleepCancel"))}
              className={cx(SHEET_CHIP, "mt-3 w-full text-alert")}
            >
              Cancel the timer
            </button>
          </>
        ) : (
          <>
            <p className="mt-0.5 text-[13px] text-dim">{sleepThen(sleep.action)}</p>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {sleepChoices(sleep).map((c) => (
                <button
                  key={c.minutes}
                  type="button"
                  data-page-sleep-choice={c.minutes}
                  onClick={() => choose("sleep", () => sleepIn(c.minutes))}
                  className={cx(SHEET_CHIP, c.minutes === "track" && "col-span-3")}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </>
  );
}

/** How long the sleep sheet's new face takes no tap (SleepSheet). */
const SLEEP_FACE_SETTLE_MS = 800;
