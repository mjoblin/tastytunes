import { useEffect, useMemo, useRef, useState } from "react";
import { Disc3, UserRound } from "lucide-react";
import type { MediaIndexPools, MediaNode } from "@shared/model";
import { FACT_SEP } from "@shared/model";
import { useStore } from "@/store";
import { cx } from "@/lib/format";
import { artKeyOf, artSrc } from "@/lib/artSrc";
import { useArtistPicture } from "@/lib/artistPictures";
import { touchSized } from "@/lib/onDisplayPage";
import { useIndexPools } from "@/hooks/useIndexPools";
import { FilterInput } from "@/components/controls/FilterInput";
import { ArtImage } from "@/components/media/ArtImage";
import { useLensIndex, type LensArtist } from "@/components/library/lenses/useLensIndex";
import { findInLibrary } from "@/components/library/lenses/libraryFind";
import { artistLine } from "@/components/library/lenses/ArtistCards";

/**
 * FIND AN ARTIST OR AN ALBUM, FROM LINER NOTES (0.18.0): a field in the screen's header, for
 * reading about another artist without leaving: what is typed finds the library's artists and
 * albums (components/library/lenses/libraryFind, the palette's Liner Notes results' own home), a
 * short list under the field, and a pick holds the screen on it, a step Back retraces. A finger's
 * size on a second screen. The index is read only once something is typed.
 */

const NO_POOLS: MediaIndexPools[] = [];

export function LinerFind({ className }: { className?: string }): React.JSX.Element {
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement | null>(null);
  const pools = useIndexPools(typed.trim().length > 0);
  const index = useLensIndex(pools ?? NO_POOLS);
  const found = useMemo(() => findInLibrary(index, typed), [index, typed]);
  const setLinerHold = useStore((s) => s.setLinerHold);
  const touch = touchSized();
  // a press outside closes the list (the field keeps what was typed)
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent): void => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [open]);
  const pick = (hold: { artist: string } | { album: MediaNode }): void => {
    setTyped("");
    setOpen(false);
    (document.activeElement as HTMLElement | null)?.blur();
    setLinerHold(hold);
  };
  const first = found.artists[0]
    ? { artist: found.artists[0].name }
    : found.albums[0]
      ? { album: found.albums[0] }
      : null;
  const any = found.artists.length + found.albums.length > 0;
  return (
    <div
      ref={wrap}
      className={cx("relative min-w-0", className)}
      data-liner-find
      onFocus={() => setOpen(true)}
      // FROM THE KEYBOARD TOO: Escape and moving on past the list close it (only a press elsewhere
      // had). Escape in the field hands the keyboard back as in every filter (FilterInput, which
      // stops the key there), so it is heard on its way down; on a result it is the list's alone
      onKeyDownCapture={(e) => {
        if (e.key !== "Escape" || !open) return;
        setOpen(false);
        if (!(e.target instanceof HTMLInputElement)) e.stopPropagation();
      }}
      // focus gone to nowhere is a press (Safari gives a pressed button none): `away` decides it
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <FilterInput
        size={touch ? "touch" : "md"}
        fill
        counted={false}
        placeholder="Find an artist or album"
        value={typed}
        onChange={(v) => {
          setTyped(v);
          setOpen(true);
        }}
        onSubmit={() => first && pick(first)}
        shown={0}
        total={0}
      />
      {open && typed.trim() && (
        <div
          role="listbox"
          aria-label="Artists and albums"
          data-liner-find-results
          className={cx(
            "absolute top-full z-30 mt-2 max-h-[min(28rem,70vh)] overflow-y-auto rounded-2xl bg-panel p-1.5 shadow-xl ring-1 ring-edge",
            // a screen's the field's own width (a phone's field wraps to the left, and a list
            // hung from its right edge ran off the screen); the window's under the field's right
            touch ? "inset-x-0" : "right-0 w-80",
          )}
        >
          {!any ? (
            <div className="px-3 py-2.5 text-[13px] text-dim">
              {pools == null ? "Reading your library" : `Nothing in your library for “${typed}”.`}
            </div>
          ) : (
            <>
              {found.artists.length > 0 && <Heading>Artists</Heading>}
              {found.artists.map((a) => (
                <ArtistResult
                  key={a.key}
                  artist={a}
                  touch={touch}
                  onPick={() => pick({ artist: a.name })}
                />
              ))}
              {found.albums.length > 0 && <Heading>Albums</Heading>}
              {found.albums.map((a) => (
                <AlbumResult
                  key={`${a.serverUdn ?? ""}|${a.id}`}
                  album={a}
                  touch={touch}
                  onPick={() => pick({ album: a })}
                />
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Heading({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <div className="microlabel px-2.5 pb-1 pt-2 text-dim first:pt-1">{children}</div>;
}

const ROW = (touch: boolean): string =>
  cx(
    "flex w-full items-center gap-3 rounded-xl px-2 text-left hover:bg-veil2 [-webkit-tap-highlight-color:transparent]",
    touch ? "h-14" : "h-11",
  );

function ArtistResult({
  artist,
  touch,
  onPick,
}: {
  artist: LensArtist;
  touch: boolean;
  onPick(): void;
}): React.JSX.Element {
  const picture = useArtistPicture(artist.name) ?? artist.artUrl;
  return (
    <button
      type="button"
      role="option"
      aria-selected={false}
      onClick={onPick}
      className={ROW(touch)}
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full bg-veil ring-1 ring-edge">
        <ArtImage
          src={artSrc(picture, 40)}
          portraitTop
          fallback={<UserRound size={16} className="text-dim" />}
        />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[13.5px] text-ink">{artist.name}</span>
        <span className="block truncate text-[11.5px] text-faint">{artistLine(artist)}</span>
      </span>
    </button>
  );
}

function AlbumResult({
  album,
  touch,
  onPick,
}: {
  album: MediaNode;
  touch: boolean;
  onPick(): void;
}): React.JSX.Element {
  return (
    <button
      type="button"
      role="option"
      aria-selected={false}
      onClick={onPick}
      className={ROW(touch)}
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-md bg-veil ring-1 ring-edge">
        <ArtImage
          src={artSrc(album.artUrl, 40, artKeyOf(album))}
          fallbackArt={{ artist: album.albumArtist ?? album.artist, album: album.title }}
          fallback={<Disc3 size={16} className="text-dim" />}
        />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[13.5px] text-ink">{album.title}</span>
        <span className="block truncate text-[11.5px] text-faint">
          {[album.artist, album.year?.slice(0, 4)].filter(Boolean).join(FACT_SEP)}
        </span>
      </span>
    </button>
  );
}
