import { useRef } from "react";
import { BookOpen, BookText } from "lucide-react";
import { CloseButton } from "@/components/controls/CloseButton";
import type { ReleaseScan } from "@shared/model";
import { useStore } from "@/store";
import { cx, deriveNowPlaying } from "@/lib/format";
import { AmbientArt } from "@/components/media/AmbientArt";
import { useWashArt } from "@/hooks/useWashArt";
import { LinerNotesScreen } from "@/screens/LinerNotesScreen";
import { screenIcon } from "@/lib/screens";
import { PageLibrary } from "./PageLibrary";
import { PageRadio } from "./PageRadio";
import { swipeStep } from "./sheetSwipe";
import { SHEET_KEEPS, sheetCloseLabel } from "./sheetClose";
import { useLinerSubject } from "@/components/liner/useLinerSubject";
import { useLinerRecord } from "@/components/liner/useLinerRecord";
import { useSubjectSettled } from "@/components/liner/useSubjectSettled";
import { beyondTheFront } from "@/components/liner/scanTypes";

/**
 * THE LINER NOTES SCREEN ON A SECOND SCREEN (0.18.0, step 6): the window's own screen, whole, over
 * the page's display, for an iPad on the table: its tabs, the album's booklet, the artist; a tap
 * on another album or artist holds it there, on this screen alone. It reads through the display
 * server (display/webBridge's reads), and leaves out what would act on the app (lib/onDisplayPage).
 * Round buttons at a touch, side by side at the top left, their pictures alone (each named by
 * what it opens, the screen's title and the reader's): Liner Notes, the Library (0.18.0,
 * display/PageLibrary, over the page the same way and on the same history), and the Booklet when
 * the playing album has scans, which opens them in the reader on its own (display/page: it closes
 * back to the page, and a new track leaves it open). Over the
 * page the screen sits on the window's wash (hooks/useWashArt, AmbientArt: one path, decisions/
 * 0008), and a sideways swipe steps back and forward through it as the window's Command-arrows do;
 * a tap on the wash around the panel closes it.
 */
export function PageLinerButtons({
  shown,
  onLiner,
  onLibrary,
  radio,
  onRadio,
  onBooklet,
}: {
  /** The page's buttons show (display/touch). */
  shown: boolean;
  onLiner(): void;
  /** The Library (display/PageLibrary), beside Liner Notes on one history. */
  onLibrary(): void;
  /** Radio (display/PageRadio) is offered: this screen may start music and the app's directory is
   *  on. */
  radio: boolean;
  onRadio(): void;
  /** The booklet on its own, the playing album's scans as they are now. */
  onBooklet(scans: ReleaseScan[], title: string): void;
}): React.JSX.Element {
  const { subject, copy } = useLinerSubject();
  // asked once the album has stood, as the screen asks it, so a skip through albums asks nothing
  const settled = useSubjectSettled(subject);
  const record = useLinerRecord(subject, copy, settled);
  // the Booklet only where there is one: more than the front cover (the Album tab's cover opens
  // whatever scans there are)
  const scans = beyondTheFront(record?.scans) ? (record?.scans ?? null) : null;
  const title = copy?.album.title ?? subject?.album ?? "";
  const round =
    "grid h-11 w-11 place-items-center rounded-full bg-panel/85 text-dim ring-1 ring-edge backdrop-blur motion-safe:active:scale-90";
  return (
    // below the status bar where the page draws under it, as the scene panel's button is
    <div
      data-page-liner-buttons
      className={cx(
        "absolute left-4 top-[calc(env(safe-area-inset-top,0px)+1rem)] z-50 flex gap-2 transition-opacity duration-300",
        shown ? "opacity-100" : "pointer-events-none opacity-0",
      )}
    >
      <button
        type="button"
        aria-label="Liner Notes"
        data-page-liner-open
        onClick={onLiner}
        className={round}
      >
        <BookOpen size={19} />
      </button>
      <button
        type="button"
        aria-label="Library"
        data-page-library-open
        onClick={onLibrary}
        className={round}
      >
        <LibraryIcon size={19} />
      </button>
      {radio && (
        <button
          type="button"
          aria-label="Radio"
          data-page-radio-open
          onClick={onRadio}
          className={round}
        >
          <RadioIcon size={19} />
        </button>
      )}
      {scans && (
        <button
          type="button"
          aria-label="Booklet"
          data-page-booklet-open
          onClick={() => onBooklet(scans, title)}
          className={round}
        >
          <BookText size={19} />
        </button>
      )}
    </div>
  );
}

const LibraryIcon = screenIcon("library");
const RadioIcon = screenIcon("radio");

/** The screen over the page, Liner Notes, the Library (display/PageLibrary) or Radio
 *  (display/PageRadio) as the page's store shows, with its close at the top right. */
export function PageLiner({ onClose }: { onClose(): void }): React.JSX.Element {
  const screen = useStore((s) => s.screen);
  const washOn = useStore((s) => s.settings.ambientArt !== "off");
  const artUrl = useStore((s) => deriveNowPlaying(s.playState, s.nowPlaying).artUrl);
  const wash = useWashArt(washOn ? (artUrl ?? null) : null);
  const page = useRef<HTMLDivElement>(null);
  const swipe = useSwipeHistory(page, onClose);
  return (
    <div
      ref={page}
      data-page-liner
      className="absolute inset-0 z-[60] bg-bg"
      {...swipe}
      // A TAP OUTSIDE THE PANEL CLOSES IT, as a sheet's backdrop does: on the wash around it, not
      // on the panel, the header and its tabs, or any control (and never on what opens over the
      // page, a card or the reader: not within this element)
      onClick={(e) => {
        const t = e.target as HTMLElement;
        if (!page.current?.contains(t)) return;
        if (t.closest(SHEET_KEEPS)) return;
        onClose();
      }}
    >
      <AmbientArt src={washOn ? (wash ?? null) : null} />
      <div className="relative h-full flex flex-col pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)]">
        {screen === "liner-notes" && <LinerNotesScreen />}
        {screen === "library" && <PageLibrary />}
        {screen === "radio" && <PageRadio />}
      </div>
      <CloseButton
        label={sheetCloseLabel(screen)}
        attrs={{ "data-page-liner-close": "" }}
        onClick={onClose}
        className="absolute top-[calc(env(safe-area-inset-top,0px)+1rem)] right-4 z-10"
      />
    </div>
  );
}

/** A sideways swipe's least travel, its most time, and the sides it may not start on (an iPad's
 *  own edge gestures, Safari's back among them). */
const SWIPE_PX = 70;
const SWIPE_MS = 600;
const EDGE_PX = 28;

/**
 * BACK AND FORWARD BY A SWIPE (0.18.0): a quick sideways stroke over the screen steps through its
 * history as the window's Command-arrows do (a finger moving right goes back, left forward), within
 * the screen alone: nothing before its first page. Not a stroke begun at a side, across a row that
 * scrolls sideways or on a slider, nor on what opens over the page (the reader: not within this
 * element), nor one more up and down than across. Back from the screen's first page closes it, back
 * to the display it opened over: a swipe back always leads back to where the touches began. Over the Gallery's picture as anywhere (it takes
 * no stroke of its own: its moments step by its buttons).
 */
function useSwipeHistory(
  page: React.RefObject<HTMLDivElement | null>,
  onClose: () => void,
): {
  onTouchStart(e: React.TouchEvent): void;
  onTouchEnd(e: React.TouchEvent): void;
} {
  const start = useRef<{ fromX: number; fromY: number; at: number } | null>(null);
  return {
    onTouchStart: (e) => {
      const t = e.touches[0];
      const target = e.target as HTMLElement;
      const ok =
        e.touches.length === 1 &&
        page.current?.contains(target) &&
        t.clientX > EDGE_PX &&
        t.clientX < window.innerWidth - EDGE_PX &&
        !target.closest("[role=slider], input") &&
        !scrollsSideways(target, page.current);
      start.current = ok ? { fromX: t.clientX, fromY: t.clientY, at: e.timeStamp } : null;
    },
    onTouchEnd: (e) => {
      const from = start.current;
      start.current = null;
      const t = e.changedTouches[0];
      if (!from || !t || e.timeStamp - from.at > SWIPE_MS) return;
      const dx = t.clientX - from.fromX;
      const dy = t.clientY - from.fromY;
      if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      const s = useStore.getState();
      // within the screens over the page (Liner Notes and the Library, one history), and back
      // from the first of them to the display they opened over (display/sheetSwipe)
      const step = swipeStep(dx, s.navBackStack.at(-1), s.navForwardStack.at(-1));
      if (step === "back") s.goBack();
      else if (step === "close") onClose();
      else if (step === "forward") s.goForward();
    },
  };
}

/** Whether the touch began in something that scrolls sideways (a strip of scans), below the page. */
function scrollsSideways(el: HTMLElement | null, page: HTMLElement | null): boolean {
  for (let n = el; n && n !== page; n = n.parentElement) {
    const over = getComputedStyle(n).overflowX;
    if ((over === "auto" || over === "scroll") && n.scrollWidth > n.clientWidth) return true;
  }
  return false;
}
