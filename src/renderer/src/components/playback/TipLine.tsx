import { useEffect, useState } from "react";
import { Lightbulb } from "lucide-react";
import { useStore } from "@/store";
import { TipText } from "@/components/chrome/TipText";
import { TIP_ROTATION, tipAt } from "@/lib/tips";

/** How long the idle face must stay before its line counts as shown: a flicker of Nothing playing
 *  between tracks moves nothing on. */
export const TIP_SHOWING_MS = 2_000;

/**
 * THE TIP LINE (0.17.0): one line at the foot of Now Playing while nothing is playing, a step
 * quieter than the screen's own words so it reads as a footnote rather than another instruction:
 * a lightbulb, "Tip", the line, and "All tips" as a small button to the Tips window.
 *
 * One line per showing, in turn. The line is chosen when the face shows and never changes while
 * it is in view; once it has stayed TIP_SHOWING_MS the next showing's place is saved
 * (settings.tipNext, so a regular doesn't meet the first line at every launch), written once.
 * Only Now Playing's Nothing playing face draws it: never a second screen's page, full-screen
 * display mode, the mini player or the menu bar panel.
 */
export function TipLine(): React.JSX.Element {
  const saveSettings = useStore((s) => s.saveSettings);
  const setTipsOpen = useStore((s) => s.setTipsOpen);
  const [at] = useState(() => tipAt(useStore.getState().settings.tipNext));
  useEffect(() => {
    const t = setTimeout(
      () => void saveSettings({ tipNext: (at + 1) % TIP_ROTATION.length }),
      TIP_SHOWING_MS,
    );
    return () => clearTimeout(t);
  }, [at, saveSettings]);
  const tip = TIP_ROTATION[at];
  return (
    <p
      data-tip-line={tip.id}
      className="max-w-xl text-center text-[12.5px] leading-relaxed text-faint text-balance"
    >
      <Lightbulb size={13} className="mr-1.5 inline-block -mt-0.5 align-middle" aria-hidden />
      <span className="mr-2 font-mono text-[10.5px] uppercase tracking-[0.14em]">Tip</span>
      <TipText tip={tip} />
      <button
        type="button"
        data-tip-all
        onClick={() => setTipsOpen(true)}
        className="ml-2.5 inline-flex h-[22px] items-center rounded-full bg-panel/70 px-2.5 align-[1px] text-[11.5px] text-dim ring-1 ring-edge2 hover:bg-raised hover:text-ink"
      >
        All tips
      </button>
    </p>
  );
}
