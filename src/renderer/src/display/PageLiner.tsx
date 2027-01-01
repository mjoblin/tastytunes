import { useRef, useState } from "react";
import { BookOpen, ChevronLeft, Disc3, UserRound } from "lucide-react";
import { CloseButton, PAGE_DISC } from "@/components/controls/CloseButton";
import { SurfaceBoundary } from "@/components/chrome/SurfaceBoundary";
import { useStore, type NavEntry } from "@/store";
import { cx, deriveNowPlaying } from "@/lib/format";
import { SHEET_CLOSE_TOP } from "@/lib/pageSheet";
import { AmbientArt } from "@/components/media/AmbientArt";
import { ArtImage } from "@/components/media/ArtImage";
import { artSrc } from "@/lib/artSrc";
import { useArtistPictureAnswer } from "@/lib/artistPictures";
import { useWashArt } from "@/hooks/useWashArt";
import { LinerNotesScreen } from "@/screens/LinerNotesScreen";
import { screenIcon } from "@/lib/screens";
import { PageLibrary } from "./PageLibrary";
import { isPageSheet } from "./layers";
import { useListTabShown } from "./PageList";
import { PageListScreen } from "./PageListScreen";
import { PageRadio } from "./PageRadio";
import { PageSearch } from "./PageSearch";
import { OWN_SLIDE, swipeStep } from "./sheetSwipe";
import { SHEET_KEEPS, sheetCloseLabel } from "./sheetClose";
import { backLabel, peekWords } from "./sheetBack";
import { PageSheetBar } from "./PageSheetBar";
import { QueueCorner, QueueOverSheet, type SheetQueue } from "./PageSheetQueue";
import { useBarShows } from "./sheetBar";
import { CORNER_ROUND, HINT_PILL, usePressLine } from "./pagePress";

/**
 * THE LINER NOTES SCREEN ON A SECOND SCREEN (0.18.0, step 6): the window's own screen, whole, over
 * the page's display, for an iPad on the table: its tabs, the album's booklet, the artist; a tap
 * on another album or artist holds it there, on this screen alone. It reads through the display
 * server (display/webBridge's reads), and leaves out what would act on the app (lib/onDisplayPage).
 * Round buttons at a touch, side by side at the top left in steady places, their pictures alone
 * (each named by the screen it opens): Liner Notes, the Library (0.18.0, display/PageLibrary, over
 * the page the same way and on the same history), Radio where this screen may play, and Search
 * (0.20.0, display/PageSearch). The
 * booklet is the Album tab's cover's (0.18.0: a button of its own came and went with the album,
 * and moved the buttons after it). Over the
 * page the screen sits on the window's wash (hooks/useWashArt, AmbientArt: one path, decisions/
 * 0008), and a sideways swipe steps back and forward through it as the window's Command-arrows do;
 * a tap on the wash around the panel closes it.
 */
export function PageLinerButtons({
  shown,
  onLiner,
  browse,
  onLibrary,
  radio,
  onRadio,
  onSearch,
  list = null,
}: {
  /** The page's buttons show (display/touch). */
  shown: boolean;
  onLiner(): void;
  /** The Library, Radio and Search are the corner's: on every screen but the phone remote, whose
   *  tiles they are (PageRemote). */
  browse: boolean;
  /** The Library (display/PageLibrary), beside Liner Notes on one history. */
  onLibrary(): void;
  /** Radio (display/PageRadio) is offered: this screen may start music and the app's directory is
   *  on. */
  radio: boolean;
  onRadio(): void;
  /** Search (display/PageSearch), last of the three that find something to play. */
  onSearch(): void;
  /** The list's button beside Liner Notes, on every screen but the phone remote (PageCornerList
   *  useCornerList): what plays and what plays next together, then where to find more. */
  list?: { label: string; icon: React.ReactNode; open: boolean; onPress(): void } | null;
}): React.JSX.Element {
  const round = cx(CORNER_ROUND, "text-dim");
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
      {list && (
        <button
          type="button"
          aria-label={list.label}
          aria-expanded={list.open}
          data-page-queue-button
          data-page-queue-corner
          onClick={list.onPress}
          className={cx(CORNER_ROUND, list.open ? "text-accent" : "text-dim")}
        >
          {list.icon}
        </button>
      )}
      {/* the Library, Radio and Search a set of their own, a wider step from Liner Notes (24 px, three
          times the pair's own gap): the album playing's notes, then where to find more to play */}
      {browse && (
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
          <button
            type="button"
            aria-label="Search"
            data-page-search-open
            onClick={onSearch}
            className={round}
          >
            <SearchIcon size={19} />
          </button>
        </div>
      )}
    </div>
  );
}

const LibraryIcon = screenIcon("library");
const RadioIcon = screenIcon("radio");
const SearchIcon = screenIcon("search");

/** One of the slots the screens over the page stand in: theirs, or the list's in front of them. */
type Slot = Sheet | "list";

/** The screens over the page in a steady order, so one kept underneath (the Library or Radio a swipe
 *  goes back to) keeps its place, and with it its state and its scroll, as it comes to the front. */
const SHEETS = ["library", "radio", "search", "liner-notes"] as const;
type Sheet = (typeof SHEETS)[number];

/** Where a swipe that has taken hold goes, and the step it shows underneath (none for a close: the
 *  display itself is under the sheet). */
type Drag = { step: "back" | "forward" | "close"; entry: NavEntry | null };

/** The screen over the page, Liner Notes, the Library (display/PageLibrary) or Radio
 *  (display/PageRadio) as the page's store shows, with its close at the top right; and the list in
 *  front of it, or over the display alone, where it is a screen too (display/PageListScreen). */
export function PageLiner({
  list = null,
  queue = null,
  onClose,
  onFail,
}: {
  /** The list is open as a screen, in front of whichever is here: closes it alone. */
  list?: (() => void) | null;
  /** The queue over it, a tap away (PageSheetQueue), where this screen may have it. */
  queue?: SheetQueue | null;
  onClose(): void;
  /** The screen failed: closed, and the page says so (sheetClose's sheetFailedLine). */
  onFail(screen: string): void;
}): React.JSX.Element {
  const screen = useStore((s) => s.screen);
  const back = useStore((s) => s.navBackStack.at(-1));
  const forward = useStore((s) => s.navForwardStack.at(-1));
  const washOn = useStore((s) => s.settings.ambientArt !== "off");
  const artUrl = useStore((s) => deriveNowPlaying(s.playState, s.nowPlaying).artUrl);
  const wash = useWashArt(washOn ? (artUrl ?? null) : null);
  const page = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const swipe = useSwipeHistory(page, list, onClose, setDrag);
  // the Library and Radio stay loaded while a step back or forward leads to them; Liner Notes is
  // drawn at the front alone (it shows one subject at a time), a step to it shown by SheetPeek
  const over = isPageSheet(screen);
  const kept = (s: Sheet): boolean =>
    over &&
    (s === screen || (s !== "liner-notes" && (back?.screen === s || forward?.screen === s)));
  const goesTo = drag?.entry?.screen;
  const peek = drag?.entry != null && (goesTo === "liner-notes" || goesTo === screen);
  // the screen the list is over stands ready under it, as it was, and a swipe back uncovers it
  const roleOf = (s: Sheet): SlotRole => {
    if (s !== screen) return drag && goesTo === s && !peek ? "under" : "hidden";
    if (!list) return "front";
    return drag?.step === "back" ? "under" : "covered";
  };
  return (
    <div
      ref={page}
      data-page-liner
      data-page-liner-drag={drag?.step}
      // a close's swipe shows the display under the sheet, so the sheet's own ground goes with it
      className={cx("absolute inset-0 z-[60] overflow-hidden", drag?.step !== "close" && "bg-bg")}
      {...swipe}
    >
      {SHEETS.map((s) =>
        kept(s) ? (
          <SheetSlot
            key={s}
            screen={s}
            role={roleOf(s)}
            wash={wash}
            washOn={washOn}
            queue={queue}
            onClose={onClose}
            onFail={onFail}
          />
        ) : null,
      )}
      {list && (
        <SheetSlot
          screen="list"
          role="front"
          wash={wash}
          washOn={washOn}
          queue={queue}
          onClose={list}
          onFail={onFail}
        />
      )}
      {peek && drag?.entry && <SheetPeek entry={drag.entry} wash={wash} washOn={washOn} />}
      {/* the step underneath darkens as the screen in front covers it, lifting as it's uncovered */}
      <div
        aria-hidden
        data-sheet-dim
        className={cx(
          "pointer-events-none absolute inset-0 z-[15] bg-black",
          drag && drag.step !== "close" ? "opacity-40" : "opacity-0",
        )}
      />
    </div>
  );
}

/** In front; under it, uncovered by a swipe; under the list, whole but out of sight; or kept for a
 *  step to it. */
type SlotRole = "front" | "under" | "covered" | "hidden";

/**
 * ONE OF THE SCREENS OVER THE PAGE, in front or kept underneath (0.18.0): in front with its wash, its
 * way back, its controls bar and its close; underneath, shown only while a swipe uncovers it, inert
 * and with nothing of its own on top; under the list, all of it as it was, for the list's close to
 * come back to without a thing drawn again; otherwise hidden, its scroll kept.
 */
function SheetSlot({
  screen,
  role,
  wash,
  washOn,
  queue,
  onClose,
  onFail,
}: {
  screen: Slot;
  role: SlotRole;
  wash: string | null | undefined;
  washOn: boolean;
  queue: SheetQueue | null;
  onClose(): void;
  onFail(screen: string): void;
}): React.JSX.Element {
  const front = role === "front";
  const bar = useBarShows();
  // the list's, the panel's own marks (display/PageList), for what looks for the list in either form
  const tab = useListTabShown();
  const listAttrs =
    screen === "list" ? { "data-page-queue": true, "data-page-list": tab } : undefined;
  return (
    <div
      data-sheet-slot={role}
      {...listAttrs}
      inert={!front}
      // A TAP OUTSIDE THE PANEL CLOSES IT, as its X does (sheetClose): on the wash around the
      // panel, never on the panel, its head, Radio's categories, the bar below, a control, or what
      // opens over the page (a card, the reader: not within this element)
      onClick={
        front
          ? (e) => {
              const t = e.target as Element;
              if (!e.currentTarget.contains(t) || t.closest(SHEET_KEEPS)) return;
              onClose();
            }
          : undefined
      }
      className={cx(
        "absolute inset-0 bg-bg",
        front ? "z-20" : "z-10",
        (role === "hidden" || role === "covered") && "invisible",
      )}
    >
      {role !== "hidden" && <AmbientArt src={washOn ? (wash ?? null) : null} />}
      {/* the home bar's room at the foot, or the controls bar's own where it shows */}
      <div className="relative h-full flex flex-col pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)] has-[[data-page-sheet-bar]]:pb-0">
        {/* a screen that fails closes the sheet, back to the display, not the page gone dark, and
            the page says why (it had vanished without a word); under it, in front, the controls
            bar where this screen has the room (display/sheetBar) */}
        <div className="relative min-h-0 flex-1">
          {/* out of reach while the queue is over it: a field in it lets its keyboard go */}
          <div className="h-full" inert={screen !== "list" && queue?.open === true}>
            <SurfaceBoundary
              surface="this screen"
              shape="quiet"
              resetKey={screen}
              onFail={() => onFail(screen)}
            >
              {screen === "liner-notes" && <LinerNotesScreen />}
              {screen === "library" && <PageLibrary />}
              {screen === "radio" && <PageRadio />}
              {screen === "search" && <PageSearch />}
              {screen === "list" && <PageListScreen />}
            </SurfaceBoundary>
          </div>
          {front && screen !== "list" && queue && <QueueOverSheet queue={queue} />}
          {front && <SheetLine />}
        </div>
        {/* drawn underneath too (inert there), so a swipe's step lands still, the bar not
            popping in and shortening the screen above it */}
        {role !== "hidden" && <PageSheetBar queue={queue} />}
      </div>
      {front && screen !== "list" && <SheetBack screen={screen} />}
      {role !== "hidden" && !bar && queue && <QueueCorner queue={queue} />}
      {role !== "hidden" && (
        <CloseButton
          label={sheetCloseLabel(screen)}
          attrs={{ "data-page-liner-close": "" }}
          onClick={onClose}
          className={cx("absolute right-4 z-10", SHEET_CLOSE_TOP)}
        />
      )}
    </div>
  );
}

/** THE SCREEN'S LINE FOR A PRESS THE APP DIDN'T DO, made on it or on the bar under it: over its foot,
 *  just above the bar where there is one, as the display says it above its buttons, and out of the
 *  flow, so nothing moves for it. A piece of its own, so a word doesn't draw the screen again. */
function SheetLine(): React.JSX.Element {
  const [line] = usePressLine();
  return (
    <div
      aria-live="polite"
      data-page-sheet-line
      className="pointer-events-none absolute bottom-2 left-1/2 z-[51] -translate-x-1/2"
    >
      {line && (
        <div
          data-page-sheet-bar-hint
          className={cx(HINT_PILL, "w-max max-w-[calc(100vw-2rem)] text-center")}
        >
          {line}
        </div>
      )}
    </div>
  );
}

/** A STEP TO LINER NOTES, SHOWN WHILE A SWIPE UNCOVERS IT (0.18.0): its album's cover or its artist's
 *  picture and its name, with the tab it opens on, where the screen itself can't be drawn underneath
 *  (Liner Notes shows one subject at a time). */
function SheetPeek({
  entry,
  wash,
  washOn,
}: {
  entry: NavEntry;
  wash: string | null | undefined;
  washOn: boolean;
}): React.JSX.Element {
  const { name, tab, person } = peekWords(entry);
  const hold = entry.liner?.hold ?? null;
  const playingArt = useStore((s) => deriveNowPlaying(s.playState, s.nowPlaying).artUrl);
  const artistPicture = useArtistPictureAnswer(hold && "artist" in hold ? hold.artist : null);
  const picture = hold == null ? playingArt : "album" in hold ? hold.album.artUrl : artistPicture;
  return (
    <div data-sheet-slot="under" data-sheet-peek inert className="absolute inset-0 z-10 bg-bg">
      <AmbientArt src={washOn ? (wash ?? null) : null} />
      <div className="relative flex h-full flex-col items-center justify-center gap-4 px-8 text-center">
        <div
          className={cx(
            "aspect-square w-48 overflow-hidden ring-1 ring-edge2 bg-raised shadow-2xl",
            person ? "rounded-full" : "rounded-xl",
          )}
        >
          <ArtImage
            src={picture ? artSrc(picture, 240) : null}
            className="h-full w-full object-cover"
            portraitTop={person}
            fallback={
              <span className="grid h-full w-full place-items-center">
                {person ? (
                  <UserRound size={48} strokeWidth={1} className="text-faint" />
                ) : (
                  <Disc3 size={48} strokeWidth={1} className="text-faint" />
                )}
              </span>
            }
          />
        </div>
        <div className="max-w-[min(32rem,90vw)] font-display text-[26px] leading-tight text-ink text-balance">
          {name}
        </div>
        {tab && <div className="microlabel text-dim">{tab}</div>}
      </div>
    </div>
  );
}

/** THE WAY BACK (0.18.0, display/sheetBack): a small round arrow hanging in the screens' left
 *  margin (--sheet-side, styles.css) just before the title, the close's own disc as it stands at
 *  the right (a round 44, 12px clear of the title, 8px in from the edge); the
 *  title never moves and nothing stands empty without a step back. Named in full for a screen
 *  reader; the swipe goes there too. Liner Notes' column is centered (its title further in on a
 *  wide screen), the Library's and Radio's run from the margin. */
function SheetBack({ screen }: { screen: Sheet }): React.JSX.Element | null {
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
      className={cx(
        // the close's disc at the left: a finger's round 44, 12px clear of the title
        PAGE_DISC,
        "absolute z-10 transition-transform",
        SHEET_CLOSE_TOP,
        screen === "liner-notes"
          ? "left-[calc(max(var(--sheet-side),calc((100%_-_820px)/2))_-_3.5rem)]"
          : "left-[calc(var(--sheet-side)_-_3.5rem)]",
      )}
    >
      <ChevronLeft size={22} />
    </button>
  );
}

/** A sideways swipe's least travel to take hold, the share of the screen's width (or a quick flick
 *  past SWIPE_PX) that takes the step when the finger lifts, how quick a flick is, the time a
 *  settle takes, how far the step underneath sits back at the start, and the sides a swipe may
 *  not start on (an iPad's own edge gestures, Safari's back among them). */
const HOLD_PX = 10;
const SWIPE_PX = 70;
const COMMIT_SHARE = 0.33;
const FLICK_PX_PER_MS = 0.5;
const SETTLE_MS = 220;
const UNDER_BACK = 0.25;
const EDGE_PX = 28;

/**
 * BACK AND FORWARD BY A SWIPE, FOLLOWING THE FINGER (0.18.0): a sideways stroke over the screen moves
 * it with the finger, uncovering where the step goes: the Library or Radio themselves, kept loaded
 * underneath, or a step to Liner Notes as its picture and name (SheetPeek), or for back from the
 * screens' first page the display they opened over. Let go past a third of the width (or flicked)
 * and it takes the step as the window's Command-arrows do (a finger moving right goes back, left
 * forward); short of it, the screen settles back. Not a stroke begun at a side, across a row that
 * scrolls sideways or on what takes a slide itself (OWN_SLIDE), nor on what opens over the page (the reader: not within this
 * element), nor one more up and down than across: those are a scroll's. Over the Gallery's picture
 * as anywhere (it takes no stroke of its own: its moments step by its buttons).
 */
function useSwipeHistory(
  page: React.RefObject<HTMLDivElement | null>,
  /** The list is in front: a stroke to the right closes it, and there is nothing forward of it. */
  list: (() => void) | null,
  onClose: () => void,
  setDrag: (d: Drag | null) => void,
): {
  onTouchStart(e: React.TouchEvent): void;
  onTouchMove(e: React.TouchEvent): void;
  onTouchEnd(e: React.TouchEvent): void;
  onTouchCancel(): void;
} {
  const at = useRef<{
    fromX: number;
    fromY: number;
    at: number;
    held: Drag["step"] | null;
    dx: number;
  } | null>(null);
  const settling = useRef(false);
  /** The screen in front at `dx`, the step underneath set back by what is still covered, and the
   *  darkening over it; eased when `ease`. */
  const place = (dx: number, ease: boolean): void => {
    const root = page.current;
    if (!root) return;
    const w = root.clientWidth || 1;
    const transition = ease ? `transform ${SETTLE_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1)` : "";
    const front = root.querySelector<HTMLElement>("[data-sheet-slot=front]");
    const under = root.querySelector<HTMLElement>("[data-sheet-slot=under]");
    const dim = root.querySelector<HTMLElement>("[data-sheet-dim]");
    if (front) {
      front.style.transition = transition;
      front.style.transform = dx ? `translateX(${dx}px)` : "";
      front.style.boxShadow = dx ? "0 0 40px rgb(0 0 0 / 0.5)" : "";
    }
    if (under) {
      under.style.transition = transition;
      under.style.transform = `translateX(${(dx > 0 ? -1 : 1) * (w - Math.abs(dx)) * UNDER_BACK}px)`;
    }
    if (dim) {
      dim.style.transition = ease ? `opacity ${SETTLE_MS}ms ease-out` : "";
      dim.style.opacity = String(0.4 * (1 - Math.min(1, Math.abs(dx) / w)));
    }
  };
  /** Every moved piece back to its own place, at once. */
  const unplace = (): void => {
    const root = page.current;
    if (!root) return;
    for (const el of root.querySelectorAll<HTMLElement>("[data-sheet-slot], [data-sheet-dim]")) {
      el.style.transition = "";
      el.style.transform = "";
      el.style.boxShadow = "";
      el.style.opacity = "";
    }
  };
  /** Back to its place, as a lift short of the step. */
  const settleBack = (): void => {
    settling.current = true;
    place(0, true);
    window.setTimeout(() => {
      unplace();
      setDrag(null);
      settling.current = false;
    }, SETTLE_MS);
  };
  return {
    onTouchStart: (e) => {
      if (settling.current) return;
      // a second finger down (or one whose lift never came): the swipe under way ends here, and
      // the sheet, dropped where it was, had stayed shifted until the next one
      if (at.current?.held) {
        at.current = null;
        settleBack();
        return;
      }
      const t = e.touches[0];
      const target = e.target as HTMLElement;
      const ok =
        e.touches.length === 1 &&
        page.current?.contains(target) &&
        t.clientX > EDGE_PX &&
        t.clientX < window.innerWidth - EDGE_PX &&
        !target.closest(OWN_SLIDE) &&
        !scrollsSideways(target, page.current);
      at.current = ok
        ? { fromX: t.clientX, fromY: t.clientY, at: e.timeStamp, held: null, dx: 0 }
        : null;
    },
    onTouchMove: (e) => {
      const g = at.current;
      const t = e.touches[0];
      if (!g || !t || e.touches.length !== 1) return;
      const dx = t.clientX - g.fromX;
      const dy = t.clientY - g.fromY;
      if (!g.held) {
        // a scroll's, once it moves more up and down than across
        if (Math.abs(dy) > HOLD_PX && Math.abs(dy) >= Math.abs(dx)) {
          at.current = null;
          return;
        }
        if (Math.abs(dx) < HOLD_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        const s = useStore.getState();
        // within the screens over the page (Liner Notes and the Library, one history), and back
        // from the first of them to the display they opened over (display/sheetSwipe)
        const step = list
          ? dx < 0
            ? null
            : isPageSheet(s.screen)
              ? "back"
              : "close"
          : swipeStep(dx, s.navBackStack.at(-1), s.navForwardStack.at(-1));
        if (!step) {
          at.current = null;
          return;
        }
        g.held = step;
        setDrag({
          step,
          entry:
            step === "back" && !list
              ? (s.navBackStack.at(-1) ?? null)
              : step === "forward"
                ? (s.navForwardStack.at(-1) ?? null)
                : null,
        });
      }
      // only the way the step goes
      g.dx = g.held === "forward" ? Math.min(0, dx) : Math.max(0, dx);
      place(g.dx, false);
    },
    onTouchEnd: (e) => {
      const g = at.current;
      at.current = null;
      if (!g?.held) return;
      const w = page.current?.clientWidth ?? window.innerWidth;
      const quick = Math.abs(g.dx) / Math.max(1, e.timeStamp - g.at) > FLICK_PX_PER_MS;
      const goes = Math.abs(g.dx) > w * COMMIT_SHARE || (quick && Math.abs(g.dx) > SWIPE_PX);
      if (!goes) {
        settleBack();
        return;
      }
      const step = g.held;
      settling.current = true;
      place(step === "forward" ? -w : w, true);
      window.setTimeout(() => {
        const s = useStore.getState();
        if (list) list();
        else if (step === "back") s.goBack();
        else if (step === "close") onClose();
        else if (step === "forward") s.goForward();
        // the step drawn, then every piece back in its place
        requestAnimationFrame(() => {
          unplace();
          setDrag(null);
          settling.current = false;
        });
      }, SETTLE_MS);
    },
    onTouchCancel: () => {
      const g = at.current;
      at.current = null;
      // settling, as a lift short of the step: a swipe begun inside it had been put back mid-drag
      if (g?.held) settleBack();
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
