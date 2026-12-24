import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import type { DisplayControlAnswer } from "@shared/displayControl";
import { cx } from "@/lib/format";
import { pressWord, pressed, steer, wasDone, type ButtonVerb } from "./control";

/**
 * THE PAGE'S ROUND BUTTONS AND WHAT A PRESS SAYS (0.18.0, display/PageTransport's seams): a disc
 * and its face, the hold after a press the app did, the one hook that asks a press's verb (once
 * more after busy) and says what wasn't done, and the line above the buttons that says it. The
 * strip's buttons, the power disc and the list's rows alike.
 */

/** A disc's button: its touch target a little larger than the disc. */
const DISC_BUTTON =
  "group grid touch-manipulation place-items-center p-1 [-webkit-tap-highlight-color:transparent]";
/** The power disc's button: a disc's, but a finger on it is never the browser's to pan with, so one
 *  that drifts during the hold doesn't end it (touch-none in place of touch-manipulation). */
export const HOLD_BUTTON =
  "group grid touch-none place-items-center p-1 [-webkit-tap-highlight-color:transparent]";

/** A disc's size: 72px in the centre and 56px beside it on the display; 52px and 44px along the
 *  foot of the screens over it (display/sheetBar), a finger's still, and a step larger where that
 *  bar has the width (styles.css --bar-disc; a phone's rows never set it). */
export type DiscSize = "main" | "side" | "barMain" | "bar";
const DISC_SIZE: Record<DiscSize, string> = {
  main: "h-[72px] w-[72px]",
  side: "h-14 w-14",
  barMain: "h-[var(--bar-main,52px)] w-[var(--bar-main,52px)]",
  bar: "h-[var(--bar-disc,44px)] w-[var(--bar-disc,44px)]",
};

/** A disc's face, lit while what it opens is open. */
/** The page's passing line (what a press on power is doing, a choice the app didn't do): a small
 *  pill, one look wherever it is said (over the buttons, beside power at the side). */
export const HINT_PILL =
  "rounded-full bg-panel/75 px-3 py-0.5 text-[13px] text-dim ring-1 ring-edge backdrop-blur";

/** A corner button (Liner Notes, the Library, Radio, full screen, the panel's "…"): round, at the
 *  size the page sets (styles.css --page-corner: 44 points, the transport's 56 on a large screen),
 *  its sign at --page-corner-icon whatever size it was drawn at. */
export const CORNER_ROUND =
  "grid h-[var(--page-corner)] w-[var(--page-corner)] place-items-center rounded-full bg-panel/85 ring-1 ring-edge backdrop-blur motion-safe:active:scale-90 [&_svg]:size-[var(--page-corner-icon)]";

export const discFace = (size: DiscSize, lit: boolean, off = false): string =>
  cx(
    "relative grid place-items-center rounded-full shadow-lg ring-1 backdrop-blur transition-transform duration-100 group-active:scale-90 motion-reduce:transition-none",
    lit ? "bg-accentdim text-accent ring-accent/50" : "bg-panel/85 text-ink ring-edge",
    DISC_SIZE[size],
    // a disc that can't act now keeps its place, dimmed, so the others never move round it
    off && "opacity-40 group-active:scale-100",
  );

/** Where a disc's press says what came of it: the line above the buttons (PageTransport's). */
export const PressSay = createContext<((text: string) => void) | null>(null);

/** A PRESS'S ASK AND ITS WORD (0.18.0): asked once more after a busy answer (control's pressed),
 *  and what wasn't done said on the line above the buttons (pressWord). The round buttons and the
 *  list's rows alike: a row's tap refused twice for busy was lost without a word. */
export function useSaidPress(): (
  send: () => Promise<DisplayControlAnswer | null>,
) => Promise<DisplayControlAnswer | null> {
  const say = useContext(PressSay);
  return useCallback(
    (send) =>
      pressed(send).then((answer) => {
        const word = pressWord(answer);
        if (word) say?.(word);
        return answer;
      }),
    [say],
  );
}

/** How long a button holds after the app did what it asked, its next tap taken as nothing: a
 *  double tap on Pause sent two toggles (the music paused and played again), and each tap on Wake
 *  while the streamer woke sent power on again (Wake holds until the screen wakes, or this long). */
const PRESS_HOLD_MS: Partial<Record<ButtonVerb, number>> = {
  toggle: 600,
  play: 600,
  pause: 600,
  stop: 600,
  resume: 2_000,
  wake: 15_000,
};

/** One of the page's round buttons. A press shows at once (decisions/0007); the verb goes on
 *  release, ONE AT A TIME (0.18.0): a press waits for the app's answer (and PRESS_HOLD_MS after
 *  one that did it) before the button takes another; a busy answer is asked once more, then said,
 *  as is no answer at all (control's pressed and pressWord). */
export function Disc({
  verb,
  onPress,
  active = false,
  lit = active,
  attrs,
  buttonRef,
  label,
  size,
  disabled = false,
  children,
}: {
  /** What it asks of the app; or `onPress`, for a button that acts on the page (the queue). */
  verb?: ButtonVerb;
  onPress?(): void;
  /** What it opens is open (the list's button, the moon's). */
  active?: boolean;
  /** Drawn lit: while open, and for the moon while the timer is armed too. */
  lit?: boolean;
  attrs?: Record<string, string>;
  buttonRef?: React.Ref<HTMLButtonElement>;
  label: string;
  size: DiscSize;
  /** It can't act now (the source offers no previous track, say): drawn dimmed in its place. */
  disabled?: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  const { press, busy } = useVerbPress();
  return (
    <button
      type="button"
      ref={buttonRef}
      {...attrs}
      data-page-verb={verb}
      aria-label={label}
      aria-pressed={onPress ? active : undefined}
      aria-busy={busy || undefined}
      disabled={disabled}
      onClick={() => (onPress ? onPress() : verb && press(verb))}
      className={DISC_BUTTON}
    >
      <span className={discFace(size, lit, disabled)}>{children}</span>
    </button>
  );
}

/** A BUTTON'S PRESS, ONE AT A TIME (Disc's, and the steps in a phone's volume capsule,
 *  display/PageVolume): the verb asked on release, the button taking no other until the app
 *  answers (and PRESS_HOLD_MS after one it did). */
export function useVerbPress(): { press(v: ButtonVerb): void; busy: boolean } {
  const sayPress = useSaidPress();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  const press = (v: ButtonVerb): void => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    const since = Date.now();
    void sayPress(() => steer(v)).then((answer) => {
      const hold = wasDone(answer) ? (PRESS_HOLD_MS[v] ?? 0) : 0;
      setTimeout(
        () => {
          pending.current = false;
          if (mounted.current) setBusy(false);
        },
        Math.max(0, hold - (Date.now() - since)),
      );
    });
  };
  return { press, busy };
}

/** How long a passing line above the buttons stays: the hint after a short press, a standby or a
 *  sleep timer choice the app didn't do (the sheet's own, display/sleepTimer sleepRefused). */
export const PASSING_LINE_MS = 2_000;

/** Says `text` in the line above the buttons, for `ms` or until the next word (null: nothing). */
export type Say = (text: string | null, ms?: number) => void;

/** The line above the buttons: one thing at a time, a word replacing the one before and its time. */
export function useLine(): [string | null, Say] {
  const [line, setLine] = useState<string | null>(null);
  const goes = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = useCallback<Say>((text, ms) => {
    if (goes.current) clearTimeout(goes.current);
    goes.current = null;
    setLine(text);
    if (text != null && ms != null) goes.current = setTimeout(() => setLine(null), ms);
  }, []);
  useEffect(
    () => () => {
      if (goes.current) clearTimeout(goes.current);
    },
    [],
  );
  return [line, say];
}

/** MUTE (0.18.0): the speaker before the minus, lit while muted (the level dims beside it), as the
 *  window's playback bar has it; it sends mute or unmute for what it shows, never a toggle. */
export function MuteDisc({ muted, size }: { muted: boolean; size: DiscSize }): React.JSX.Element {
  return (
    <Disc
      verb={muted ? "unmute" : "mute"}
      label={muted ? "Unmute" : "Mute"}
      size={size}
      lit={muted}
      attrs={{ "data-page-mute": muted ? "on" : "off" }}
    >
      {muted ? <VolumeX size={22} /> : <Volume2 size={22} />}
    </Disc>
  );
}
