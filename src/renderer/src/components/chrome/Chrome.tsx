import { cx } from "@/lib/format";

/**
 * The chrome kit: the four recipes the app repeats often enough that a drifted
 * copy is a visible bug. NOT a general button system — exactly these four, and
 * each one owns only its SURFACE (ring, fill, text colour, radius, the shared
 * transition). Geometry stays at the call site via `className`, because a
 * header button, a settings-row button and a popover button legitimately differ
 * in padding while wearing the same skin.
 *
 * Nothing here sets padding, and none of the state classes overlap, so a call
 * site's own classes never race the recipe's in the stylesheet.
 */

/**
 * TOOLBAR SPACING, TWO TIERS (every control row once sat at one 6px gap, which
 * read cramped AND said nothing about grouping). Controls that do one kind of
 * job sit GAP_WITHIN apart (the facet pickers; sort + layout; the queue's three
 * save verbs); kinds sit GAP_BETWEEN apart (the text filter | a partition | the
 * facets | a verb | the sort chip). A text filter is always its own group —
 * typing is a different kind of act from clicking. The between tier carries a
 * smaller row gap so a wrapping rail (the Search categories) stacks close.
 * Every toolbar row reads these two names; a raw gap class on a control row is
 * drift (S55). Sized 6px / 12px (one level down from the first cut's 8 / 16,
 * since the distinction, not the air, was the point).
 */
export const GAP_WITHIN = "gap-1.5";
export const GAP_BETWEEN = "gap-x-3 gap-y-1.5";

/**
 * A HEADING OVER A LIST'S ROWS (0.19.0): 8px above its first row, so the row's highlight never
 * meets the words, which each heading had set for itself at 2, 4 or 8. Above it, more than below,
 * so it belongs to its own list: "first" opens a page, "next" follows another list, "disc" parts
 * one list's discs, "none" where the page sets it. A heading over cards has the same 8px from the
 * grid's own top.
 */
export const listHeading = (above: "first" | "next" | "disc" | "none"): string =>
  cx("microlabel px-1 pb-2", ABOVE_HEADING[above]);
const ABOVE_HEADING = { first: "pt-2", next: "pt-5", disc: "pt-4", none: "" };
/** Over a grid of cards, whose own top is the 8px. */
export const cardsHeading = (above: "first" | "next" | "none"): string =>
  cx("microlabel px-1", ABOVE_HEADING[above]);

/**
 * A CHIP ON A CARD'S PICTURE (0.13.0-rc.3, circles everywhere): the ⋯, the heart, the playing and
 * tuning status, a preset's volume and repair. Round, as the big pictures' chips are (Now
 * Playing's art, the artist page's picture), and one size, 32px, the controls' height; solid where
 * theirs are frosted, since a blur behind every card's chips costs too much on a computer without
 * graphics acceleration. Unlike the recipes below it carries its size, which is the grammar; the
 * corner and the glyph's color stay at the call site. `alert` rings it in the alert color (a
 * preset that didn't load).
 */
export const cardChip = (alert = false): string =>
  cx(
    "flex h-8 w-8 items-center justify-center rounded-full bg-panel/80 ring-1",
    alert ? "ring-alert/50" : "ring-edge",
  );

/**
 * The ringed icon/label button that sits in screen headers, settings rows and
 * side panels — 22 hand-written copies before this.
 *
 * `active` is the follow-toggle skin (auto-follow queue, follow-current preset,
 * an engaged sort): accent ring, accent fill, accent text. A chip that can't be
 * toggled never gets it.
 */
export function HeaderChip({
  active = false,
  shape = "lg",
  destructive = false,
  className,
  children,
  ...rest
}: {
  active?: boolean;
  /** `full` is for the round album-header buttons; everything else is `lg`. */
  shape?: "lg" | "full";
  /** A verb that takes something away (Delete playlist, Clear the Recent list): red on hover
   *  (0.18.0; each had hand-built this chip to say so). */
  destructive?: boolean;
  className?: string;
  children?: React.ReactNode;
} & Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  "className" | "children"
>): React.JSX.Element {
  return (
    <button
      className={cx(
        shape === "full" ? "rounded-full" : "rounded-lg",
        "ring-1 transition-all",
        active
          ? "ring-accent/50 bg-accentdim text-accent"
          : destructive
            ? "ring-edge bg-panel/70 text-dim hover:text-alert hover:ring-edge2 hover:bg-raised/70"
            : "ring-edge bg-panel/70 text-dim hover:text-ink hover:ring-edge2 hover:bg-raised/70",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

/**
 * A PAGE SCROLLER'S EDGES (0.16.0): what every screen's page scroller wears, so a row scrolled
 * past the header or the playback bar dissolves instead of being cut through its letters
 * (.fade-edges). It reaches 12px up into the padding of whatever sits above it (a header's
 * pb-4, a rail's pb-3: nothing clickable there) and pads its top past the 20px ramp, so content
 * at rest sits 4px lower than it did; the bottom pads past the 28px ramp, or clears the floating
 * selection bar while one shows; a row brought into view stops clear of both. The Library page
 * sets its own (its trail reaches into the strip); a lens scrolls its own columns, unmasked.
 * No-drag: the 12px lie over the header's drag region, which ignores what covers it, so a press on
 * a row scrolled into them would move the window.
 */
export function pageEdges(selecting = false): string {
  return cx("no-drag -mt-3 pt-5 scroll-pt-5 scroll-pb-8 fade-edges", selecting ? "pb-28" : "pb-12");
}

/**
 * What a list beside a rail or another list wears, inside a page's side padding (History, Settings,
 * Playlists): it reaches over that padding, so its scroll bar stands at the window's edge as every
 * screen's does, its rows ending where they would have. The bar's room is kept without one, so the
 * rows end in one place, short list or long, under the controls that end with them (WidthRow).
 */
export const BAR_AT_EDGE = "-mr-8 pr-8 [scrollbar-gutter:stable]";

/**
 * The h1 every screen opens with. `screen-title` is the display-font opt-out
 * (zoom 1 + a fixed line-height) that keeps every header EXACTLY the same
 * height across the seven display faces — see useDisplayFont. Because that
 * invariant is invisible from a call site, the title is a component so nobody
 * writes the h1 by hand and quietly drops the class.
 */
export function ScreenTitle({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <h1 className="font-display screen-title font-bold text-[26px] tracking-tight">{children}</h1>
  );
}

/**
 * The pill chip: search categories, the library lenses' genre/decade rails,
 * radio categories.
 *
 * Four states, each with real sites — `idle` (unselected), `active` (the accent
 * pick), `open` (a picker pill whose popover is showing) and `disabled` (the
 * search chips' third state: a category that matched nothing still renders,
 * because "we looked here and found nothing" is the answer it exists to give,
 * but it doesn't pretend to be togglable).
 *
 * COUNTS STAY AT THE CALL SITE. The two counted rails render them differently
 * on purpose — search shows pending/unknown glyphs in a tabular span, the
 * lenses show a mono tally that takes the accent with the chip — and one `count` prop
 * could only serve those by growing a discriminator that buys nothing.
 */
export function Chip({
  state = "idle",
  size = "md",
  className,
  children,
  ...rest
}: {
  state?: "idle" | "active" | "open" | "disabled";
  /** "touch": a finger's size, for a page on a tablet, 44px tall (Segmented's touch size); "mid":
   *  a section's own choices on a page, 36px (Segmented's mid). */
  size?: "md" | "mid" | "touch";
  className?: string;
  children?: React.ReactNode;
} & Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  "className" | "children"
>): React.JSX.Element {
  return (
    <button
      className={cx(
        // h-8: the toolbar height every control shares (FilterInput, HeaderChip's
        // p-2 + 16px glyph, PrimaryButton, Segmented) — a 26px pill beside a 32px
        // filter box read as a different row
        size === "touch"
          ? "inline-flex items-center rounded-full h-11 px-4 text-[14px] ring-1 transition-all"
          : size === "mid"
            ? "inline-flex items-center rounded-full h-9 px-3.5 text-[13px] ring-1 transition-all"
            : "inline-flex items-center rounded-full h-8 px-3 text-[12px] ring-1 transition-all",
        state === "disabled"
          ? "ring-edge/60 bg-panel/40 text-faint/50 cursor-default"
          : state === "active"
            ? "ring-accent/50 bg-accentdim text-accent"
            : state === "open"
              ? "ring-edge2 bg-raised text-ink"
              : "ring-edge bg-panel/70 text-dim hover:text-ink hover:ring-edge2 hover:bg-raised/70",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

/**
 * The accent call-to-action pill — the one loud button on a screen (search this
 * library, play this playlist, install this update).
 *
 * Owns colour, glow, radius and the press/disabled behaviour; the call site
 * brings its own padding, type size and layout, which is why the header CTAs
 * (`px-3.5 h-8`) and the settings-row CTAs (`px-3.5 py-1.5`) can share it.
 *
 * The art blooms on cards and the eqbars badges are NOT this — they are not
 * buttons, and they keep their own bespoke treatments.
 */
export function PrimaryButton({
  className,
  children,
  ...rest
}: {
  className?: string;
  children?: React.ReactNode;
} & Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  "className" | "children"
>): React.JSX.Element {
  return (
    <button
      className={cx(
        "rounded-lg bg-accent text-bg font-medium shadow-[0_0_14px_rgb(var(--accent-rgb)_/_0.3)]",
        "hover:brightness-110 disabled:opacity-40 disabled:shadow-none",
        // a disabled primary is INERT, not merely dim: no hover lift, no press
        // squash (Chromium keeps matching :active on a disabled button, so the
        // Tracks lens's waiting Play these still animated under a click), and
        // the arrow cursor of a native disabled control rather than the web's
        // scolding not-allowed sign
        "disabled:hover:brightness-100 motion-safe:disabled:active:scale-100 disabled:cursor-default",
        "motion-safe:active:scale-95 transition-all",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
