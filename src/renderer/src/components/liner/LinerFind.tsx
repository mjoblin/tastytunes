import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Disc3, UserRound } from "lucide-react";
import type { FoundArtist, LibraryFound } from "@shared/libraryFind";
import type { MediaNode } from "@shared/model";
import { FACT_SEP } from "@shared/model";
import { useStore, type LinerHold } from "@/store";
import { cx } from "@/lib/format";
import { artKeyOf, artSrc } from "@/lib/artSrc";
import { fromNode } from "@/lib/mediaRef";
import { useArtistPicture } from "@/lib/artistPictures";
import { touchSized } from "@/lib/onDisplayPage";
import { FilterInput } from "@/components/controls/FilterInput";
import { ArtImage } from "@/components/media/ArtImage";
import { heldLine } from "@/components/library/lenses/ArtistCards";
import { useLibraryFound } from "@/lib/libraryFound";

/**
 * FIND AN ARTIST, AN ALBUM OR A TRACK, FROM LINER NOTES (0.18.0; tracks 0.19.0): a field in the
 * screen's header, for reading about another without leaving: what is typed finds the library's
 * artists, albums and tracks (lib/libraryFound, the palette's Liner Notes
 * results' own home), a short list under the field, and a pick holds the screen on it, a step Back
 * retraces. A finger's size on a second screen, where it is the way to a track that isn't playing.
 * Nothing is asked until something is typed.
 */

const NOTHING: LibraryFound = { artists: [], albums: [], tracks: [] };

export function LinerFind({ className }: { className?: string }): React.JSX.Element {
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState(false);
  /** Return pressed on words whose answer wasn't in yet. */
  const [entered, setEntered] = useState<string | null>(null);
  const wrap = useRef<HTMLDivElement | null>(null);
  const { found, of } = useLibraryFound(typed);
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
  const pick = (hold: LinerHold): void => {
    setTyped("");
    setOpen(false);
    (document.activeElement as HTMLElement | null)?.blur();
    setLinerHold(hold);
  };
  const { artists, albums, tracks } = found ?? NOTHING;
  const first: LinerHold | null = artists[0]
    ? { artist: artists[0].name }
    : albums[0]
      ? { album: albums[0] }
      : tracks[0]
        ? { track: fromNode(tracks[0]) }
        : null;
  // Return opens the first of what the words typed find, once that is known: a second screen's
  // answer comes a moment after the letters, and what stands until then is the words before's
  const enter = useEffectEvent(() => {
    setEntered(null);
    if (first) pick(first);
  });
  useEffect(() => {
    if (entered && entered === of) enter();
  }, [entered, of]);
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
        placeholder="Find an artist, album or track"
        value={typed}
        onChange={(v) => {
          setTyped(v);
          setEntered(null);
          setOpen(true);
        }}
        onSubmit={() => setEntered(typed.trim())}
        shown={0}
        total={0}
      />
      {open && typed.trim() && (
        <div
          role="listbox"
          aria-label="Artists, albums and tracks"
          data-liner-find-results
          className={cx(
            "absolute top-full z-30 mt-2 max-h-[min(28rem,70vh)] overflow-y-auto rounded-2xl bg-panel p-1.5 shadow-xl ring-1 ring-edge",
            // a screen's the field's own width (a phone's field wraps to the left, and a list
            // hung from its right edge ran off the screen); the window's under the field's right
            touch ? "inset-x-0" : "right-0 w-80",
            // the library read in a moment says nothing of it
            found == null && "late-in",
          )}
        >
          {!first ? (
            <div className="px-3 py-2.5 text-[13px] text-dim">
              {found == null ? "Reading your library" : `Nothing in your library for “${of}”.`}
            </div>
          ) : (
            <>
              {artists.length > 0 && <Heading>Artists</Heading>}
              {artists.map((a) => (
                <ArtistResult
                  key={a.key}
                  artist={a}
                  touch={touch}
                  onPick={() => pick({ artist: a.name })}
                />
              ))}
              {albums.length > 0 && <Heading>Albums</Heading>}
              {albums.map((a) => (
                <SleeveResult
                  key={`${a.serverUdn ?? ""}|${a.id}`}
                  node={a}
                  album={a.title}
                  line={[a.artist, a.year?.slice(0, 4)]}
                  touch={touch}
                  onPick={() => pick({ album: a })}
                />
              ))}
              {tracks.length > 0 && <Heading>Tracks</Heading>}
              {tracks.map((t) => (
                <SleeveResult
                  key={`${t.serverUdn ?? ""}|${t.id}`}
                  node={t}
                  album={t.album}
                  line={[t.artist, t.album]}
                  touch={touch}
                  onPick={() => pick({ track: fromNode(t) })}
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
  artist: FoundArtist;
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
        <span className="block truncate text-[11.5px] text-faint">
          {heldLine(artist.albums, artist.tracks)}
        </span>
      </span>
    </button>
  );
}

/** An album or a track, by its sleeve: its title over what tells it apart. */
function SleeveResult({
  node,
  album,
  line,
  touch,
  onPick,
}: {
  node: MediaNode;
  /** The album whose cover stands in when the node's own picture fails. */
  album: string | null | undefined;
  line: Array<string | null | undefined>;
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
          src={artSrc(node.artUrl, 40, artKeyOf(node))}
          fallbackArt={{ artist: node.albumArtist ?? node.artist, album }}
          fallback={<Disc3 size={16} className="text-dim" />}
        />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[13.5px] text-ink">{node.title}</span>
        <span className="block truncate text-[11.5px] text-faint">
          {line.filter(Boolean).join(FACT_SEP)}
        </span>
      </span>
    </button>
  );
}
