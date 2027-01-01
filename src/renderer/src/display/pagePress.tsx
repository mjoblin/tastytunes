import { useCallback, useEffect, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import type { DisplayControlAnswer } from "@shared/displayControl";
import { cx } from "@/lib/format";
import { pressWord, pressed, steer, wasDone, type ButtonVerb } from "./control";

/**
 * THE PAGE'S ROUND BUTTONS AND WHAT A PRESS SAYS (0.18.0, display/PageTransport's seams): a disc
 * and its face, the hold after a press the app did, the one way a press's verb is asked (once more
 * after busy) and what wasn't done is said, and the line above the buttons that says it. The strip's
 * buttons, the power disc, the list's rows, Search's, the keys and the sleeping screen alike.
 */

/** A disc's button: its touch target a little larger than the disc. */
const DISC_BUTTON = "group grid place-items-center p-1 [-webkit-tap-highlight-color:transparent]";
/** The power disc's button: a disc's, but a finger on it is never the browser's to pan with, so one
 *  that drifts during the hold doesn't end it. */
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

/** The page's passing line (what a press on power is doing, a choice the app didn't do): a small
 *  pill, one look wherever it is said (over the buttons, beside power at the side). */
export const HINT_PILL =
  "rounded-2xl bg-panel/75 px-3 py-0.5 text-[13px] text-dim ring-1 ring-edge backdrop-blur";

/** That line drawn, while there is one to say. */
export function HoldHint({
  text,
  className,
}: {
  text: string | null;
  className?: string;
}): React.JSX.Element | null {
  if (!text) return null;
  return (
    // one line, but for a sentence longer than the screen
    <div
      data-page-hold-hint
      className={cx(HINT_PILL, "w-max max-w-[calc(100vw-2rem)] text-center", className)}
    >
      {text}
    </div>
  );
}

/** A corner button (Liner Notes, the Library, Radio, full screen, the panel's "…"): round, at the
 *  size the page sets (styles.css --page-corner: 44 points, the transport's 56 on a large screen),
 *  its sign at --page-corner-icon whatever size it was drawn at. */
export const CORNER_ROUND =
  "grid h-[var(--page-corner)] w-[var(--page-corner)] place-items-center rounded-full bg-panel/85 ring-1 ring-edge backdrop-blur motion-safe:active:scale-90 [&_svg]:size-[var(--page-corner-icon)]";

/** What a small button beside the transport is drawn on, where it is a bare sign and never a disc
 *  (the heart, shuffle and repeat): the picture, dimmed while the buttons show (black in either theme, so
 *  the sign is white in both), or a panel, in its ink. */
export type BareOn = "picture" | "panel";

/** A bare sign's shadow over the picture. */
const ON_PICTURE = "drop-shadow-[0_1px_3px_rgb(0_0_0/0.55)]";

/** A disc's face, lit while what it opens is open or what it does is on. The accent's tint lies on the
 *  ground every disc has: alone, a lit disc on the light theme was all but gone over the cover's wash.
 *  A BARE one (0.20.0) has no disc, lit or not: a lit one among them outweighed previous and next. Its
 *  sign says it, in gold (styles.css .music-gold), the heart filled and shuffle and repeat with a dot;
 *  and a `quiet` one, off, stands back from the three it is beside, as in the window's bar. */
export const discFace = (
  size: DiscSize,
  lit: boolean,
  off = false,
  bare?: BareOn,
  quiet = false,
): string => {
  const ground = !bare;
  return cx(
    "relative grid place-items-center rounded-full ring-1 transition-transform duration-100 group-active:scale-90 motion-reduce:transition-none",
    ground ? "bg-panel/85 shadow-lg backdrop-blur" : "ring-transparent",
    lit
      ? cx(
          "text-accent",
          ground &&
            "bg-[linear-gradient(var(--color-accentdim),var(--color-accentdim))] ring-accent/50",
          !ground && bare === "picture" && ON_PICTURE,
        )
      : bare === "picture"
        ? cx(quiet ? "text-white/70" : "text-white", ON_PICTURE)
        : cx(quiet ? "text-dim" : "text-ink", ground && "ring-edge"),
    DISC_SIZE[size],
    // a disc that can't act now keeps its place, dimmed, so the others never move round it
    off && "opacity-40 group-active:scale-100",
  );
};

/** The lines a press's word can be said on, the one in front last: the display's own, and over it a
 *  screen's (Liner Notes, the Library, Radio, Search) while one is open; the sleeping screen's. */
const lines: Array<(text: string) => void> = [];

/** A line comes to the front; the returned function takes it away. */
export function lineInFront(say: (text: string) => void): () => void {
  lines.push(say);
  return () => {
    const at = lines.lastIndexOf(say);
    if (at >= 0) lines.splice(at, 1);
  };
}

/** What a press that wasn't done says (pressWord), on the line in front as its answer comes. */
export function sayPress(answer: DisplayControlAnswer | null): void {
  const word = pressWord(answer);
  if (word) sayLine(word);
}

/** A word said on the line in front. */
export const sayLine = (word: string): void => lines.at(-1)?.(word);

/** A PRESS'S ASK AND ITS WORD (0.18.0): asked once more after a busy answer (control's pressed),
 *  and what wasn't done said on the line above the buttons. EVERY PRESS THIS WAY, WHEREVER IT IS
 *  MADE (0.20.0): the word goes to the line in front, so a row, a key or a line of lyrics needs no
 *  line of its own around it, and one made where there was none (Search, the sleeping screen) was
 *  lost without a word. */
export const saidPress = (
  send: () => Promise<DisplayControlAnswer | null>,
): Promise<DisplayControlAnswer | null> =>
  pressed(send).then((answer) => {
    sayPress(answer);
    return answer;
  });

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
  active,
  lit = active ?? false,
  attrs,
  buttonRef,
  label,
  size,
  bare,
  quiet,
  disabled = false,
  children,
}: {
  /** What it asks of the app; or `onPress`, for a button that acts on the page (the queue). */
  verb?: ButtonVerb;
  onPress?(): void;
  /** What it opens is open (the list's button, the moon's), or what it turns on is on (shuffle's). */
  active?: boolean;
  /** Drawn lit: while open, and for the moon while the timer is armed too. */
  lit?: boolean;
  attrs?: Record<string, string>;
  buttonRef?: React.Ref<HTMLButtonElement>;
  label: string;
  size: DiscSize;
  /** A bare sign with no disc under it, and what it stands on (discFace). */
  bare?: BareOn;
  /** A bare sign that stands back while it is off (shuffle, repeat). */
  quiet?: boolean;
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
      aria-pressed={onPress ? (active ?? false) : active}
      aria-busy={busy || undefined}
      disabled={disabled}
      onClick={() => (onPress ? onPress() : verb && press(verb))}
      className={DISC_BUTTON}
    >
      <span className={discFace(size, lit, disabled, bare, quiet)}>{children}</span>
    </button>
  );
}

/** A BUTTON'S PRESS, ONE AT A TIME (Disc's, and the steps in a phone's volume capsule,
 *  display/PageVolume): the verb asked on release, the button taking no other until the app
 *  answers (and PRESS_HOLD_MS after one it did). */
export function useVerbPress(): { press(v: ButtonVerb): void; busy: boolean } {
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
    void saidPress(() => steer(v)).then((answer) => {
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
/** And one that takes longer to read: a sentence, or a name in one. */
const READING_LINE_MS = 4_000;
const LONG_LINE = 30;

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

/** The same, a press's word said on it while it is the line in front (lineInFront). */
export function usePressLine(): [string | null, Say] {
  const [line, say] = useLine();
  useEffect(
    () =>
      lineInFront((text) => say(text, text.length > LONG_LINE ? READING_LINE_MS : PASSING_LINE_MS)),
    [say],
  );
  return [line, say];
}

/** MUTE (0.18.0): the speaker before the minus, lit while muted (the level dims beside it), as the
 *  window's playback bar has it; it sends mute or unmute for what it shows, never a toggle. */
export function MuteDisc({ muted, size }: { muted: boolean; size: DiscSize }): React.JSX.Element {
  const sign = size === "bar" ? 18 : 22;
  return (
    <Disc
      verb={muted ? "unmute" : "mute"}
      label={muted ? "Unmute" : "Mute"}
      size={size}
      lit={muted}
      attrs={{ "data-page-mute": muted ? "on" : "off" }}
    >
      {muted ? <VolumeX size={sign} /> : <Volume2 size={sign} />}
    </Disc>
  );
}
