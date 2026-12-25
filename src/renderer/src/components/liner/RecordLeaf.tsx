import { useEffect, useMemo, useRef, useState } from "react";
import { Disc3, Heart, Loader2, MoreHorizontal, Play, RadioTower } from "lucide-react";
import {
  playingIsAlbum,
  pressingKnown,
  type AlbumOfGroup,
  type AlbumRecord,
  type ReleaseScan,
  type TrackOnCopy,
} from "@shared/model";
import { listed } from "@shared/listed";
import { useStore } from "@/store";
import { cx } from "@/lib/format";
import { VerbPill, verbPillButton } from "@/components/chrome/VerbPill";
import { onDisplayPage } from "@/lib/onDisplayPage";
import { albumFormatChips, FACT_SEP } from "@/lib/mediaFacts";
import { artSrc } from "@/lib/artSrc";
import { isFavorited, toggleFavorite } from "@/lib/favorites";
import { fromNode, refToFavorite, refToPlaylistItem } from "@/lib/mediaRef";
import { openRefInLibrary, playAlbumNode, queueRef, saveRefToPreset } from "@/lib/mediaActions";
import { openArtist } from "@/lib/openArtist";
import { albumMenuItems } from "@/lib/mediaMenus";
import { useAlbumDrOf } from "@/lib/audioAnalysis";
import { ArtImage } from "@/components/media/ArtImage";
import { NameLink } from "@/components/media/NameLine";
import { RowMenu } from "@/components/media/RowMenu";
import { DrChip, LufsChip } from "@/components/media/Waveform";
import { AddToPlaylistPanel } from "@/components/overlays/AddToPlaylistPanel";
import { PresetPicker } from "@/components/library/LibraryMenus";
import { ScanReader } from "./ScanReader";
import { LinerTracks } from "./LinerTracks";
import { ThisPressing } from "./PressingDetails";
import { beyondTheFront } from "./scanTypes";
import { SCAN_FAILED, scanName, useScanPicture } from "./scans";
import { countryName, formatsOf, releaseLabelLine, releaseLine } from "@/lib/releaseFacts";
import type { LinerSubject } from "./useLinerSubject";
import { releaseRefOf } from "./useLinerRecord";
import { useLinerCover } from "./useLinerCover";
import { useDiscArt } from "./useDiscArt";
import { LINER_LEAF, LINER_SLEEVE, LINER_TITLE } from "./titles";
import { useAlbumPlayHere, type AlbumPlayHeard } from "@/lib/pageAlbumPlay";
import { useArtistGo } from "./useArtistGo";

/**
 * THE RECORD IN HAND (0.18.0, Liner Notes step 2; the Album tab since the architecture calls): the
 * cover, beside it where the window has room the album's facts and notes, the matched
 * release's scans as a strip under it (a scan shown on the stage when picked, the stage opening the
 * reader), the album's name and facts, its format, DR and loudness, its actions, and the etched
 * line, the copy's label, catalog number, year, source, format, DR and track count, as a record's
 * run-out groove is stamped. The actions' ⋯ holds the release chooser (the panel's "wrong
 * album?"), and the album's and artist's names go to their Library pages.
 * Right under the tracks, with a Discogs token saved, the pressing as Discogs lists it
 * (ThisPressing), before the sections the caller adds.
 */
export function RecordLeaf({
  subject,
  copy,
  record,
  missing,
  measuring,
  beside,
  after,
}: {
  subject: LinerSubject;
  copy: TrackOnCopy | null;
  record: AlbumRecord | null | undefined;
  /** An album the library doesn't have: what MusicBrainz lists of it (its version's line, its
   *  booklet; useMissingAlbum). */
  missing?: AlbumOfGroup | null;
  measuring: { at: number; of: number } | null;
  /** What sits beside the cover under the album's facts, where the window has room (its notes). */
  beside?: React.ReactNode;
  /** What follows the tracks, before this pressing (the shape of every track). */
  after?: React.ReactNode;
}): React.JSX.Element {
  // a copy's matched release's scans, or an album the library lacks its own version's
  const scans = record?.scans ?? missing?.scans ?? null;
  // -1: the library's cover; a scan's place otherwise
  const [shown, setShown] = useState(-1);
  const [reading, setReading] = useState<number | null>(null);
  // new scans (another album, or the record gone for a moment) close the reader and show the
  // cover: a reader left open must not come back by itself on an album nobody asked to read
  const scansKey = scans?.map((s) => s.url).join("\n") ?? "";
  useEffect(() => {
    setShown(-1);
    setReading(null);
  }, [scansKey]);
  const album = copy?.album ?? null;
  const albumRef = useMemo(() => (album ? fromNode(album) : null), [album]);
  // with a fanart.tv key: the album's disc, behind the cover
  const disc = useDiscArt(subject, copy);
  const year = album?.year ?? subject.year ?? null;
  // an artist's name leads to their Library page, or their Liner Notes where the library lacks them
  const { go: goArtist } = useArtistGo();
  // an album held that the library doesn't have (its page from its release group, MissingAlbum)
  const elsewhere = !copy && subject.group != null;
  const artist = album?.artist ?? subject.artist;
  return (
    <>
      {/* the cover and its scans, the album's facts beside them where the window has room */}
      <div className={LINER_LEAF}>
        <div className="flex flex-col gap-3 min-w-0">
          <Stage
            subject={subject}
            scan={scans && shown >= 0 ? scans[shown] : null}
            onOpen={scans ? () => setReading(Math.max(shown, 0)) : null}
            disc={disc}
          />
          {/* its verbs under the cover, the scans under them: the column beside holds the words,
              which run long (a second screen only looks, but for Play where the app lets it start
              music: no heart, playlist, preset or chooser there). ABOVE THE COVER'S SHADOW: the
              cover is positioned (its disc, its button), so it paints after a plain block below
              it, and its shadow lay over the Play button like a gradient */}
          <div className="relative z-[1] flex flex-col gap-3 empty:hidden">
            {album &&
              copy &&
              (onDisplayPage() ? (
                // remade for each album: its spinner and its word belong to the album asked for
                <PageAlbumPlay key={`${copy.album.serverUdn ?? ""}|${copy.album.id}`} copy={copy} />
              ) : (
                <AlbumActions copy={copy} subject={subject} />
              ))}
            {scans && beyondTheFront(scans) && (
              <ScanStrip
                scans={scans}
                shown={shown}
                onShow={setShown}
                whose={record ? scansWhose(record) : ""}
              />
            )}
          </div>
        </div>
        {/* the head in three steps: the names, the facts (the chips and the etched line, close),
            the notes (0.18.0: each group's parts nearer than the groups are to each other) */}
        <div className="flex flex-col gap-2.5 min-w-0">
          <div className="flex flex-col gap-1">
            <div className={LINER_TITLE}>
              {/* names navigate (decision 0012): the album's to its page in the Library */}
              {albumRef ? (
                <NameLink
                  kind="album"
                  name={albumRef.title}
                  ref={albumRef}
                  className="text-left hover:underline decoration-1 decoration-accent/50 underline-offset-[6px]"
                  data-liner-name="album"
                >
                  {album?.title}
                </NameLink>
              ) : (
                (subject.album ?? subject.title)
              )}
            </div>
            {(year != null || artist) && (
              <div className="text-[12.5px] text-dim">
                {year != null && String(year)}
                {year != null && artist && FACT_SEP}
                {artist && (
                  <NameLink
                    kind="artist"
                    name={artist}
                    onGo={() => goArtist(artist, subject.artistId)}
                    className="hover:text-ink hover:underline underline-offset-2"
                    data-liner-name="artist"
                  />
                )}
              </div>
            )}
          </div>
          {album && copy && (
            <>
              <AlbumChips copy={copy} />
              <EtchedLine copy={copy} record={record ?? null} />
            </>
          )}
          {elsewhere && (
            <>
              <div className="text-[12.5px] text-faint" data-liner-not-held>
                Not found in your library
              </div>
              {/* the version its page reads, etched as a copy's line is: its label and number, its
                  year, country, format and tracks */}
              {missing?.release && (
                <div
                  className="-mt-1 font-mono text-[9.5px] leading-[1.5] uppercase tracking-[0.22em] text-faint"
                  data-liner-missing-release
                >
                  {[releaseLabelLine(missing.release), releaseLine(missing.release)]
                    .filter(Boolean)
                    .join(FACT_SEP)}
                </div>
              )}
            </>
          )}
          {beside}
        </div>
      </div>
      {album && copy && <LinerTracks subject={subject} copy={copy} measuring={measuring} />}
      {/* this edition's details right under the tracks they describe, so the sections after
          them end with your own listening, as the Artist tab does (0.18.0) */}
      {album && copy && <ThisPressing subject={subject} copy={copy} record={record ?? null} />}
      {after}
      {scans && reading != null && (
        <ScanReader
          scans={scans}
          start={reading}
          title={album?.title ?? subject.album ?? ""}
          onClose={() => setReading(null)}
        />
      )}
    </>
  );
}

/** The cover as the hero shows it, or the scan picked from the strip. */
function Stage({
  subject,
  scan,
  onOpen,
  disc,
}: {
  subject: LinerSubject;
  scan: ReleaseScan | null;
  onOpen: (() => void) | null;
  /** The album's disc art, peeking out behind the cover (not behind a scan). */
  disc: string | null;
}): React.JSX.Element {
  const cover = useLinerCover(subject);
  const { picture } = useScanPicture(scan?.url ?? null);
  const art = !scan ? cover : typeof picture === "object" ? picture.src : null;
  const box = (
    <div className={LINER_SLEEVE}>
      <ArtImage
        src={art}
        className={cx("w-full h-full", scan ? "object-contain" : "object-cover")}
        fallback={
          <div className="w-full h-full flex items-center justify-center">
            {scan && picture === "failed" ? (
              <span className="px-4 text-center text-[13px] text-dim" data-scan-failed>
                {SCAN_FAILED}
              </span>
            ) : scan ? (
              <Loader2 size={20} className="text-faint motion-safe:animate-spin" />
            ) : subject.isRadio ? (
              <RadioTower size={56} strokeWidth={1} className="text-faint" />
            ) : (
              <Disc3 size={56} strokeWidth={1} className="text-faint" />
            )}
          </div>
        }
      />
    </div>
  );
  // with its disc, the cover gives the disc room within the column, the disc behind it
  const withDisc = disc != null && !scan;
  return (
    <div className="relative w-full max-w-[250px]" data-liner-sleeve>
      {withDisc && (
        <div
          className="liner-arrive absolute right-0 top-1/2 aspect-square w-[82%] -translate-y-1/2"
          data-liner-disc
        >
          <ArtImage
            src={artSrc(disc, 250)}
            className="h-full w-full object-contain drop-shadow-[0_8px_18px_rgb(0_0_0/0.45)]"
            fallback={<span />}
          />
        </div>
      )}
      {/* the cover eases aside as its disc arrives, rather than jumping (Arriving) */}
      <div
        className={cx(
          "relative motion-safe:transition-[width] motion-safe:duration-500 ease-out",
          withDisc ? "w-[82%]" : "w-full",
        )}
      >
        {onOpen ? (
          <button
            type="button"
            onClick={onOpen}
            aria-label="Open the booklet"
            data-tip="Open the booklet"
            className="tip-bottom block w-full rounded-xl cursor-zoom-in"
          >
            {box}
          </button>
        ) : (
          box
        )}
      </div>
    </div>
  );
}

/** The release's scans as small squares, the shown one ringed. Above them the strip's name,
 *  "Booklet", always, and beside it in plain words how many pages and whose, or the page shown: the
 *  words were the label's own spaced capitals under the squares, where a mono face set the dots
 *  wide apart and the line wrapped. */
function ScanStrip({
  scans,
  shown,
  onShow,
  whose,
}: {
  scans: readonly ReleaseScan[];
  shown: number;
  onShow(at: number): void;
  /** Whose scans these are: "this edition", or the edition's facts; empty with none known. */
  whose: string;
}): React.JSX.Element {
  const which = shown >= 0 ? scans[shown] : null;
  const words = which
    ? `${scanName(which)}${FACT_SEP}${shown + 1} of ${scans.length}`
    : [`${scans.length} ${scans.length === 1 ? "page" : "pages"}`, whose]
        .filter(Boolean)
        .join(FACT_SEP);
  return (
    <div className="flex flex-col gap-1.5" data-liner-scans={scans.length}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="microlabel text-dim">Booklet</span>
        <span className="text-[12px] text-faint" data-liner-scans-words>
          {words}
        </span>
      </div>
      <div className="flex gap-1.5 overflow-x-auto p-0.5 [scrollbar-width:none]">
        {scans.map((s, i) => (
          <button
            key={s.url}
            type="button"
            aria-pressed={i === shown}
            aria-label={`${scanName(s)}, ${i + 1} of ${scans.length}`}
            onClick={() => onShow(i === shown ? -1 : i)}
            className={cx(
              "flex-none w-[34px] h-[34px] rounded-[5px] overflow-hidden ring-1 ring-edge2 bg-raised",
              i === shown && "outline outline-2 outline-offset-1 outline-accent",
            )}
          >
            <ArtImage src={artSrc(s.thumb ?? s.url, 34)} lazy fallback={<span />} />
          </button>
        ))}
      </div>
    </div>
  );
}

/** The album's format, its DR and its loudness, as its page shows them. */
function AlbumChips({ copy }: { copy: TrackOnCopy }): React.JSX.Element | null {
  const drOf = useAlbumDrOf();
  const dr = drOf(copy.album);
  const chips = albumFormatChips(copy.tracks);
  if (chips.length === 0 && !dr) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-liner-chips>
      {chips.map((b) => (
        <span key={b} className="badge">
          {b}
        </span>
      ))}
      {dr != null && dr.dr > 0 && <DrChip dr={dr.dr} of="album" />}
      {dr?.lufs != null && <LufsChip lufs={dr.lufs} />}
    </div>
  );
}

/** How long a Play the app took waits for its album to play before it says it didn't: the
 *  streamer's wake, the server's browse and the queue's write come after the app's "done". */
const ALBUM_START_MS = 30_000;

/** A second screen's Play, where the app lets it start music (lib/pageAlbumPlay): the album from
 *  its first track, a finger's size, and a line under it saying what came of it (starting, the
 *  app saying no, or no answer), so a tap never seems to do nothing. Nothing where it may not.
 *  The spinner holds until the album is what plays (the app's "done" comes before the wake, the
 *  browse and the queue), and says so if it never does. */
function PageAlbumPlay({ copy }: { copy: TrackOnCopy }): React.JSX.Element | null {
  const play = useAlbumPlayHere();
  const [heard, setHeard] = useState<AlbumPlayHeard | "asking" | "late" | null>(null);
  const playingAlbum = useStore((s) => s.playState?.metadata?.album ?? null);
  const playingHere = playingIsAlbum(playingAlbum, copy.album.title);
  useEffect(() => {
    if (heard == null || heard === "asking") return;
    if (heard === "done") {
      if (playingHere) {
        setHeard(null);
        return;
      }
      const t = window.setTimeout(() => setHeard("late"), ALBUM_START_MS);
      return () => window.clearTimeout(t);
    }
    const t = window.setTimeout(() => setHeard(null), 4_000);
    return () => window.clearTimeout(t);
  }, [heard, playingHere]);
  if (!play) return null;
  return (
    <div className="flex flex-col items-start gap-1.5" data-liner-page-play={heard ?? undefined}>
      <button
        type="button"
        // one tap starts it: the spinner's time takes no second
        disabled={heard === "asking" || heard === "done"}
        onClick={() => {
          setHeard("asking");
          void play(copy.album, null).then(setHeard);
        }}
        className="inline-flex h-11 items-center gap-2 rounded-full bg-accent px-5 text-[14px] font-semibold text-bg motion-safe:active:scale-95"
      >
        {/* the play mark turns while the album is on its way (asked, then started), no words */}
        {heard === "asking" || heard === "done" ? (
          <Loader2 size={16} className="motion-safe:animate-spin" aria-label="Starting the album" />
        ) : (
          <Play size={16} fill="currentColor" />
        )}{" "}
        Play album
      </button>
      {(heard === "refused" || heard === "unheard" || heard === "late") && (
        <span className="text-[12px] text-dim" aria-live="polite">
          {heard === "refused"
            ? "TastyTunes couldn't play this album."
            : heard === "late"
              ? "The album didn't start."
              : "TastyTunes didn't answer."}
        </span>
      )}
    </div>
  );
}

/** Play the album, then its heart and More in one pill, as the Library's album page has them: the
 *  rest of an album's verbs are the shared album menu's (lib/mediaMenus albumMenuItems), here with
 *  the artist, the release chooser, and no way to the screen it's on. */
function AlbumActions({
  copy,
  subject,
}: {
  copy: TrackOnCopy;
  subject: LinerSubject;
}): React.JSX.Element {
  const favorites = useStore((s) => s.favorites);
  const setReleaseChooser = useStore((s) => s.setReleaseChooser);
  // the chooser asks MusicBrainz: with Liner notes off it has nothing to offer
  const notesOn = useStore((s) => s.settings.artistInfo);
  const ref = useMemo(() => fromNode(copy.album), [copy.album]);
  const fav = useMemo(() => refToFavorite(ref), [ref]);
  const hearted = fav != null && isFavorited(fav, favorites);
  const [playlistAt, setPlaylistAt] = useState<{ x: number; y: number } | null>(null);
  const [presetAt, setPresetAt] = useState<{ x: number; y: number } | null>(null);
  const [moreAt, setMoreAt] = useState<{ x: number; y: number } | null>(null);
  const moreBtn = useRef<HTMLButtonElement | null>(null);
  const artist = copy.album.artist ?? subject.artist;
  const release = releaseRefOf(subject, copy);
  const below = (el: HTMLElement | null): { x: number; y: number } => {
    const r = el?.getBoundingClientRect();
    return { x: r ? r.left : 0, y: r ? r.bottom + 6 : 0 };
  };
  // THE ALBUM'S MENU, THE SHARED ONE (0.18.0): the queue verbs, the Library, the playlist and the
  // preset, the heart and Info as every album menu has them, with the artist and the chooser for
  // notes about the wrong album; never Open in Liner Notes, the screen it's on
  const more = albumMenuItems(ref, {
    playNow: () => void playAlbumNode(copy.album),
    playNext: () => void queueRef(ref, "PLAY_NEXT"),
    append: () => void queueRef(ref, "APPEND"),
    openInLibrary: () => void openRefInLibrary(ref),
    extraNavVerbs: artist ? [{ label: "Go to artist", run: () => void openArtist(artist) }] : [],
    saveToPreset: () => setPresetAt(below(moreBtn.current)),
    addToPlaylist: () => setPlaylistAt(below(moreBtn.current)),
    heart: fav ? { active: hearted, toggle: () => void toggleFavorite(fav) } : undefined,
    utilityVerbs:
      release && notesOn
        ? [
            {
              label: "Choose the release…",
              hint: "When these notes are about the wrong album",
              run: () => setReleaseChooser(release),
            },
          ]
        : [],
    inLinerNotes: true,
  });
  return (
    // PLAY ALBUM, AND ITS HEART AND MORE AS ONE PILL BESIDE IT (0.18.0): the pill the Library's
    // album page has (components/chrome/VerbPill), the same verbs on both views of one album
    <div className="flex flex-wrap items-center gap-2" data-liner-actions>
      <button
        type="button"
        onClick={() => void playAlbumNode(copy.album)}
        className="inline-flex items-center gap-[7px] rounded-full pl-[11px] pr-[14px] py-2 bg-accent text-bg font-semibold text-[12.5px] motion-safe:active:scale-95 transition-transform"
      >
        <Play size={11} fill="currentColor" />
        Play album
      </button>
      <VerbPill data-liner-album-verbs>
        {fav && (
          <button
            type="button"
            onClick={() => void toggleFavorite(fav)}
            aria-label={hearted ? "Remove from favorites" : "Add to favorites"}
            aria-pressed={hearted}
            data-tip={hearted ? "Remove from favorites" : "Add to favorites"}
            className={cx(verbPillButton("sm", hearted), "tip-bottom")}
          >
            <Heart size={14} fill={hearted ? "currentColor" : "none"} />
          </button>
        )}
        <button
          ref={moreBtn}
          type="button"
          onClick={() => setMoreAt(below(moreBtn.current))}
          aria-label="More actions"
          data-tip="More actions"
          className={cx(verbPillButton("sm"), "tip-bottom")}
          data-liner-album-more
        >
          <MoreHorizontal size={14} />
        </button>
      </VerbPill>
      {moreAt && (
        <RowMenu
          title={copy.album.title}
          at={moreAt}
          onClose={() => setMoreAt(null)}
          items={more}
        />
      )}
      {playlistAt && (
        <AddToPlaylistPanel
          label={copy.album.title}
          at={playlistAt}
          onClose={() => setPlaylistAt(null)}
          resolve={() => Promise.resolve(copy.tracks.map((t) => refToPlaylistItem(fromNode(t))))}
        />
      )}
      {presetAt && (
        <PresetPicker
          picker={{ node: { title: copy.album.title }, ...presetAt }}
          onClose={() => setPresetAt(null)}
          onSave={async (slot, name) => {
            await saveRefToPreset(ref, slot, name);
            setPresetAt(null);
          }}
        />
      )}
    </div>
  );
}

/** The etched line: the copy's label and catalog number (its matched release's), year, the
 *  release's format and track count (the files' format and the DR are the chips above it). */
function EtchedLine({
  copy,
  record,
}: {
  copy: TrackOnCopy;
  record: AlbumRecord | null;
}): React.JSX.Element {
  const release = record?.state.release ?? null;
  // a match that names the pressing (its tags, its barcode or catalog number, a choice) gives the
  // pressing's own facts; one by the track list or the recordings' codes, the album's alone
  const match = record?.state.match ?? null;
  const known = match != null && pressingKnown(match);
  const albumYear = copy.album.year != null ? String(copy.album.year).slice(0, 4) : null;
  const year = known
    ? (release?.date?.slice(0, 4) ?? albumYear)
    : record?.state.firstYear != null
      ? String(record.state.firstYear)
      : albumYear;
  const source = known && release?.formats.length ? listed([...new Set(release.formats)]) : null;
  const parts = [
    release?.label ?? null,
    known ? (release?.catalog ?? null) : null,
    year,
    source,
    `${copy.tracks.length} ${copy.tracks.length === 1 ? "track" : "tracks"}`,
  ].filter((p): p is string => !!p);
  return (
    <div
      className="-mt-1 font-mono text-[9.5px] leading-[1.5] uppercase tracking-[0.22em] text-faint"
      data-liner-etched
    >
      {parts.join(FACT_SEP)}
    </div>
  );
}

/** Whose scans the strip shows: the copy's own pressing, named so only when the match names the
 *  pressing; else the pressing they are of by its facts as the chooser lists them (year, country,
 *  media), the same facts the etched line gives the copy's. */
function scansWhose(record: AlbumRecord | null): string {
  const of = record?.scansOf ?? null;
  const match = record?.state.match ?? null;
  if (of?.own && match && pressingKnown(match)) return "this edition";
  return [
    of?.date?.slice(0, 4) ?? null,
    countryName(of?.country ?? null),
    formatsOf(of?.formats ?? []),
  ]
    .filter((p): p is string => !!p)
    .join(FACT_SEP);
}
