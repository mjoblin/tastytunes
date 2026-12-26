import { Disc3, UserRound } from "lucide-react";
import { ArtImage } from "@/components/media/ArtImage";
import { cx } from "@/lib/format";

/** A card's least width and the gap between: six across an iPad on its side, two on a phone. */
export const CARD_PX = 150;
export const CARD_GAP = 20;

/** The words' three lines, each its own size, and the blank that holds one open. */
const TITLE_LINE = "truncate text-[14px] leading-snug";
const SECOND_LINE = "truncate text-[12.5px] leading-snug text-dim";
const FOOT_LINE = "truncate text-[11.5px] leading-snug text-faint";
const BLANK = "\u00a0";
const CARD_SHAPE = "flex min-w-0 flex-col gap-2";

/**
 * THE LIBRARY'S CARD ON A SECOND SCREEN: one size, one press and one shape for its albums and
 * artists (display/PageLibrary) and its new releases (display/PageReleases), whose three were each
 * written out. A cover with its words at its left edge, or a picture in a circle with them centered
 * under it (a circle has no edge). Made for a finger and for the distance: nothing appears on a
 * hover and the whole card is the press, where the window's card (ContainerCard) holds a heart, a
 * Play and a menu.
 *
 * EVERY CARD OF A GRID STANDS AS TALL AS THE NEXT (0.20.0): a long grid draws only the rows in view
 * and places them by one row's height (hooks/useWindowedList), so a card a line shorter than its
 * neighbors moved everything by that line times the rows above it, far down the list hundreds of
 * points, back and forth as it scrolled. A line given blank ("" or null) keeps its room; only one
 * left out (undefined), which its grid leaves out of every card, takes none.
 */
export function PageCard({
  attrs,
  src,
  fallbackArt,
  round = false,
  playing = false,
  title,
  line,
  foot,
  footAttrs,
  onOpen,
}: {
  attrs: Record<string, string>;
  src: string | null;
  /** The same album's cover from elsewhere, for one that is gone. */
  fallbackArt?: React.ComponentProps<typeof ArtImage>["fallbackArt"];
  /** An artist: their picture round, the words centered. */
  round?: boolean;
  playing?: boolean;
  title: string;
  /** The second line, its room kept when blank; undefined where the grid's cards have none. */
  line?: string | null;
  /** The quietest line, kept the same way: which copy it is, a release's day, how many albums. */
  foot?: React.ReactNode;
  footAttrs?: Record<string, string>;
  onOpen(): void;
}): React.JSX.Element {
  const Blank = round ? UserRound : Disc3;
  return (
    <button
      type="button"
      {...attrs}
      onClick={onOpen}
      className={cx(
        CARD_SHAPE,
        "group [-webkit-tap-highlight-color:transparent] motion-safe:active:scale-[0.97] transition-transform duration-150",
        round ? "items-center text-center" : "text-left",
      )}
    >
      <div
        className={cx(
          // lifted off the page by the shadow Liner Notes' pictures of this size share (styles.css)
          "page-lift-card relative flex aspect-square w-full items-center justify-center overflow-hidden bg-veil",
          round ? "rounded-full" : "rounded-xl",
          // the playing album's ring the window's playing card and row wear (styles.css
          // .tile-playing): 1.5px at 0.55
          playing ? "ring-[1.5px] ring-gold/55" : "ring-1 ring-edge2",
        )}
      >
        <ArtImage
          src={src}
          fallbackArt={fallbackArt}
          lazy
          shimmer
          portraitTop={round}
          fallback={<Blank size={34} strokeWidth={1.2} className="text-dim" />}
        />
      </div>
      <div className={cx("min-w-0", round ? "w-full" : "px-0.5")}>
        <div className={cx(TITLE_LINE, playing ? "text-gold" : "text-ink")}>{title || BLANK}</div>
        {line !== undefined && <div className={SECOND_LINE}>{line || BLANK}</div>}
        {foot !== undefined && (
          <div {...(foot ? footAttrs : {})} className={cx(FOOT_LINE, round && "font-mono")}>
            {foot || BLANK}
          </div>
        )}
      </div>
    </button>
  );
}

/** A card whose item is still on its way (a track far down the list): the card's own shape with its
 *  words blank, so it stands exactly as tall as the card that takes its place. */
export function PageCardWaiting({ attrs }: { attrs: Record<string, string> }): React.JSX.Element {
  return (
    <div {...attrs} className={CARD_SHAPE}>
      <div className="aspect-square w-full rounded-xl bg-veil ring-1 ring-edge2" />
      <div aria-hidden>
        <div className={TITLE_LINE}>{BLANK}</div>
        <div className={SECOND_LINE}>{BLANK}</div>
        <div className={FOOT_LINE}>{BLANK}</div>
      </div>
    </div>
  );
}
