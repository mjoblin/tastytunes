import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Disc3 } from "lucide-react";
import type { AlbumInfo, ArtistAlbum } from "@shared/model";
import { albumCoreKey } from "@shared/songNotes";
import { mbIdIn } from "@shared/mbid";
import { cx } from "@/lib/format";
import { FACT_SEP } from "@/lib/mediaFacts";
import { artSrc } from "@/lib/artSrc";
import { isTouchScreen } from "@/lib/touchScreen";
import { stepFor, useListKeys } from "@/hooks/useListKeys";
import { useWidth } from "@/hooks/useWidth";
import { ArtImage } from "@/components/media/ArtImage";
import { useAlbumKinds, useArtistAlbums } from "./ArtistRun";
import { useAlbumOpen } from "./AlbumCard";
import { LibraryMark } from "./LibraryMark";
import { comingLine } from "./releaseLine";
import { coverAt, layCovers, OPEN_PX, ROW_PX, tapGoes, walked } from "./spines";
import type { LinerSubject } from "./useLinerSubject";

/**
 * WHERE THE ALBUM SITS IN THE ARTIST'S RUN (0.18.0, the Album tab; it replaced the albums before
 * and after it): the artist's albums as the Artist tab's shelf lists them, oldest first and of the
 * kinds chosen there (this album's own kind always), as a row of covers, this one open with the
 * accent line under it. A click opens another as the shelf's do (useAlbumOpen: one in the library
 * or not, its page held). Nothing until the albums are in, and nothing when this album isn't among
 * them (an EP, a single).
 */
export function AlbumRun({
  subject,
  info,
  copy,
}: {
  subject: LinerSubject;
  /** The album's notes: its release group (their MusicBrainz link) finds it in the run; null for an
   *  album the library doesn't have and no one has written about (its held group finds it). */
  info: AlbumInfo | null;
  /** The library's copy shown, which the run may name as its own. */
  copy: { serverUdn: string | null; id: string } | null;
}): React.JSX.Element | null {
  const albums = useArtistAlbums(subject, subject.artist);
  const { shown } = useAlbumKinds(albums);
  // a cover opens its album's page (useAlbumOpen), in the library or not
  const openAlbum = useAlbumOpen(subject.artist, subject.artistId ?? null);
  // a compilation's artist is everyone on it: no run of theirs to place it in
  if (subject.compilation || !albums?.length) return null;
  const here = thisOne(albums, info, copy, subject.group ?? null);
  if (!here) return null;
  const list = albums.filter((a) => a.id === here.id || shown.includes(a.kind));
  if (list.length < 2) return null;
  return (
    <section className="liner-arrives flex flex-col gap-2 pt-3" data-liner-album-run={list.length}>
      {/* the same albums the Artist tab heads Discography, this one marked among them */}
      <div className="microlabel text-dim">Discography</div>
      <CoverRow list={list} here={list.indexOf(here)} onOpen={openAlbum} />
    </section>
  );
}

/** How far a finger slides before it is flipping through the row, not tapping. */
const SLIDE_PX = 8;
/** The years at the row's ends, where the row is long enough to hold them beside the words. */
const YEARS_FROM_PX = 440;

/**
 * THE ROW (0.18.0-rc.5; its layout is spines.ts): whole covers while they fit, and past that the
 * others narrow to spines beside the open one, so fifty albums still read as a shelf of records.
 * One cover is open, this album's until the row is flipped through: a mouse opens what it points
 * at and keeps it under itself as it moves on, a finger sliding along does the same, and the
 * keyboard's arrows step (useListKeys: one Tab stop). A click opens the open cover's album; a tap
 * opens a whole cover's, and flips to a spine. The words and the row's own place in the run stand
 * under the open cover.
 *
 * ON A TOUCH SCREEN the row says how it is used, whole covers and spines alike, since nothing opens
 * on its own as a finger nears: a handle on a track under the covers, sliding as the row does, so a
 * finger there hides no cover; the words over them, clear of the hand; and once another album is
 * open the words are the button that goes to it. The slide is the row's own (data-own-slide: a second screen's swipe, back and
 * forward, never begins on it, display/sheetSwipe).
 */
function CoverRow({
  list,
  here,
  onOpen,
}: {
  list: readonly ArtistAlbum[];
  /** This album's place in the list. */
  here: number;
  onOpen: (album: ArtistAlbum) => void;
}): React.JSX.Element {
  const [box, width] = useWidth();
  // the cover flipped to, for as long as the row is about this album, and the pointer on it
  const [flipped, setFlipped] = useState<{ to: string; from: string; under: number } | null>(null);
  /** Where a pointer first pointed: the row is walked from there (spines walked). */
  const anchor = useRef<{ x: number; i: number } | null>(null);
  /** Where the pointer was last. */
  const last = useRef(0);
  /** What a press began on, for the click it may end in: a mouse's opens the open cover, a finger's
   *  the cover it was on, if it `opens` (tapGoes, SLIDE_PX). */
  const press = useRef<"mouse" | { i: number | null; x: number; opens: boolean } | null>(null);
  const keys = useListKeys({
    count: list.length,
    step: (key, at) =>
      key === "ArrowUp" || key === "ArrowDown" ? null : stepFor(key, at, list.length, list.length),
    onEnter: (i) => open(i),
    initial: () => at,
  });
  const { active, setCurrent } = keys;
  // each time the keyboard comes to the row it begins at the open cover
  useEffect(() => {
    if (!active) setCurrent(-1);
  }, [active, setCurrent]);
  // a click or Enter went to another album and the row is about that one now: its place is taken
  // again for the keys and the pointer still here, the open cover kept under it, since the row may
  // have lost the album it was about (one of a kind not shown)
  const about = list[here].id;
  const placed = useRef({ here, active });
  placed.current = { here, active };
  /** A cover here was opened, so the album the row is about next is that one. */
  const went = useRef(false);
  useLayoutEffect(() => {
    const { here: i, active: keyed } = placed.current;
    if (keyed) setCurrent(i);
    const opened = went.current;
    went.current = false;
    // the music moved on to another album under a mouse left resting here: nothing it pointed at
    if (!opened) anchor.current = null;
    if (!anchor.current) return;
    anchor.current = { x: last.current, i };
    setFlipped({ to: about, from: about, under: last.current });
  }, [about, setCurrent]);

  const byPointer = flipped?.from === about ? flipped : null;
  const found = byPointer ? list.findIndex((a) => a.id === byPointer.to) : -1;
  const keyed = active && list[keys.current] ? keys.current : -1;
  const at = keyed >= 0 ? keyed : found >= 0 ? found : here;
  const laid = layCovers(
    list.length,
    width,
    at,
    !active && found >= 0 ? (byPointer?.under ?? null) : null,
  );

  const open = (i: number): void => {
    if (i === here || !list[i]) return;
    went.current = true;
    onOpen(list[i]);
  };
  const leave = (): void => {
    anchor.current = null;
    setFlipped(null);
  };
  /** The pointer's place along the row, and the cover drawn under it. */
  const pointed = (e: React.PointerEvent): { x: number; i: number | null } => {
    const row = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - row.left) / row.width) * laid.extent, i: coverOf(e) };
  };
  const follow = (e: React.PointerEvent): void => {
    const p = pointed(e);
    last.current = p.x;
    // a finger's moves all name what it first touched, a cover or the handle's track under them, so
    // its place says which cover it is on
    const on = e.pointerType === "mouse" ? p.i : coverAt(laid, p.x);
    // the room over the spines belongs to no album: a mouse flips the row from its first cover
    if (on != null) anchor.current ??= { x: p.x, i: on };
    const to = laid.whole ? on : anchor.current && walked(anchor.current, p.x, list.length, width);
    if (to == null) return;
    const c = laid.covers[to];
    if (to === at && p.x >= c.x && p.x <= c.x + c.w) return;
    if (active) setCurrent(to);
    setFlipped({ to: list[to].id, from: about, under: p.x });
  };

  const focus = list[at];
  const noun = list.every((a) => a.kind === "studio") ? "studio albums" : "albums";
  const when = focus.coming ? comingLine(focus.coming) : focus.year;
  const facts =
    at === here
      ? [when, `${ordinal(at + 1)} of ${list.length} ${noun}`]
      : focus.coming
        ? [when]
        : [when, focus.copy ? "In your library" : "Not found in your library"];
  const [first, final] = [list[0].year, list[list.length - 1].year];
  const years = laid.extent >= YEARS_FROM_PX && first != null && final != null && first !== final;
  const place = laid.covers[at];
  const along = laid.extent > 0 ? (place.x + place.w / 2) / laid.extent : 0;
  const handled = isTouchScreen();
  const words = (
    <>
      <span className="text-ink">{focus.title}</span>
      {facts.map((f) => (f ? `${FACT_SEP}${f}` : ""))}
    </>
  );
  const line = (
    <div
      className={cx(
        "flex w-fit max-w-full text-dim whitespace-nowrap",
        handled ? "h-11 mb-2 items-center text-[14px]" : "mt-2 items-baseline text-[12px]",
      )}
      style={{ minWidth: laid.extent }}
    >
      {years && <Year>{first}</Year>}
      <span aria-hidden className={GLIDE} style={{ flex: `${along} 0 ${years ? 10 : 0}px` }} />
      {handled && at !== here ? (
        <button
          type="button"
          onClick={() => open(at)}
          className="flex h-11 min-w-0 items-center gap-1.5 rounded-full bg-panel/70 pl-4 pr-3 ring-1 ring-edge2 [-webkit-tap-highlight-color:transparent] motion-safe:active:scale-[0.97]"
          data-liner-album-run-go
        >
          <span className="min-w-0 truncate" data-liner-album-run-words>
            {words}
          </span>
          <ChevronRight size={16} className="shrink-0 text-accent" />
        </button>
      ) : (
        <span className="min-w-0 truncate" data-liner-album-run-words>
          {words}
        </span>
      )}
      <span aria-hidden className={GLIDE} style={{ flex: `${1 - along} 0 ${years ? 10 : 0}px` }} />
      {years && <Year>{final}</Year>}
    </div>
  );
  return (
    <div ref={box}>
      {/* drawn once the row's width is known, so the covers never glide into their places */}
      {Number.isFinite(width) && (
        <>
          {handled && line}
          <div
            data-own-slide
            className={cx(
              "relative touch-pan-y select-none [-webkit-touch-callout:none]",
              at === here ? "cursor-default" : "cursor-pointer",
            )}
            style={{ width: laid.extent }}
            onPointerMove={(e) => {
              if (e.pointerType === "mouse") return follow(e);
              const p = press.current;
              if (!p || p === "mouse") return;
              if (p.opens && Math.abs(e.clientX - p.x) < SLIDE_PX) return;
              p.opens = false;
              follow(e);
            }}
            onPointerDown={(e) => {
              if (e.pointerType === "mouse") {
                press.current = "mouse";
                return follow(e);
              }
              const { i } = pointed(e);
              anchor.current = null;
              // a finger on a cover its tap goes to leaves the row still, so the tap lands on it
              const opens = tapGoes(laid.whole, i, at);
              press.current = { i, x: e.clientX, opens };
              if (!opens) follow(e);
            }}
            // a finger lifted points nowhere: its place kept, the row about the next album drew that
            // one's cover open under a finger long gone, the covers beside it stretched
            onPointerUp={(e) => {
              if (e.pointerType !== "mouse") anchor.current = null;
            }}
            onPointerLeave={(e) => e.pointerType === "mouse" && leave()}
            onPointerCancel={() => {
              press.current = null;
              leave();
            }}
            onClick={(e) => {
              const p = press.current;
              press.current = null;
              if ((e.target as Element).closest("[data-liner-album-run-track]")) return;
              // pressed by no pointer (a screen reader's click): the cover it names
              if (!p) return open(coverOf(e) ?? at);
              if (p === "mouse") return open(at);
              if (p.opens && p.i != null) open(p.i);
            }}
          >
            <ol
              {...keys.container}
              aria-label="Discography"
              className="relative outline-none"
              style={{ height: ROW_PX + LINE_ROOM_PX }}
            >
              {list.map((a, i) => (
                <Cover
                  key={a.id}
                  album={a}
                  box={laid.covers[i]}
                  item={keys.item(i)}
                  open={i === at}
                  mine={i === here}
                />
              ))}
            </ol>
            {handled && <Handle x={place.x + place.w / 2} />}
          </div>
          {!handled && line}
        </>
      )}
    </div>
  );
}

/** The place in the list of the cover an event is on. */
function coverOf(e: React.SyntheticEvent): number | null {
  const cover = (e.target as Element).closest("[data-list-item]");
  return cover ? Number(cover.getAttribute("data-list-item")) : null;
}

/** Under the covers' feet, for the accent line. */
const LINE_ROOM_PX = 5;
const GLIDE = "motion-safe:transition-[flex-grow] duration-150 ease-out";

function Year({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <span className="font-mono text-[10.5px] text-faint tabular-nums">{children}</span>;
}

/** What a finger takes hold of under the covers: a handle under the open cover, on a track as long as
 *  the row, a finger's 44 px tall. */
function Handle({ x }: { x: number }): React.JSX.Element {
  return (
    <div aria-hidden className="relative h-11" data-liner-album-run-track>
      <span className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-veil2 ring-1 ring-edge2" />
      <span
        className="absolute top-1/2 flex h-8 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center gap-1 rounded-full bg-raised text-ink shadow-lg ring-1 ring-edge2 motion-safe:transition-[left] duration-150 ease-out"
        style={{ left: x }}
      >
        <ChevronLeft size={16} />
        <ChevronRight size={16} />
      </span>
    </div>
  );
}

/** How wide a cover stands before it has room for the library mark: a whole one, and the open one
 *  among spines, never a spine. */
const MARKED_FROM_PX = 44;

/** One cover in the row, at the place and the size laid for it, with the library mark where it has
 *  room for one. */
function Cover({
  album: a,
  box,
  item,
  open,
  mine,
}: {
  album: ArtistAlbum;
  box: { x: number; w: number; h: number };
  item: ReturnType<ReturnType<typeof useListKeys>["item"]>;
  open: boolean;
  mine: boolean;
}): React.JSX.Element {
  const spine = box.w < 12;
  return (
    <li
      {...item}
      aria-label={`${a.title}${a.coming ? `, ${comingLine(a.coming)}` : a.year ? `, ${a.year}` : ""}${mine ? ", this album" : a.copy ? ", in your library" : a.coming ? "" : ", not in your library"}`}
      className={cx(
        "absolute motion-safe:transition-[left,width,height] duration-150 ease-out",
        spine ? "rounded-[2px]" : "rounded-[4px]",
        open && "z-10",
      )}
      style={{ left: box.x, width: box.w, height: box.h, bottom: LINE_ROOM_PX }}
      data-liner-album-run-album={a.title}
      data-open={open || undefined}
      data-this={mine || undefined}
    >
      <span
        className={cx(
          "relative block h-full w-full overflow-hidden ring-1 bg-raised",
          spine ? "rounded-[2px] ring-edge" : "rounded-[4px] ring-edge2",
          open && "page-lift-small",
        )}
      >
        <ArtImage
          src={artSrc(a.cover, OPEN_PX)}
          lazy
          standIn
          className="w-full h-full object-cover"
          fallback={
            <span className="w-full h-full grid place-items-center">
              <Disc3 size={14} strokeWidth={1} className="text-faint" />
            </span>
          }
        />
        {a.copy && box.w >= MARKED_FROM_PX && <LibraryMark />}
      </span>
      {mine && (
        <span
          aria-hidden
          className="absolute inset-x-0 -bottom-[5px] h-[2px] rounded-full bg-accent"
        />
      )}
    </li>
  );
}

/** This album in the run: by its release group, else the library copy the run names, else its
 *  title as the run spells it: the one album of that title, or of several the one of its year, and
 *  none when neither tells (the first of Weezer's "Weezer" was marked whichever was playing). Which
 *  album is playing asks it too (playingAlbum), with no notes of the album, by the title and the
 *  year the copy playing has. */
export function thisOne(
  albums: readonly ArtistAlbum[],
  info: AlbumInfo | null,
  copy: { serverUdn: string | null; id: string } | null,
  /** The release group of an album held that the library doesn't have. */
  held: string | null,
  title: string | null = info?.title ?? null,
  year: string | null = info?.year ?? null,
): ArtistAlbum | null {
  const titled = title ? albums.filter((a) => albumCoreKey(a.title) === albumCoreKey(title)) : [];
  const dated = titled.filter((a) => year != null && String(a.year) === year.slice(0, 4));
  const group = held ?? mbIdIn(info?.musicbrainzUrl, "release-group");
  return (
    (group ? albums.find((a) => a.id === group) : undefined) ??
    (copy
      ? albums.find((a) => a.copy?.id === copy.id && a.copy.serverUdn === copy.serverUdn)
      : undefined) ??
    (titled.length === 1 ? titled[0] : dated.length === 1 ? dated[0] : null)
  );
}

/** 1st, 2nd, 3rd, 4th, 11th, 21st. */
function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const end = teen ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${end}`;
}
