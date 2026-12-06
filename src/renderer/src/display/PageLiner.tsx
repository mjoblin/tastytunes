import { useRef } from "react";
import { BookOpen, ChevronLeft } from "lucide-react";
import { CloseButton } from "@/components/controls/CloseButton";
import { SurfaceBoundary } from "@/components/chrome/SurfaceBoundary";
import { useStore } from "@/store";
import { cx, deriveNowPlaying } from "@/lib/format";
import { SHEET_CLOSE_TOP, SheetHeadStart } from "@/lib/pageSheet";
import { AmbientArt } from "@/components/media/AmbientArt";
import { useWashArt } from "@/hooks/useWashArt";
import { LinerNotesScreen } from "@/screens/LinerNotesScreen";
import { screenIcon } from "@/lib/screens";
import { PageLibrary } from "./PageLibrary";
import { PageRadio } from "./PageRadio";
import { swipeStep } from "./sheetSwipe";
import { sheetCloseLabel } from "./sheetClose";
import { backLabel } from "./sheetBack";
import { PageSheetBar } from "./PageSheetBar";

/**
 * THE LINER NOTES SCREEN ON A SECOND SCREEN (0.18.0, step 6): the window's own screen, whole, over
 * the page's display, for an iPad on the table: its tabs, the album's booklet, the artist; a tap
 * on another album or artist holds it there, on this screen alone. It reads through the display
 * server (display/webBridge's reads), and leaves out what would act on the app (lib/onDisplayPage).
 * Round buttons at a touch, side by side at the top left in steady places, their pictures alone
 * (each named by the screen it opens): Liner Notes, the Library (0.18.0, display/PageLibrary, over
 * the page the same way and on the same history), and Radio where this screen may play. The
 * booklet is the Album tab's cover's (0.18.0: a button of its own came and went with the album,
 * and moved the buttons after it). Over the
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
}): React.JSX.Element {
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
      {/* the Library and Radio a pair of their own, a wider step from Liner Notes (24 px, three
          times the pair's own gap): the album playing's notes, then where to find more to play */}
      <div data-page-browse-buttons className="ml-4 flex gap-2">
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
      </div>
    </div>
  );
}

const LibraryIcon = screenIcon("library");
const RadioIcon = screenIcon("radio");

/** The screen over the page, Liner Notes, the Library (display/PageLibrary) or Radio
 *  (display/PageRadio) as the page's store shows, with its close at the top right. */
export function PageLiner({
  onClose,
  onFail,
}: {
  onClose(): void;
  /** The screen failed: closed, and the page says so (sheetClose's sheetFailedLine). */
  onFail(screen: string): void;
}): React.JSX.Element {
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
      // CLOSED BY ITS X ALONE (0.18.0), Liner Notes as the full-width Library and Radio are: a tap
      // on the wash around Liner Notes' panel had closed it, a stray touch losing the page
    >
      <AmbientArt src={washOn ? (wash ?? null) : null} />
      <div className="relative h-full flex flex-col pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)]">
        {/* a screen that fails closes the sheet, back to the display, not the page gone dark, and
            the page says why (it had vanished without a word) */}
        {/* the screen, and under it the controls bar where this screen has the room
            (display/sheetBar) */}
        <div className="relative min-h-0 flex-1">
          <SurfaceBoundary
            surface="this screen"
            shape="quiet"
            resetKey={screen}
            onFail={() => onFail(screen)}
          >
            {/* the way back, named, before each screen's title (lib/pageSheet) */}
            <SheetHeadStart.Provider value={<SheetBack />}>
              {screen === "liner-notes" && <LinerNotesScreen />}
              {screen === "library" && <PageLibrary />}
              {screen === "radio" && <PageRadio />}
            </SheetHeadStart.Provider>
          </SurfaceBoundary>
        </div>
        <PageSheetBar />
      </div>
      <CloseButton
        label={sheetCloseLabel(screen)}
        attrs={{ "data-page-liner-close": "" }}
        onClick={onClose}
        className={cx("absolute right-4 z-10", SHEET_CLOSE_TOP)}
      />
    </div>
  );
}

/** THE WAY BACK, NAMED (0.18.0, display/sheetBack): before the screen's title while there is a step
 *  back within the screens over the page, named for where it goes; the swipe goes there too. */
function SheetBack(): React.JSX.Element | null {
  const label = useStore((s) =>
    backLabel(s.navBackStack.at(-1), { screen: s.screen, linerHold: s.linerHold }),
  );
  const goBack = useStore((s) => s.goBack);
  if (!label) return null;
  return (
    <button
      type="button"
      data-page-sheet-back
      aria-label={`Back to ${label}`}
      onClick={goBack}
      className="inline-flex h-11 max-w-56 shrink-0 items-center gap-1 rounded-full bg-panel/85 pl-2 pr-4 text-[15px] text-ink ring-1 ring-edge backdrop-blur [-webkit-tap-highlight-color:transparent] motion-safe:active:scale-95 transition-transform"
    >
      <ChevronLeft size={20} className="shrink-0 text-dim" />
      <span className="truncate">{label}</span>
    </button>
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
