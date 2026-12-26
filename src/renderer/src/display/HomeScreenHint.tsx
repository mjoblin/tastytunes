import { useState } from "react";
import { X } from "lucide-react";
import { cx } from "@/lib/format";
import { canJoinHomeScreen } from "./homeScreen";
import { hideHomeScreenHint, homeScreenHintHidden } from "./pageSettings";

/**
 * A SECOND SCREEN CAN OPEN LIKE AN APP, said on the iPad or iPhone itself (0.19.0): the one place
 * its owner is sure to look, since the way is in the browser and the page's Settings nobody opens.
 * It comes and goes with the page's buttons, so the picture stays clean, until its × puts it away
 * on this screen for good; opened from the Home Screen, the page never says it. Between the corner
 * buttons where there is room for both (nearly every iPad), which keeps it off the cover, and under
 * them on a narrower screen; on a phone that covers the cover's top, so there it stands at the
 * bottom edge while no playback buttons do. In the phone remote every part of the page is a button
 * and they never go, so there it stands among them, under the tiles, until its × (over them it lay
 * behind the tiles, unread, 0.20.0); a phone too short for it and the volume's dial both keeps the
 * dial.
 */
export function HomeScreenHint({
  shown,
  place,
}: {
  shown: boolean;
  /** By the corner buttons; at a phone's bottom edge; or in the phone remote's column. */
  place: "corners" | "low" | "column";
}): React.JSX.Element | null {
  const [offered, setOffered] = useState(() => canJoinHomeScreen() && !homeScreenHintHidden());
  if (!offered) return null;
  return (
    <div
      data-page-home-hint
      className={cx(
        "z-40 flex items-center gap-1 rounded-2xl bg-panel/90 py-1 pl-4 pr-1 text-[14px] leading-snug text-dim ring-1 ring-edge backdrop-blur",
        place === "column"
          ? "mb-3 w-full max-w-[32rem] [@media(max-height:599px)]:hidden"
          : "absolute left-1/2 top-[calc(env(safe-area-inset-top,0px)+1.5rem+var(--page-corner))] min-[780px]:top-[calc(env(safe-area-inset-top,0px)+1rem)] w-max max-w-[min(27rem,calc(100%_-_2rem))] -translate-x-1/2 transition-opacity duration-300",
        place === "low" &&
          "max-[500px]:top-auto max-[500px]:bottom-[calc(env(safe-area-inset-bottom,0px)+1rem)]",
        shown ? "opacity-100" : "pointer-events-none opacity-0",
      )}
    >
      <p className="min-w-0 flex-1 py-1.5">
        For a full-screen app with no browser bars, add this page to the Home Screen from the
        browser&apos;s Share menu.
      </p>
      <button
        type="button"
        aria-label="Hide this hint"
        tabIndex={shown ? undefined : -1}
        onClick={() => {
          hideHomeScreenHint();
          setOffered(false);
        }}
        className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-faint transition-colors hover:text-ink motion-safe:active:scale-90"
      >
        <X size={16} />
      </button>
    </div>
  );
}
