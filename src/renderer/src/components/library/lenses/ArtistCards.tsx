import { Fragment, useEffect, useMemo, useRef } from "react";
import type { MediaNode } from "@shared/model";
import { ContainerCard } from "@/components/library/LibraryCards";
import { type LensActions } from "./lensShared";
import { type LensArtist } from "./useLensIndex";
import { CARD_GRID_SCROLLER, useCardGrid, WINDOW_CARDS_ABOVE } from "./useCardGrid";
import { SortBreak } from "./SortBreak";
import { cardRows, stepInRows } from "./cardRows";
import { letterAlong, litMark, railMarks } from "./railMarks";
import { ListKeysContext, useListKeys } from "@/hooks/useListKeys";
import { useHeight } from "@/hooks/useWidth";
import { keyedEvent } from "@/lib/menuAt";
import { cx } from "@/lib/format";

// The Artists lens as cards (0.13.0 round 12: only the Albums lens offered rows or cards, and
// the three lenses read better alike). The cards are the Albums lens's own (ContainerCard: an
// artist container takes main's picture, the portrait crop, the ⋯ and no Play) in the Albums
// lens's grid (useCardGrid), with the line the artist's row says under the name. A click opens
// the artist's page. The Library's one Rows or Cards choice decides the view, as it does for
// Albums and an artist's page.

/**
 * A lens artist is content identity, not a node: the ⋯ / right-click menu and Info want one, so
 * it is synthesized: the entity's server (or the first album's/track's) is what Info sums their
 * page from.
 */
export function lensArtistNode(a: LensArtist): MediaNode {
  const from = a.albums[0] ?? a.tracks[0];
  return {
    id: `lens-artist:${a.key}`,
    parentId: null,
    title: a.name,
    upnpClass: "object.container.person.musicArtist",
    isContainer: true,
    artUrl: a.artUrl,
    artist: null,
    album: null,
    year: null,
    trackNumber: null,
    durationSecs: null,
    ...(from?.serverUdn ? { serverUdn: from.serverUdn, serverName: from.serverName } : {}),
  };
}

/** What an artist's row and card say under the name: their albums, else their tracks. */
export const artistLine = (a: LensArtist): string =>
  a.albums.length > 0
    ? `${a.albums.length} album${a.albums.length === 1 ? "" : "s"}`
    : `${a.tracks.length} track${a.tracks.length === 1 ? "" : "s"}`;

/** A finger's rail gives each mark this much room at the least (an 11px letter and its air). */
const RAIL_MARK_PX = 16;

/** The A-Z rail: fast travel through a long list in name order (the rows' column, the cards). */
export function AzRail({
  letters,
  onJump,
  className,
  quiet = false,
  touch = false,
  current = null,
}: {
  letters: readonly string[];
  onJump(letter: string): void;
  className?: string;
  /** The letters show only while the caller's group/az is hovered or a letter has the keyboard
   *  (the Artists columns, 0.16.0: an always-on rail floated between the columns). */
  quiet?: boolean;
  /** A finger's rail (a second screen's Library, 0.18.0): taller letters spread down the rail,
   *  and a finger sliding along it jumps to each letter it passes, as a phone's own lists do. */
  touch?: boolean;
  /** The letter the list's top is at, lit as it scrolls (a second screen's Library). */
  current?: string | null;
}): React.JSX.Element {
  const last = useRef<string | null>(null);
  // a finger's rail measures its room: short (a phone on its side), it shows the marks that fit
  // (railMarks: the first and last letters, dots between), and a finger is read along the whole
  // alphabet, so every letter stays in reach
  const [measure, room] = useHeight();
  const marks = touch
    ? railMarks(letters, Math.floor(room / RAIL_MARK_PX))
    : letters.map((letter) => ({ letter, dot: false }));
  const collapsed = marks.length < letters.length;
  const lit = collapsed ? litMark(marks, letters, current) : -1;
  const under = (e: React.PointerEvent<HTMLDivElement>): void => {
    let l: string | undefined;
    if (collapsed) {
      const first = e.currentTarget.firstElementChild?.getBoundingClientRect();
      const end = e.currentTarget.lastElementChild?.getBoundingClientRect();
      if (first && end && end.bottom > first.top)
        l = letterAlong(letters, (e.clientY - first.top) / (end.bottom - first.top));
    } else
      l = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-az-letter]")
        ?.dataset.azLetter;
    if (l && l !== last.current) {
      last.current = l;
      onJump(l);
    }
  };
  return (
    <div
      ref={touch ? measure : undefined}
      data-az-rail
      data-az-collapsed={collapsed || undefined}
      className={cx(
        className ?? "shrink-0 flex flex-col items-center justify-center gap-px pl-0.5 select-none",
        quiet && "group",
        touch && "touch-none",
      )}
      {...(touch && {
        onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
          // the rail keeps the finger as it slides off a letter, so every letter passed answers
          e.currentTarget.setPointerCapture(e.pointerId);
          last.current = null;
          under(e);
        },
        onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) under(e);
        },
      })}
    >
      {marks.map(({ letter: l, dot }, i) => {
        // the letter the grid is at; on a short rail the mark before it lit, showing that letter
        const on = collapsed ? i === lit : l === current;
        return (
          <button
            key={`${l}|${i}`}
            type="button"
            data-az-letter={l}
            data-az-current={on || undefined}
            aria-label={dot ? l : undefined}
            // the keys' way too; after a finger's press it lands where the press already did
            onClick={() => onJump(l)}
            className={cx(
              touch
                ? cx(
                    "min-h-0 max-h-7 flex-1 basis-0 w-7 rounded-full text-[11px] [-webkit-tap-highlight-color:transparent] transition-colors duration-150",
                    // the letter the grid is at, a filled disc: in the accent's ink alone it was
                    // hard to find across the room
                    on ? "bg-accent font-bold text-bg" : "font-medium text-faint",
                  )
                : "px-1 text-[10px] leading-[13px] font-medium text-faint hover:text-accent",
              quiet
                ? "opacity-0 group-hover/az:opacity-100 group-kbd:opacity-100 transition-[color,opacity] duration-200"
                : "transition-colors",
            )}
          >
            {on && collapsed ? current : dot ? "•" : l}
          </button>
        );
      })}
    </div>
  );
}

/** How far below the grid's top a revealed card lands: a little of the row above in view. */
const REVEAL_PAD = 48;
/** The rail's room at the grid's right edge, inside the scroller's padding. */
const RAIL_ROOM = 24;
/** The page's own side padding, which the scroller spans so a card's hover glow keeps it. */
const PAGE_PAD = 32;

export function ArtistCards({
  artists,
  actions,
  playingKey,
  cardSize,
  cardGap,
  fillRows,
  onOpenArtistPage,
  letterStarts,
  scrollTop,
  onScrolled,
  reveal,
  onRevealed,
  breakAt = null,
}: {
  /** In the lens's order, filtered. */
  artists: readonly LensArtist[];
  /** Where Recently added's known part ends (lenses/SortBreak): a heading before the rest. */
  breakAt?: number | null;
  actions: LensActions;
  playingKey: string | null;
  cardSize: number;
  cardGap: number;
  fillRows: boolean;
  onOpenArtistPage?(name: string): void;
  /** Each letter's first artist, in name order; null hides the rail (another order). */
  letterStarts: ReadonlyMap<string, number> | null;
  /** The grid's spot when the lens was last left, and its record as it scrolls. */
  scrollTop: number;
  onScrolled(top: number): void;
  /** An artist asked for (the artist page's Artists crumb, a landing by link): their card is
   *  brought into view in place of the remembered spot, as the columns reveal the row. */
  reveal: string | null;
  onRevealed(): void;
}): React.JSX.Element {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const windowed = artists.length > WINDOW_CARDS_ABOVE;
  const revealAt = reveal ? artists.findIndex((a) => a.key === reveal) : -1;
  const { bodyRef, width, cols, win, gridColumns, rowStart, rowEnd, rowOf, headedRow } =
    useCardGrid({
      scrollRef,
      count: artists.length,
      breakAt,
      cardSize,
      cardGap,
      fillRows,
      windowed,
      rowSelector: "[data-artist-cards-row]",
      restoreTop: revealAt >= 0 ? 0 : scrollTop,
    });
  // the asked-for card lands a little below the grid's top once the grid can place it (its
  // columns measured), and the ask is consumed when applied; the geometry is read at that
  // moment (through `at`), never a reason to land again
  const placed = width > 0;
  const at = useRef({ windowed, win, rowOf, onRevealed });
  at.current = { windowed, win, rowOf, onRevealed };
  useEffect(() => {
    if (revealAt < 0 || !placed) return;
    const raf = requestAnimationFrame(() => {
      const sc = scrollRef.current;
      if (!sc) return;
      const g = at.current;
      const top = g.windowed
        ? g.win.offsetOf(g.rowOf(revealAt))
        : (sc.querySelectorAll<HTMLElement>("[data-library-card]")[revealAt]?.offsetTop ?? 0);
      sc.scrollTo({ top: Math.max(0, top - REVEAL_PAD) });
      g.onRevealed();
    });
    return () => cancelAnimationFrame(raf);
  }, [revealAt, placed]);
  // FROM THE KEYBOARD (0.14.0): the cards' four arrows; Enter is a card's click
  // (the artist's page), "." its More menu
  // with Recently added's break the rows aren't all full: the arrows step by the grid's own rows
  const rowsOfGrid = useMemo(
    () => cardRows(artists.length, cols, breakAt),
    [artists.length, cols, breakAt],
  );
  const keys = useListKeys({
    count: artists.length,
    columns: cols,
    step:
      rowsOfGrid.headedRow != null
        ? (key, at) => stepInRows(key, at, artists.length, rowsOfGrid)
        : undefined,
    onEnter: (i) => {
      const a = artists[i];
      if (a) onOpenArtistPage?.(a.name);
    },
    onMenu: (i, el) => {
      const a = artists[i];
      if (a) actions.openMenu(lensArtistNode(a), keyedEvent(el));
    },
    reveal: (i) => {
      if (windowed && scrollRef.current) scrollRef.current.scrollTop = win.offsetOf(rowOf(i));
    },
  });
  const card = (a: LensArtist, i: number): React.JSX.Element => (
    <ContainerCard
      key={a.key}
      item={keys.item(i)}
      node={lensArtistNode(a)}
      playing={a.key === playingKey}
      menuOpen={actions.menuNodeId === `lens-artist:${a.key}`}
      subtitle={artistLine(a)}
      onEnter={() => onOpenArtistPage?.(a.name)}
      onPlay={() => {}}
      onMenu={(e) => actions.openMenu(lensArtistNode(a), e)}
    />
  );
  /** A letter's first artist at the grid's top: its row's place, measured or estimated. */
  const jump = (letter: string): void => {
    const at = letterStarts?.get(letter);
    const sc = scrollRef.current;
    if (at == null || !sc) return;
    if (windowed) {
      sc.scrollTo({ top: win.offsetOf(rowOf(at)) });
      return;
    }
    const el = sc.querySelectorAll<HTMLElement>("[data-library-card]")[at];
    if (el) sc.scrollTo({ top: Math.max(0, el.offsetTop - 8) });
  };
  return (
    <div className="relative min-h-0 flex-1">
      <div
        {...keys.container}
        ref={(el) => {
          scrollRef.current = el;
          keys.container.ref(el);
        }}
        aria-label="Artists"
        data-lens-artist-cards
        onScroll={(e) => onScrolled(e.currentTarget.scrollTop)}
        className="h-full overflow-y-auto pb-2"
        style={{
          ...CARD_GRID_SCROLLER,
          marginInline: -PAGE_PAD,
          paddingLeft: PAGE_PAD,
          paddingRight: PAGE_PAD + (letterStarts ? RAIL_ROOM : 0),
        }}
      >
        <ListKeysContext.Provider value={true}>
          <div ref={bodyRef}>
            {artists.length === 0 ? (
              <div className="text-[15px] text-faint pt-4 px-1">Nothing matches that filter.</div>
            ) : windowed && width === 0 ? null : windowed ? (
              // the Albums lens's windowed rows: 8 px above the first, room for a hovered card's
              // growth and ring under the scroller's top edge
              <div style={{ paddingTop: 8, overflowAnchor: "none" }}>
                {win.padTop > 0 && <div style={{ height: win.padTop }} />}
                {Array.from({ length: win.last - win.first + 1 }, (_, i) => win.first + i).map(
                  (r) => {
                    const grid: React.CSSProperties = {
                      display: "grid",
                      gridTemplateColumns: gridColumns(cols),
                      gap: cardGap,
                    };
                    const cells = artists
                      .slice(rowStart(r), rowEnd(r))
                      .map((a, j) => card(a, rowStart(r) + j));
                    // the row a break heads: its heading above its cards, one taller kind
                    return r === headedRow ? (
                      <div
                        key={r}
                        data-artist-cards-row
                        data-win-kind="headed"
                        style={{ marginBottom: cardGap }}
                      >
                        <SortBreak of="artists" />
                        <div style={grid}>{cells}</div>
                      </div>
                    ) : (
                      <div key={r} data-artist-cards-row style={{ ...grid, marginBottom: cardGap }}>
                        {cells}
                      </div>
                    );
                  },
                )}
                {win.padBottom > 0 && <div style={{ height: win.padBottom }} />}
              </div>
            ) : (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: gridColumns("auto-fill"),
                  gap: cardGap,
                  paddingTop: 8,
                }}
              >
                {/* a heading where a break falls, across the grid's columns */}
                {artists.map((a, i) =>
                  i === breakAt ? (
                    <Fragment key={`break|${a.key}`}>
                      <SortBreak of="artists" style={{ gridColumn: "1 / -1" }} />
                      {card(a, i)}
                    </Fragment>
                  ) : (
                    card(a, i)
                  ),
                )}
              </div>
            )}
          </div>
        </ListKeysContext.Provider>
      </div>
      {letterStarts && (
        // over the scroller's right padding, clear of its scrollbar, so it stays as the grid
        // scrolls
        <AzRail
          letters={[...letterStarts.keys()]}
          onJump={jump}
          className="absolute top-0 bottom-0 right-0 flex flex-col items-center justify-center gap-px select-none"
        />
      )}
    </div>
  );
}
