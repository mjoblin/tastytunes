import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, RotateCw } from "lucide-react";
import { onDisplayPage } from "@/lib/onDisplayPage";
import type { ReleaseScan } from "@shared/model";
import { cx } from "@/lib/format";
import { apart, pinched } from "@/lib/pinch";
import { FACT_SEP } from "@/lib/mediaFacts";
import { ModalShell } from "@/components/chrome/Overlay";
import { CloseButton, PAGE_DISC } from "@/components/controls/CloseButton";
import { ScreenTitle } from "@/components/chrome/Chrome";
import { preloadScans, SCAN_FAILED, scanName, useScanPicture } from "./scans";

/**
 * THE SCANS' READER (0.18.0, Liner Notes step 2): a release's scans read as a booklet, two pages
 * at a time (a raw scan dropped on the screen is a print layout nobody can read), the arrow keys
 * and the two arrows turning a spread; a page clicked opens alone at its full size to pan around,
 * and clicked again returns to the spread. Escape closes it. The next two spreads and the one
 * before are asked for while a spread is read, so a turn shows its pages at once. A page that
 * couldn't be had says so, and clicked is asked for again. Two fingers spread over a page press it
 * as a tap does, and closed over one read alone go back to the spread.
 */
export function ScanReader({
  scans,
  start,
  title,
  onClose,
}: {
  scans: readonly ReleaseScan[];
  start: number;
  title: string;
  onClose(): void;
}): React.JSX.Element {
  const [at, setAt] = useState(start - (start % 2));
  const [zoomed, setZoomed] = useState<number | null>(null);
  const last = scans.length - 1;
  const turn = (by: number): void => {
    setZoomed(null);
    setAt((a) => Math.min(Math.max(a + by, 0), last - (last % 2)));
  };
  // the reader takes the keyboard as it opens, so the arrows reach it (the modal holds focus)
  const keys = useRef<HTMLDivElement | null>(null);
  useEffect(() => keys.current?.focus(), []);
  // the pages around the spread asked for ahead (scans' kept pictures), after the spread's own
  const [ahead, setAhead] = useState(0);
  useEffect(() => {
    let stale = false;
    const near = [at + 2, at + 3, at + 4, at + 5, at - 2, at - 1].filter(
      (i) => i >= 0 && i <= last,
    );
    void preloadScans(near.map((i) => scans[i].url)).then((n) => {
      if (!stale) setAhead(n);
    });
    return () => {
      stale = true;
    };
  }, [at, last, scans]);
  // the space between two fingers as they landed; null with any other number down, and once their
  // pinch has done its one thing
  const fingers = useRef<number | null>(null);
  const pinch = (e: React.TouchEvent<HTMLElement>): void => {
    const [a, b] = [e.touches[0], e.touches[1]];
    if (fingers.current == null || !a || !b) return;
    const way = pinched(fingers.current, apart(a, b));
    if (way !== (zoomed != null ? "in" : "out")) return;
    fingers.current = null;
    // the page nearest the middle of the two
    const [x, y] = [(a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2];
    const off = (el: Element): number => {
      const r = el.getBoundingClientRect();
      return Math.hypot(r.left + r.width / 2 - x, r.top + r.height / 2 - y);
    };
    [...e.currentTarget.querySelectorAll("button")].sort((p, q) => off(p) - off(q))[0]?.click();
  };
  const pages = zoomed != null ? [zoomed] : [at, at + 1].filter((i) => i <= last);
  const where = pages.length === 2 ? `${pages[0] + 1}–${pages[1] + 1}` : `${pages[0] + 1}`;
  return (
    <ModalShell
      open
      onClose={onClose}
      escapeCloses
      label={`The booklet of ${title}`}
      className="w-[min(92vw,1400px)] h-[88vh] flex flex-col p-4"
    >
      {/* the arrows turn a spread: heard here, inside the modal that holds the keyboard */}
      <div
        ref={keys}
        tabIndex={-1}
        className="flex-1 min-h-0 flex flex-col outline-none"
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") turn(2);
          else if (e.key === "ArrowLeft") turn(-2);
        }}
      >
        {/* named as Liner Notes is, by a title (a second screen's button for it is its picture) */}
        <div className="flex items-center gap-3 pb-3" data-scan-reader data-scan-ahead={ahead}>
          <ScreenTitle>Booklet</ScreenTitle>
          <div className="flex-1 min-w-0 microlabel text-dim truncate pt-1">
            {pages.map((i) => scanName(scans[i])).join(" / ")}
            {FACT_SEP}
            {where} of {scans.length}
          </div>
          <CloseButton onClick={onClose} />
        </div>
        <div className="flex-1 min-h-0 flex items-stretch gap-2">
          <Turn dir="back" disabled={zoomed == null && at === 0} onClick={() => turn(-2)} />
          <div
            data-scan-pages={zoomed != null ? "zoomed" : "spread"}
            onTouchStart={(e) => {
              const two = e.touches.length === 2;
              fingers.current = two ? apart(e.touches[0], e.touches[1]) : null;
            }}
            onTouchMove={pinch}
            className={cx(
              "flex-1 min-w-0 min-h-0 flex gap-2",
              zoomed != null ? "overflow-auto" : "items-center justify-center",
            )}
          >
            {pages.map((i) => (
              <Page
                key={scans[i].url}
                scan={scans[i]}
                zoomed={zoomed === i}
                onClick={() => setZoomed(zoomed === i ? null : i)}
              />
            ))}
          </div>
          <Turn dir="next" disabled={zoomed == null && at + 2 > last} onClick={() => turn(2)} />
        </div>
      </div>
    </ModalShell>
  );
}

function Page({
  scan,
  zoomed,
  onClick,
}: {
  scan: ReleaseScan;
  zoomed: boolean;
  onClick(): void;
}): React.JSX.Element {
  const { picture, again } = useScanPicture(scan.url);
  const failed = picture === "failed";
  return (
    <button
      type="button"
      // nothing to read larger: asked for again, a page already alone back in its spread
      onClick={() => {
        if (failed) again();
        if (!failed || zoomed) onClick();
      }}
      aria-label={
        failed ? undefined : zoomed ? "Back to the spread" : `Read ${scanName(scan)} at full size`
      }
      className={cx(
        "min-w-0 min-h-0 flex items-center justify-center",
        zoomed ? "flex-none" : "flex-1 h-full",
        failed ? "cursor-pointer" : zoomed ? "cursor-zoom-out" : "cursor-zoom-in",
      )}
    >
      {typeof picture === "object" ? (
        <img
          src={picture.src}
          alt={scanName(scan)}
          className={cx(
            "rounded-md",
            zoomed ? "max-w-none" : "max-w-full max-h-full object-contain",
          )}
        />
      ) : failed ? (
        <span
          className="flex flex-col items-center gap-2 px-4 text-[13px] text-dim"
          data-scan-failed
        >
          {SCAN_FAILED}
          <span className="flex items-center gap-1.5 text-ink">
            <RotateCw size={13} /> Retry
          </span>
        </span>
      ) : (
        <Loader2 size={20} className="text-faint motion-safe:animate-spin" />
      )}
    </button>
  );
}

function Turn({
  dir,
  disabled,
  onClick,
}: {
  dir: "back" | "next";
  disabled: boolean;
  onClick(): void;
}): React.JSX.Element {
  const glyph = dir === "back" ? <ChevronLeft size={20} /> : <ChevronRight size={20} />;
  // on a second screen a finger's ringed disc, as the page's other buttons are (CloseButton's
  // look), in the middle of its side
  if (onDisplayPage())
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={dir === "back" ? "Previous pages" : "Next pages"}
        className="flex-none w-12 grid place-items-center disabled:opacity-30 disabled:pointer-events-none [-webkit-tap-highlight-color:transparent]"
      >
        <span data-turn-disc className={PAGE_DISC}>
          {glyph}
        </span>
      </button>
    );
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={dir === "back" ? "Previous pages" : "Next pages"}
      className="flex-none w-10 grid place-items-center rounded-lg text-dim hover:text-ink hover:bg-veil2 disabled:opacity-30 disabled:pointer-events-none"
    >
      {glyph}
    </button>
  );
}
