import { useEffect, useState } from "react";
import { onTouches } from "./touch";

/** How long a screen open over the page (Liner Notes, the Library, Radio) counts as someone at it
 *  after the last touch. The page rests two minutes after that (display/rest), so one left open
 *  lets a tablet sleep about five minutes after anyone last touched it. */
export const SHEET_IDLE_MS = 3 * 60_000;

/** Says someone is there now and at each touch `listen` hears, and that nobody is once
 *  SHEET_IDLE_MS pass without one; returns what stops it. */
export function whileTouched(
  say: (there: boolean) => void,
  listen: (touched: () => void) => () => void,
): () => void {
  let t: ReturnType<typeof setTimeout> | undefined;
  const touched = (): void => {
    say(true);
    clearTimeout(t);
    t = setTimeout(() => say(false), SHEET_IDLE_MS);
  };
  touched();
  const stop = listen(touched);
  return () => {
    clearTimeout(t);
    stop();
  };
}

/**
 * WHETHER SOMEONE IS AT THE SCREEN OPEN OVER THE PAGE (0.18.0): it counted for as long as it was
 * open, so a tablet left on Liner Notes stayed lit all night after the music stopped, where its
 * Settings say two minutes. It counts from its opening and from each touch, a while each time;
 * resting, it stays open under the dimming, and a touch brings it back where it was.
 */
export function useSheetInUse(open: boolean): boolean {
  const [there, setThere] = useState(false);
  useEffect(() => {
    if (!open) return;
    const stop = whileTouched(setThere, (touched) => {
      const still = onTouches(touched);
      // typing in a screen's find box, with the keyboard over the rest of it
      window.addEventListener("input", touched, true);
      return () => {
        still();
        window.removeEventListener("input", touched, true);
      };
    });
    return () => {
      stop();
      setThere(false);
    };
  }, [open]);
  return there;
}
