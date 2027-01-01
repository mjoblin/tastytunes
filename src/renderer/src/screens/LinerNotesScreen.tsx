import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { BookOpen, ChevronLeft, Library, Locate, LocateFixed, RadioTower } from "lucide-react";
import { nameKey, trackNames } from "@shared/keys";
import { cx, deriveNowPlaying } from "@/lib/format";
import { EmptyActions, EmptyState } from "@/components/chrome/EmptyState";
import {
  PANEL_ON_SHEET,
  SHEET_COLUMN,
  SHEET_HEAD_COLUMN,
  SHEET_HEAD_GAP,
  SHEET_HEAD_TOP,
} from "@/lib/pageSheet";
import { ContentsTabs } from "@/components/liner/ContentsTabs";
import { GalleryTab } from "@/components/liner/GalleryTab";
import { LinerHint } from "@/components/liner/LinerHint";
import { useStore, type LinerHold, type LinerTab } from "@/store";
import { Lru } from "@/lib/lru";
import { stepName } from "@/lib/backStep";
import { IS_MAC } from "@/lib/screens";
import { onScreenKey } from "@/lib/keyboardOwner";
import { onDisplayPage, touchSized } from "@/lib/onDisplayPage";
import { LinerFind } from "@/components/liner/LinerFind";
import { useWidthRoot, WidthEdge } from "@/components/chrome/ScreenWidth";
import { TEXT_MEASURE } from "@/components/liner/titles";
import { openLibraryAt, placeOf } from "@/display/libraryPlace";
import { ScreenTitle, GAP_BETWEEN } from "@/components/chrome/Chrome";
import type { TrackOnCopy } from "@shared/model";
import { useLinerSubject, type LinerSubject, type NowOn } from "@/components/liner/useLinerSubject";
import { useLinerRecord } from "@/components/liner/useLinerRecord";
import { RecordLeaf } from "@/components/liner/RecordLeaf";
import { linerPageOf, samePage, type LinerPage } from "@/components/liner/linerPage";
import { MissingAlbum, useMissingAlbum } from "@/components/liner/MissingAlbum";
import { useMeasureOnOpen } from "@/components/liner/useMeasureOnOpen";
import { useSubjectSettled } from "@/components/liner/useSubjectSettled";
import {
  AlbumAbout,
  AlbumLoudness,
  TheArtist,
  ThisTrack,
  useAlbumAbout,
} from "@/components/liner/WrittenNotes";
import { AlbumStars, ListsAndAwards, RelatedAlbums } from "@/components/liner/AlbumStanding";
import { AppearsOn } from "@/components/liner/AppearsOn";
import { ArtistShelf } from "@/components/liner/ArtistShelf";
import { CreditGrid } from "@/components/liner/CreditGrid";
import { WhereMade } from "@/components/liner/WhereMade";
import { TrackListening, YourListening } from "@/components/liner/YourListening";
import { AlbumSingles } from "@/components/liner/AlbumSingles";
import { AlbumVersions, VersionsList } from "@/components/liner/AlbumVersions";
import { ThisPressing } from "@/components/liner/PressingDetails";
import { SoundsLike } from "@/components/liner/SoundsLike";

/**
 * THE LINER NOTES SCREEN (0.18.0, Liner Notes step 2; a tab a subject since the architecture
 * calls): what is known of the music, a tab each for the song, its album, the artist and the
 * Gallery, in the Library's order (artist, album, track), each one column at the screen's left (no
 * wider than reads well). It
 * opens on what it was opened for (the store's linerTab: an album's way in on Album, an artist's on
 * Artist), else where it was left, an album, an artist or a track looked up included; [ and ] step through the tabs. It follows what is
 * playing, and keeps the last thing played once nothing does. Every tab always stands, so the row
 * never reshapes; one with nothing to show is dimmed, its tip saying why: a held track has them all,
 * a held album Album, Artist and Gallery, a held artist Artist and Gallery, a station Track and
 * Gallery alone.
 */

const TAB_LABEL: Record<LinerTab, string> = {
  track: "Track",
  album: "Album",
  artist: "Artist",
  gallery: "Gallery",
};

/** The tabs a subject has, broad to narrow as the Library goes (artist, album, track), then the
 *  Gallery, in the window. */
function tabsOf(subject: LinerSubject, copy: TrackOnCopy | null): LinerTab[] {
  // a station's song line is what it announces, not an artist or an album to look up
  const artist = !!subject.artist && !subject.compilation && !subject.isRadio;
  const tabs: LinerTab[] = [];
  if (artist) tabs.push("artist");
  if (
    !subject.isRadio &&
    subject.held !== "artist" &&
    (subject.held === "album" || copy || subject.album)
  )
    tabs.push("album");
  if (!subject.held || subject.held === "track") tabs.push("track");
  // a held artist always has their tab, even one named oddly enough to fail the test above
  if (subject.held === "artist" && !tabs.includes("artist")) tabs.unshift("artist");
  // the Gallery in the window alone (0.18.0): a second screen shows it as its own scene, across the
  // room, and the tab only showed again what the other tabs hold
  if (!onDisplayPage()) tabs.push("gallery");
  return tabs;
}

/** The tabs that always stand: the three, and the Gallery in the window alone (see tabsOf). */
const shownTabs = (): LinerTab[] =>
  onDisplayPage() ? ["artist", "album", "track"] : ["artist", "album", "track", "gallery"];

/** Why a tab is dimmed, its tip's words. */
function whyDimmed(t: LinerTab, subject: LinerSubject): string {
  if (subject.isRadio) return "Not available for a radio station.";
  if (t === "artist")
    return subject.compilation
      ? "Not available for a compilation, which has many artists."
      : "No artist is named.";
  if (t === "album")
    return subject.held === "artist"
      ? "Only for an album. Open one from the Discography on the Artist tab."
      : "No album is named.";
  return "Only for a track. The target at the top right goes to what's playing.";
}

export function LinerNotesScreen(): React.JSX.Element {
  const { subject, copy, hold, tab: wanted, finding, now } = useLinerSubject();
  const setLinerTab = useStore((s) => s.setLinerTab);
  // the tab it is on is the one it opens on next. The one asked for, not one standing in for it: a
  // station has the Track tab alone, and the Album tab is back with the next album
  const asked = useStore((s) => s.linerTab);
  useEffect(() => {
    const { settings, saveSettings } = useStore.getState();
    if (settings.linerTab !== asked) void saveSettings({ linerTab: asked });
  }, [asked]);
  const tabs = useMemo(() => (subject ? tabsOf(subject, copy) : []), [subject, copy]);
  const tab: LinerTab = tabs.includes(wanted) ? wanted : (tabs[0] ?? "track");
  // the Gallery is no spot: a tab chosen from it starts at its top, as one chosen from any other does
  useEffect(() => {
    if (tab === "gallery") lastSpot = null;
  }, [tab]);
  // [ and ] step through the tabs, as a reader turns pages
  useEffect(
    () =>
      onScreenKey((e) => {
        if (e.metaKey || e.ctrlKey || e.altKey || (e.key !== "[" && e.key !== "]")) return;
        const t = e.target as HTMLElement | null;
        if (t?.closest("input, textarea, select, [contenteditable='true']")) return;
        if (tabs.length < 2) return;
        e.preventDefault();
        // a key held down turns one page, not a step of history for every repeat
        if (e.repeat) return;
        const at = tabs.indexOf(tab);
        setLinerTab(tabs[(at + (e.key === "]" ? 1 : tabs.length - 1)) % tabs.length]);
      }),
    [tabs, tab, setLinerTab],
  );
  const touch = touchSized();
  const widthRoot = useWidthRoot("linerNotes");
  return (
    <div
      className="@container h-full flex flex-col"
      // the panel's width in the window, its edge's to drag (WidthEdge)
      {...widthRoot}
      data-liner-notes
      data-liner-tab={tab}
      data-liner-tabs={tabs.join(" ")}
    >
      <header
        className={cx(
          "drag-region flex flex-wrap items-center pb-4",
          // on a second screen spaced as every head on the page, in the window as its toolbars
          touch ? SHEET_HEAD_GAP : GAP_BETWEEN,
          // on a second screen, the page's close button stands at the top right, the head level
          // with it (lib/pageSheet)
          // in the window its controls end at the window's edge as every screen's do; on a second
          // screen the head ends with the panel under it
          touch ? cx(SHEET_HEAD_TOP, headerGutterOnPage) : cx("pt-8", gutter()),
        )}
      >
        {onDisplayPage() ? (
          <ScreenTitle>Liner Notes</ScreenTitle>
        ) : (
          <div className="relative">
            <StepBack />
            <ScreenTitle>Liner Notes</ScreenTitle>
          </div>
        )}
        {subject && (
          <ContentsTabs<LinerTab>
            value={tab}
            playing={subject.playing}
            onChange={setLinerTab}
            // every tab always, those with nothing to show dimmed ([ and ] skip them)
            tabs={shownTabs().map((t) => {
              const dimmed = !tabs.includes(t);
              return {
                value: t,
                label: TAB_LABEL[t],
                disabled: dimmed,
                tip: dimmed ? whyDimmed(t, subject) : undefined,
              };
            })}
          />
        )}
        {/* at the right: a find for another artist or album (0.18.0),
            and what the screen follows. One row with the title and the tabs: the pair takes the
            row's rest, the find narrowing to fit, and drops below only when less than its basis
            is left (a phone) */}
        <div
          data-liner-header-end
          className={cx(
            "ml-auto flex min-w-0 flex-1 items-center justify-end gap-2",
            touch ? "basis-60" : "basis-48",
          )}
        >
          <LinerFind className={cx("flex-1", touch ? "max-w-80" : "max-w-60")} />
          {/* a second screen's way to the Library, which the window's rail is: at what the tab shows */}
          {onDisplayPage() && (
            <button
              type="button"
              data-liner-library
              aria-label="Show in the Library"
              onClick={() => openLibraryAt(placeOf(tab, subject, copy))}
              className={cx(markShape(true), "text-dim ring-edge2 motion-safe:active:scale-90")}
            >
              <Library size={19} />
            </button>
          )}
          {subject && <FollowMark subject={subject} />}
        </div>
      </header>
      {subject && tab === "gallery" ? (
        <GalleryTab />
      ) : finding ? null : subject && tab !== "gallery" ? (
        <Pages subject={subject} copy={copy} hold={hold} now={now} tab={tab} />
      ) : (
        <NothingToFollow />
      )}
    </div>
  );
}

/** THE WAY BACK IN THE WINDOW (0.20.0): a second screen's arrow (display/PageLiner SheetBack), in the
 *  margin before the title, which never moves for it, and gone where there is no step back. The
 *  Command-arrow's step exactly, its tip saying where it goes. */
function StepBack(): React.JSX.Element | null {
  const to = useStore((s) => {
    const back = s.navBackStack.at(-1);
    return back ? stepName(back, { screen: s.screen, linerHold: s.linerHold }) : null;
  });
  const goBack = useStore((s) => s.goBack);
  if (!to) return null;
  return (
    <button
      type="button"
      onClick={goBack}
      aria-label={`Back to ${to}`}
      data-tip={`Back to ${to} (${IS_MAC ? "⌘" : "Alt+"}←)`}
      data-liner-back
      // centered by its margins: a transform would put its tip under the panel
      className="no-drag tip-bottom tip-start absolute inset-y-0 right-full my-auto mr-1 grid h-7 w-6 place-items-center rounded-lg text-dim transition-colors hover:bg-veil2 hover:text-ink motion-safe:active:scale-90"
    >
      <ChevronLeft size={18} />
    </button>
  );
}

/** NOTHING TO FOLLOW (no track played this session): the screen empty-state idiom, Liner Notes'
 *  book over what fills it, which is any track from anywhere, not only an album. An input playing
 *  (the TV's, optical: lib/format input) has no notes and is named as the reason, never "nothing
 *  playing". The window's ways on lead to music; a second screen has its own, so none there. */
function NothingToFollow(): React.JSX.Element {
  const input = useStore((s) => {
    const meta = deriveNowPlaying(s.playState, s.nowPlaying);
    return meta.input ? meta.title : null;
  });
  const setScreen = useStore((s) => s.setScreen);
  return (
    <EmptyState
      icon={BookOpen}
      title={input ? `${input} has no liner notes` : "Nothing playing"}
      caption="Liner notes show up here for whatever plays, from the Library, the radio or another app."
      className="pb-16"
    >
      {!onDisplayPage() && (
        <EmptyActions
          actions={[
            { label: "Library", icon: Library, keyHint: "I", onClick: () => setScreen("library") },
            { label: "Radio", icon: RadioTower, keyHint: "R", onClick: () => setScreen("radio") },
          ]}
        />
      )}
    </EmptyState>
  );
}

/** A small round mark beside the find, its height and corners the find's: a finger's on a second
 *  screen. */
const markShape = (touch: boolean): string =>
  cx(
    "grid shrink-0 place-items-center ring-1",
    touch ? "h-11 w-11 rounded-full" : "h-8 w-8 rounded-lg",
  );

/** Whether the screen follows the music or holds the last thing played; held on an album or an
 *  artist from their page, the way to what's playing. One small mark beside the find, a map's
 *  target: following, the filled mark in gold, as what's playing is (and the open tab's
 *  line, liner/ContentsTabs); held, the hollow one, a button to what's playing, on the tab
 *  being read; nothing playing, the filled mark dim, the last thing played shown. Its words, a tip
 *  and its label, say what is shown or gone to: "Follow" read as a switch it isn't. */
function FollowMark({ subject }: { subject: LinerSubject }): React.JSX.Element {
  const setLinerHold = useStore((s) => s.setLinerHold);
  const touch = touchSized();
  const mark = cx(markShape(touch), "tip-bottom tip-end");
  const size = touch ? 19 : 15;
  if (subject.held)
    return (
      <button
        type="button"
        onClick={() => setLinerHold(null)}
        data-liner-following="held"
        data-tip="Go to what's playing"
        aria-label="Go to what's playing"
        className={cx(
          mark,
          "text-dim ring-edge2 transition-colors hover:text-accent hover:ring-accent/50 motion-safe:active:scale-90",
        )}
      >
        <Locate size={size} />
      </button>
    );
  const label = subject.playing ? "Showing what's playing" : "Last played";
  return (
    <span
      role="img"
      data-liner-following={subject.playing ? "playing" : "last"}
      data-tip={label}
      aria-label={label}
      className={cx(mark, subject.playing ? "text-gold ring-gold/40" : "text-faint ring-edge2")}
    >
      <LocateFixed size={size} />
    </span>
  );
}

/**
 * The artist's, the album's and the track's pages: one column from the left, as wide as reads well, the whole
 * screen scrolling. What the screen asks once for all of them (the settle, the record, the
 * measuring on opening) is asked here, so a change of tab asks nothing again.
 */
function Pages({
  subject,
  copy,
  hold,
  now,
  tab,
}: {
  subject: LinerSubject;
  copy: TrackOnCopy | null;
  /** What the page drawn is held on (useLinerSubject). */
  hold: LinerHold | null;
  /** What the music is on, whatever the screen holds. */
  now: NowOn;
  tab: Exclude<LinerTab, "gallery">;
}): React.JSX.Element {
  // one settle for everything the screen asks the world (useSubjectSettled)
  const settled = useSubjectSettled(subject);
  const record = useLinerRecord(subject, copy, settled);
  // the album's notes, for the Album tab alone, by its matched release once that lands
  const about = useAlbumAbout(
    subject,
    copy,
    settled && tab === "album",
    record?.state.match?.release,
  );
  // an album the library doesn't have: what MusicBrainz lists of it, asked once for the page
  const missing = useMissingAlbum(subject, copy);
  // its credits and places are its own read's; a library copy's are asked as ever (undefined)
  const elsewhere = subject.group != null && !copy;
  // its tracks measured on opening, so every figure arrives (the pass while it plays, or a sweep)
  const measuring = useMeasureOnOpen(copy, settled);
  const notesOn = useStore((s) => s.settings.artistInfo);
  const page = useRef<HTMLDivElement>(null);
  // A PAGE SHOWN AGAIN DRAWS WHOLE AT ONCE (back to an artist from one of their albums, a tab
  // turned back to): what it already has (lib/rememberedAnswers) is there in its first frame, so
  // the arrivals' easing (Arriving: .liner-arrive, .liner-arrives, their own keyframes) is
  // finished before that frame is painted; only what lands afterwards eases in.
  const shown = [
    tab,
    subject.held ?? "following",
    nameKey(subject.artist ?? ""),
    nameKey(subject.album ?? ""),
    tab === "track" ? nameKey(subject.title ?? "") : "",
  ].join("|");
  useLayoutEffect(() => {
    for (const a of page.current?.getAnimations?.({ subtree: true }) ?? [])
      if (a instanceof CSSAnimation && a.animationName === "liner-arrive") a.finish();
  }, [shown]);
  // where each spot was left, the page back there on Back and Forward (useSpotScroll): the
  // window's screen scrolls as a whole, a second screen's panel inside its own edges
  const panel = useRef<HTMLDivElement>(null);
  // a spot followed is keyed by what it shows (one key for every album followed landed a swipe back
  // at another album's offset)
  useSpotScroll(
    onDisplayPage() ? panel : page,
    hold
      ? `${tab}|${holdKey(hold)}`
      : `${tab}|following|${nameKey(subject.artist ?? "")}|${nameKey(subject.album ?? "")}${
          tab === "track" ? `|${nameKey(subject.title ?? "")}` : ""
        }`,
    linerPageOf(tab, subject, copy),
    hold == null,
  );
  return (
    <div
      ref={page}
      className={cx(
        // on a second screen the panel scrolls inside its own rounded edges, the whole of it
        // always in view; in the window the screen scrolls, the panel with it
        onDisplayPage()
          ? "flex-1 min-h-0 flex flex-col pb-[max(1.25rem,env(safe-area-inset-bottom,0px))]"
          : "flex-1 min-h-0 overflow-y-auto pb-10",
        gutter(),
      )}
      data-liner-page={tab}
    >
      {/* on a second screen the panel is a frame that holds still around a body that scrolls,
          the body fading at each end inside the frame as the Library's and Radio's lists do
          (styles.css fade-edges), so the frame's edge and glass stay whole */}
      <div
        ref={onDisplayPage() ? undefined : panel}
        className={cx(
          "flex flex-col",
          PANEL_ON_SHEET,
          onDisplayPage()
            ? "max-w-[820px] w-full min-h-0 overflow-hidden"
            : cx("relative max-w-(--screen-width) gap-5 p-[22px]", TEXT_MEASURE),
        )}
        data-liner-panel
        data-width-column
      >
        <PanelBody bodyRef={panel}>
          {tab === "track" && (
            <>
              <ThisTrack
                subject={subject}
                copy={copy}
                missing={missing}
                made={<WhereMade subject={subject} copy={copy} record={record} track />}
              />
              {/* your own listening last, as the Album and Artist tabs end */}
              <TrackListening subject={subject} copy={copy} />
            </>
          )}
          {tab === "album" && (
            <RecordLeaf
              subject={subject}
              copy={copy}
              record={record}
              missing={missing}
              measuring={measuring}
              under={<AlbumStars info={about.notes.info} />}
              beside={<AlbumAbout subject={subject} copy={copy} about={about} />}
              after={
                // its tracks, how it was received, who made it and where, its editions, then where it
                // leads (0.20.0)
                <>
                  {/* an album the library doesn't have: its tracks, and its versions in their place
                      below, from MusicBrainz */}
                  {elsewhere && <MissingAlbum subject={subject} found={missing} />}
                  <AlbumLoudness subject={subject} copy={copy} />
                  <AlbumSingles subject={subject} copy={copy} />
                  <ListsAndAwards info={about.notes.info} />
                  <CreditGrid
                    subject={subject}
                    copy={copy}
                    record={record}
                    given={elsewhere ? (missing ?? null) : undefined}
                  />
                  <WhereMade
                    subject={subject}
                    copy={copy}
                    record={record}
                    given={elsewhere ? (missing?.places ?? null) : undefined}
                  />
                  {copy && <ThisPressing subject={subject} copy={copy} record={record ?? null} />}
                  {elsewhere && missing && <VersionsList versions={missing.versions} />}
                  <AlbumVersions subject={subject} copy={copy} record={record} />
                  <RelatedAlbums info={about.notes.info} />
                  <SoundsLike subject={subject} copy={copy} />
                  {/* your own listening last: the album's story first (0.18.0) */}
                  {(copy?.album.title ?? subject.album) && !(subject.group && !copy) && (
                    <YourListening
                      album={{
                        title: copy?.album.title ?? subject.album ?? "",
                        artist: copy?.album.artist ?? subject.artist,
                        tracks: copy?.tracks,
                      }}
                    />
                  )}
                </>
              }
            />
          )}
          {tab === "artist" &&
            (notesOn ? (
              <TheArtist
                subject={subject}
                now={now}
                settled={settled}
                fallback={(name, unanswered) =>
                  name ? (
                    <>
                      {unanswered}
                      <LocalArtist name={name} subject={subject} />
                    </>
                  ) : (
                    unanswered
                  )
                }
              />
            ) : (
              subject.artist && <LocalArtist name={subject.artist} subject={subject} />
            ))}
          {/* Liner notes off: what the tabs could show, and where to turn it on (LinerHint) */}
          {!notesOn && <LinerHint id="notes-off" />}
        </PanelBody>
        {/* after the sections, the first of which is told by its place (Part) */}
        {!onDisplayPage() && <WidthEdge of="linerNotes" framed />}
      </div>
    </div>
  );
}

/** The panel's sections: in the window straight in the panel, which scrolls with the screen; on a
 *  second screen in the body that scrolls inside the frame, clear of each end's fade at rest (its
 *  22px in, past the 16px and 20px ramps). */
function PanelBody({
  bodyRef,
  children,
}: {
  bodyRef: React.RefObject<HTMLDivElement | null>;
  children: React.ReactNode;
}): React.JSX.Element {
  if (!onDisplayPage()) return <>{children}</>;
  return (
    <div
      ref={bodyRef}
      data-liner-panel-body
      className="fade-edges flex min-h-0 flex-col gap-5 overflow-y-auto overscroll-contain p-[22px] [--fade-top-solid:16px] [--fade-bottom:20px]"
    >
      {children}
    </div>
  );
}

/** The artist as the app knows them without asking anyone: their albums in the library and your
 *  listening (Liner notes off, or nothing known of them). */
function LocalArtist({
  name,
  subject,
}: {
  name: string;
  subject: LinerSubject;
}): React.JSX.Element {
  return (
    <>
      <ArtistShelf name={name} head={subject} />
      <AppearsOn name={name} />
      <YourListening artist={name} />
    </>
  );
}

/** The screen's sides: the window's gutter, and on a second screen (wider than the window's
 *  column, read from further away) the same column centered, the header over it, rather than the
 *  text stretched to lines too long to read. */
const gutter = (): string => (touchSized() ? SHEET_COLUMN : "px-8");
/** The header's on a second screen: the column's, with room at the right for the page's close. */
const headerGutterOnPage = SHEET_HEAD_COLUMN;

/** A Liner Notes spot's hold, as a key: the album held (its server and id), the artist or the track
 *  held, or the music followed. */
function holdKey(hold: LinerHold | null): string {
  if (!hold) return "following";
  if ("track" in hold) return `track:${trackNames(hold.track)}`;
  return "album" in hold
    ? `album:${hold.album.serverUdn ?? ""}|${hold.album.id}`
    : `artist:${hold.mbid ?? nameKey(hold.artist)}`;
}

/** Where each spot was left, the most recent hundred. */
const spotScrolls = new Lru<string, number>(100);
/** The spot last shown, so the screen opened again on it returns to where it was left. */
let lastSpot: string | null = null;
/** How long a returned-to page keeps trying for its place while what it holds still arrives. */
const RETURN_MS = 1500;

/**
 * BACK TO WHERE IT WAS LEFT (0.18.0): each spot of the screen (a tab and what it holds) keeps how
 * far it was scrolled as it scrolls; arriving by Back or Forward (the window's Command-arrows, a
 * second screen's swipe) it is scrolled there again, as it is when the screen is opened again on
 * the spot it showed last; arriving any other way (a cover, a name, a tab chosen) it starts at its
 * top. THE MUSIC FOLLOWED STAYS WHERE IT IS WHILE THE PAGE IS THE SAME (0.20.0, liner/linerPage): a
 * track on the album's other disc, or the first tapped on an album only looked at so far, changes
 * the spot's name and not the page, which had gone to its top. What it holds may still be arriving,
 * so it keeps trying for a moment until the page is long enough. Both are layout effects, in this
 * order: the last spot's listener goes before this one is scrolled, so the move never writes over
 * the place it left. Every choice is read again on each run (StrictMode runs an effect twice on
 * mount), never spent by the first.
 */
function useSpotScroll(
  ref: React.RefObject<HTMLDivElement | null>,
  spot: string,
  page: LinerPage,
  /** The page follows the music; one held was chosen, so it starts at its top. */
  follows: boolean,
): void {
  // the spot the screen opened on, the spot shown before it opened, and whether it has moved on
  const openedAt = useRef(spot);
  const shownBefore = useRef(lastSpot);
  const movedOn = useRef(false);
  // the page as it last stood, by the spot it was; the one drawn now, kept current before the
  // scroll below compares them; and whether this spot carries the page on
  const stood = useRef({ spot, page });
  const drawn = useRef({ page, follows });
  const carriesOn = useRef(false);
  useLayoutEffect(() => {
    drawn.current = { page, follows };
  });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const keep = (): void => {
      spotScrolls.set(spot, el.scrollTop);
    };
    el.addEventListener("scroll", keep, { passive: true });
    return () => el.removeEventListener("scroll", keep);
  }, [ref, spot]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (stood.current.spot !== spot)
      carriesOn.current = drawn.current.follows && samePage(stood.current.page, drawn.current.page);
    if (!el) return;
    if (spot !== openedAt.current) movedOn.current = true;
    // back where it was by Back or Forward, or opened again on the spot it showed last (the screen
    // left and come back to, a second screen's Liner Notes closed and reopened)
    const reopened = !movedOn.current && spot === shownBefore.current;
    const returning = useStore.getState().arrivedByHistory || reopened;
    lastSpot = spot;
    if (carriesOn.current) {
      spotScrolls.set(spot, el.scrollTop);
      return;
    }
    const want = returning ? (spotScrolls.peek(spot) ?? 0) : 0;
    el.scrollTop = want;
    if (want === 0 || el.scrollTop >= want - 1) return;
    const until = Date.now() + RETURN_MS;
    const t = window.setInterval(() => {
      el.scrollTop = want;
      if (el.scrollTop >= want - 1 || Date.now() > until) window.clearInterval(t);
    }, 100);
    return () => window.clearInterval(t);
  }, [ref, spot]);
  // after the scroll above has compared them: the copy found late, say, is the same spot's
  useLayoutEffect(() => {
    stood.current = { spot, page };
  });
}
