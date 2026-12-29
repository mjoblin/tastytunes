import { type RefObject, useEffect, useRef, useState } from "react";
import { shownBefore } from "@/lib/artKeep";
import { onDisplayPage } from "@/lib/onDisplayPage";
import { askForTurn, type Turn } from "@/lib/pageLine";

/**
 * A SECOND SCREEN'S PICTURE, ASKED FOR IN ITS TURN (0.20.0, lib/pageLine): one the app may have to fetch
 * from the internet first (/api/picture) has no address until its turn comes, and gives its place up as
 * it lands, fails or leaves the screen, its request let go with it. One shown before is in the
 * browser's hands and waits for nothing; neither does anything in the window, whose pictures share no
 * line with its buttons.
 */
export function usePictureTurn(
  url: string | null,
  /** Whether it is near enough to the screen to ask for. */
  wanted: boolean,
  img: RefObject<HTMLImageElement | null>,
): { mine: boolean; done: () => void } {
  const lined =
    url != null && onDisplayPage() && url.startsWith("/api/picture?") && !shownBefore(url);
  const [came, setCame] = useState<string | null>(null);
  const turn = useRef<Turn | null>(null);
  useEffect(() => {
    if (!lined || !wanted) return;
    const el = img.current;
    const mine = askForTurn(
      "picture",
      () => setCame(url),
      () => {
        const box = el?.getBoundingClientRect();
        return (
          !!box && box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth
        );
      },
    );
    turn.current = mine;
    return () => {
      mine.done();
      setCame(null);
      if (el && !el.complete && el.getAttribute("src") === url) el.removeAttribute("src");
    };
  }, [lined, wanted, url, img]);
  return { mine: !lined || came === url, done: () => turn.current?.done() };
}
