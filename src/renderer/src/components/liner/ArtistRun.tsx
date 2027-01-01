import { Fragment, useMemo } from "react";
import { Disc3 } from "lucide-react";
import { DISCOGRAPHY_MAX, type AlbumKind, type ArtistAlbum } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { cx } from "@/lib/format";
import { artSrc } from "@/lib/artSrc";
import { ArtImage } from "@/components/media/ArtImage";
import { Chip } from "@/components/chrome/Chrome";
import { Segmented } from "@/components/controls/Segmented";
import { UnansweredNote } from "@/components/notes/NotesText";
import { touchSized } from "@/lib/onDisplayPage";
import type { LinerSubject } from "./useLinerSubject";
import { useSettledAnswer, type SettledAnswer } from "./useSettledAsk";
import { Asking, AskingLine } from "./Arriving";
import { useAlbumOpen } from "./AlbumCard";
import { InLibrary } from "./LibraryMark";
import { comingLine } from "./releaseLine";
import { splitByLibrary, useLibrarySide, type LibrarySide } from "./librarySide";

/**
 * WHAT YOU HAVE, AND WHAT YOU'RE MISSING (0.18.0, Liner Notes step 4; a shelf of covers since the
 * discography calls), under the artist's notes: their albums as MusicBrainz lists them, oldest
 * first, each with its year above its cover (for one still to come the day it is out, in the
 * accent) and its title under it (and MusicBrainz's note for a same-named one), every cover in its colors, the ones the library has saying so under their titles
 * (InLibrary), and the one playing in the Library's own gold ring. ALL, OR THE LIBRARY'S (0.20.0,
 * librarySide): a switch over the kinds, on the heading's line, where the library has some of them and not all. Kinds of
 * album are toggles with their counts (studio albums at first, the choice kept for every artist in
 * settings, and on a second screen kept by that screen, display/pageSettings), of the albums on the
 * switch's side; on the library's side they choose among yours. On the other, YOUR ALBUMS ALWAYS
 * SHOW (0.18.0-rc.2): the kinds choose which missing albums show, never which of yours, so an album the
 * library has is on the shelf whatever is chosen, one of a kind not chosen with its kind named
 * under its title (an artist held only by a live album or a compilation had shown nothing of
 * theirs, its one sign a link under the shelf). An album the library has holds the screen on it (main knows a copy by the release it
 * was matched to, so a title spelled otherwise is still yours), and a missing one holds it on that
 * album's own page, with nothing to play (useAlbumOpen). Covers (main's, ArtistAlbum.cover): yours from the library, asking nothing; a
 * missing one's from the Cover Art Archive by its release group, only with Missing album art on,
 * else a plain sleeve. Until MusicBrainz answers, the library's own stand here alone (`held`).
 */
export function ArtistRun({
  albums,
  unanswered = null,
  held = NO_ALBUMS,
  saidAbove = false,
  artist,
  artistId = null,
  playing = null,
}: {
  /** The artist's albums (useArtistAlbums), shared with the band chart under it. */
  albums: ArtistAlbum[] | null | undefined;
  /** MusicBrainz never answered for them: said under the heading, never left out as if they had
   *  none (useArtistDiscography). */
  unanswered?: SettledAnswer<ArtistAlbum[]>["unanswered"];
  /** The library's own albums of theirs (useHeldAlbums), shown while MusicBrainz is asked for the
   *  rest, and where it never answered. */
  held?: readonly ArtistAlbum[];
  /** The tab's head already says MusicBrainz is slow, or never answered. */
  saidAbove?: boolean;
  /** Whose they are (a missing album's page is held under them). */
  artist: string;
  /** Their MusicBrainz id, where they're held by it. */
  artistId?: string | null;
  /** Their album that is playing (playingAlbum), whether the library has it or not. */
  playing?: string | null;
}): React.JSX.Element | null {
  // a cover opens its album's page (useAlbumOpen), in the library or not
  const openAlbum = useAlbumOpen(artist, artistId);
  const [side, setSide] = useLibrarySide(artist);
  const split = useMemo(() => albums != null && splitByLibrary(albums), [albums]);
  const mine = split && side === "mine";
  const pool = useMemo(() => (mine ? albums?.filter((a) => a.copy) : albums), [albums, mine]);
  const { present, shown, toggle } = useAlbumKinds(pool);
  // THE LIBRARY'S FIRST (0.20.0): MusicBrainz can take a minute to answer, and the albums the
  // library has need no asking, so they stand here at once, the line saying more are on their way
  if ((albums === undefined || unanswered) && held.length > 0)
    return (
      <section
        className="liner-arrives flex flex-col gap-3 pt-2"
        data-liner-run-held={held.length}
        data-liner-asking={unanswered ? undefined : "Discography"}
        data-liner-run-unanswered={unanswered ? "" : undefined}
        aria-busy={!unanswered}
      >
        <div className="microlabel text-dim">Discography</div>
        {!unanswered ? (
          <AskingLine key={artist} wordless={saidAbove} />
        ) : saidAbove ? null : (
          <UnansweredNote again={unanswered === "again"} what="The rest of the discography" />
        )}
        <Covers albums={held} playing={playing} onOpen={openAlbum} />
      </section>
    );
  if (albums === undefined)
    return <Asking label="Discography" className="flex flex-col gap-3 pt-2" />;
  if (unanswered)
    return (
      <section className="flex flex-col gap-3 pt-2" data-liner-run-unanswered>
        <div className="microlabel text-dim">Discography</div>
        <UnansweredNote again={unanswered === "again"} what="The discography" />
      </section>
    );
  if (!albums || !pool) return null;
  if (albums.length === 0)
    return (
      <section className="flex flex-col gap-3 pt-2" data-liner-run-too-many>
        <div className="microlabel text-dim">Discography</div>
        <p className="text-[12.5px] leading-snug text-faint">
          MusicBrainz lists more than {DISCOGRAPHY_MAX} albums, too many to show here.
        </p>
      </section>
    );
  // the shelf: the kinds chosen, and beside the albums the library lacks, every one it has whatever
  // its kind
  const list = pool.filter((a) => shown.includes(a.kind) || (!mine && a.copy != null));
  // the count: of the kinds chosen, the library's of all there are
  const counted = albums.filter((a) => shown.includes(a.kind));
  const have = counted.filter((a) => a.copy).length;
  // WHAT YOU HOLD OF THE KINDS NOT SHOWN (0.18.0): "0 of 9 studio albums" read as none of theirs
  // where the one album held was a compilation, its chip off; each such kind named after the
  // count (0.18.0-rc.2: those albums are on the shelf now, so the words are no longer a tap)
  const heldElsewhere = KINDS.map(([k]) => k)
    .filter((k) => !shown.includes(k))
    .map((k) => ({ k, n: albums.filter((a) => a.kind === k && a.copy).length }))
    .filter((x) => x.n > 0);
  const noun = shown.length === 1 ? ` ${NOUN[shown[0]]}` : "";
  return (
    <section className="liner-arrives flex flex-col gap-3 pt-2" data-liner-run={list.length}>
      {/* the switch at the end of the heading's line, as the lineup's is (BandChart), so it takes no
          row of its own */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="microlabel text-dim">Discography</div>
        {split && (
          <Segmented<LibrarySide>
            className="w-fit"
            // "All" alone is a sliver beside "In library"
            even
            size={touchSized() ? "mid" : "md"}
            value={side}
            onChange={setSide}
            options={[
              { value: "all", label: "All", attrs: { "data-liner-run-side": "all" } },
              { value: "mine", label: "In library", attrs: { "data-liner-run-side": "mine" } },
            ]}
          />
        )}
      </div>
      {/* the app's own toggle chips (chrome/Chip), a chosen kind in the accent; on a second screen
          a step under the tabs (mid: the tabs' own size stood too tall) */}
      {present.length > 1 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Kinds of album">
          {KINDS.filter(([k]) => present.includes(k)).map(([k, label]) => {
            const on = shown.includes(k);
            return (
              <Chip
                key={k}
                type="button"
                state={on ? "active" : "idle"}
                size={touchSized() ? "mid" : "md"}
                aria-pressed={on}
                onClick={() => toggle(k)}
                className="gap-1.5 motion-safe:active:scale-95"
                data-liner-run-kind={k}
              >
                {label}
                <span className="tabular-nums opacity-70">
                  {pool.filter((a) => a.kind === k).length}
                </span>
              </Chip>
            );
          })}
        </div>
      )}
      <Covers
        albums={list}
        playing={playing}
        // one of yours of a kind not chosen says which, so it's plain why it's here
        kindNamed={(a) => (shown.includes(a.kind) ? null : TAG[a.kind])}
        onOpen={openAlbum}
      />
      <div className="text-[12px] text-faint">
        <span
          data-liner-run-have={have}
        >{`${have} of ${counted.length}${noun} in your library`}</span>
        {heldElsewhere.map(({ k, n }, i) => (
          <Fragment key={k}>
            {i === 0 ? ", and " : ", "}
            <span data-liner-run-held={k}>{`${n} ${n === 1 ? ONE[k] : NOUN[k]}`}</span>
          </Fragment>
        ))}
      </div>
    </section>
  );
}

const NO_ALBUMS: readonly ArtistAlbum[] = [];

/** The shelf's covers, each with its year above it and its title under it. One easing in on its own
 *  as it lands: the albums already there (the library's, while the rest were asked for) stay as they
 *  are, each known by its copy whichever list it comes in. */
export function Covers({
  albums,
  playing,
  kindNamed,
  lines,
  shelved = false,
  eased = true,
  onOpen,
}: {
  albums: readonly ArtistAlbum[];
  playing: string | null;
  /** On the library's own shelf (ArtistShelf), whose heading says they are its: not said again. */
  shelved?: boolean;
  /** Each cover eases in as it lands; false where they stood a moment ago. */
  eased?: boolean;
  /** An album's kind, where it is to be named. */
  kindNamed?: (a: ArtistAlbum) => string | null;
  /** What else is said under an album's title, a line each. */
  lines?: (a: ArtistAlbum) => readonly string[];
  onOpen(a: ArtistAlbum): void;
}): React.JSX.Element {
  return (
    <ol className="grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-x-3.5 gap-y-5 pt-1">
      {albums.map((a) => {
        const owned = a.copy != null;
        const lit = a.id === playing;
        const named = a.note ? `${a.title} (${a.note})` : a.title;
        const kind = kindNamed?.(a);
        const said = lines?.(a) ?? [];
        return (
          <li
            key={cellKey(a)}
            className={cx(eased && "liner-arrive", "flex flex-col gap-1.5 min-w-0")}
            data-liner-run-album={shelved ? undefined : a.title}
            data-owned={owned || undefined}
            data-playing={lit || undefined}
          >
            <em
              className={cx(
                "not-italic font-mono text-[10.5px] leading-none tabular-nums whitespace-nowrap",
                a.coming ? "text-accent" : "text-faint",
              )}
              data-liner-run-coming={a.coming}
            >
              {a.coming ? comingLine(a.coming) : (a.year ?? "\u00a0")}
            </em>
            <button
              type="button"
              onClick={() => onOpen(a)}
              aria-label={`${[named, ...said].join(", ")}${lit ? ", playing" : ""}${owned ? ", in your library" : a.coming ? ", not out yet" : ", not in your library"}`}
              data-liner-sleeve-of={shelved ? a.title : undefined}
              data-tip={
                shelved
                  ? undefined
                  : owned
                    ? "In your library"
                    : a.coming
                      ? "Not out yet"
                      : "Not found in your library"
              }
              className="tip-bottom group relative block w-full rounded-[6px] motion-safe:active:scale-95 transition-transform"
            >
              <span
                className={cx(
                  "relative block aspect-square w-full rounded-[6px] overflow-hidden bg-raised shadow-[0_6px_16px_rgb(0_0_0/0.28)] page-lift-small transition-shadow",
                  lit
                    ? "picture-ring picture-playing"
                    : "ring-1 ring-edge2 group-hover:ring-accent/60",
                )}
              >
                <ArtImage
                  src={artSrc(a.cover, 92)}
                  lazy
                  standIn
                  className="w-full h-full object-cover"
                  fallback={<PlainSleeve title={a.title} />}
                />
              </span>
            </button>
            {/* over the cover's shadow (relative), which is drawn on top of plain words and darkened
                a title's first line (styles.css page-lift) */}
            <div className="relative flex flex-col min-w-0">
              <span
                className={cx(
                  "text-[12px] leading-snug line-clamp-2",
                  owned || lit ? "text-ink" : "text-dim",
                )}
              >
                {a.title}
              </span>
              {kind && (
                <span
                  className="text-[11px] leading-snug text-faint truncate"
                  data-liner-run-kind-named={a.kind}
                >
                  {kind}
                </span>
              )}
              {a.note && (
                <span className="text-[11px] leading-snug text-faint truncate">{a.note}</span>
              )}
              {said.map((line) => (
                <span key={line} className="text-[11px] leading-snug text-faint truncate">
                  {line}
                </span>
              ))}
              {owned && !shelved && <InLibrary />}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** What an album's cell is known by: its copy in the library, else its release group. */
const cellKey = (a: ArtistAlbum): string => (a.copy ? `${a.copy.serverUdn}|${a.copy.id}` : a.id);

/** The kinds as toggles, in this order, and how the count names one alone. */
const KINDS: ReadonlyArray<readonly [AlbumKind, string]> = [
  ["studio", "Studio albums"],
  ["live", "Live"],
  ["compilation", "Compilations"],
  ["demo", "Demos"],
  ["other", "Other"],
];
const ONE: Record<AlbumKind, string> = {
  studio: "studio album",
  live: "live album",
  compilation: "compilation",
  demo: "demo",
  other: "other album",
};
/** An album's kind, named under its title when the kind isn't among those chosen. */
const TAG: Record<AlbumKind, string> = {
  studio: "Studio album",
  live: "Live",
  compilation: "Compilation",
  demo: "Demo",
  other: "Other",
};
const NOUN: Record<AlbumKind, string> = {
  studio: "studio albums",
  live: "live albums",
  compilation: "compilations",
  demo: "demos",
  other: "other albums",
};

/** A sleeve with no cover to show: the album's title on a plain ground. */
export function PlainSleeve({ title }: { title: string }): React.JSX.Element {
  return (
    <span className="w-full h-full grid place-items-center p-2 text-center">
      <span className="flex flex-col items-center gap-1">
        <Disc3 size={18} strokeWidth={1} className="text-faint" />
        <span className="text-[10.5px] leading-tight text-faint line-clamp-3">{title}</span>
      </span>
    </span>
  );
}

/**
 * The kinds of album shown, the same for the shelf and the band chart: the kinds kept in settings
 * of those this artist has, or all they have when none of those (the choice stays as it was for
 * the next artist); a toggle keeps the kinds this artist lacks in the choice.
 */
export function useAlbumKinds(albums: ArtistAlbum[] | null | undefined): {
  present: AlbumKind[];
  shown: AlbumKind[];
  toggle(k: AlbumKind): void;
} {
  const saveSettings = useStore((s) => s.saveSettings);
  const saved = useStore((s) => s.settings.linerAlbumKinds);
  const present = useMemo(
    () => KINDS.filter(([k]) => albums?.some((a) => a.kind === k)).map(([k]) => k),
    [albums],
  );
  const chosen = present.filter((k) => saved.includes(k));
  const shown = chosen.length > 0 ? chosen : present;
  const toggle = (k: AlbumKind): void => {
    const next = shown.includes(k) ? shown.filter((x) => x !== k) : [...shown, k];
    const kept = saved.filter((x) => !present.includes(x));
    void saveSettings({ linerAlbumKinds: [...kept, ...next] });
  };
  return { present, shown, toggle };
}

/** The artist's albums from main, asked once a name (main keeps them across sessions), and whether
 *  MusicBrainz never answered for them. */
export function useArtistDiscography(
  subject: LinerSubject | null,
  name: string | null,
): SettledAnswer<ArtistAlbum[]> {
  // asked once the subject has settled (useSettledAsk); undefined while asked, null when
  // MusicBrainz lists none; by the artist's MusicBrainz id where the screen holds them by it (S338)
  const mbid = subject?.artistId ?? null;
  return useSettledAnswer<ArtistAlbum[]>(
    "artist-albums",
    subject,
    name ? (mbid ? `${name}\u0000${mbid}` : name) : null,
    () => tt.artistAlbums(name ?? "", mbid),
  );
}

/** The albums alone, for a part that shows nothing without them. */
export const useArtistAlbums = (
  subject: LinerSubject | null,
  name: string | null,
): ArtistAlbum[] | null | undefined => useArtistDiscography(subject, name).value;
