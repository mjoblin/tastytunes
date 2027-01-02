import { useMemo, useState } from "react";
import { Disc3, RadioTower, RotateCw } from "lucide-react";
import type {
  AlbumInfo,
  AlbumNotesRef,
  AlbumOfGroup,
  BandMember,
  TrackOnCopy,
} from "@shared/model";
import { artistNotes } from "@shared/artistNotes";
import { genresTogether } from "@shared/genres";
import { mbIdIn } from "@shared/mbid";
import { useStore } from "@/store";
import { FACT_SEP } from "@/lib/mediaFacts";
import { cx } from "@/lib/format";
import { albumIdentity } from "@/lib/albumIdentity";
import { useGenreDoors, useGenresOf } from "@/lib/libraryGenres";
import { fromNode } from "@/lib/mediaRef";
import { NameLine, NameLink } from "@/components/media/NameLine";
import { OwnLinkChips, refreshArtistAbout, useArtistAbout } from "@/components/media/ArtistAbout";
import { HeaderChip } from "@/components/chrome/Chrome";
import { onDisplayPage } from "@/lib/onDisplayPage";
import {
  notesQueryOf,
  useAlbumNotes,
  useTrackNotes,
  type Notes,
} from "@/components/notes/useNotes";
import {
  AlbumGenres,
  AlbumNotesText,
  ArtistNotesText,
  hasLinks,
  NOTES_CHIP,
  NotesLinkChips,
  PartialNote,
  UnansweredNote,
  TrackCredits,
  TrackLead,
  trackLinks,
} from "@/components/notes/NotesText";
import { HeldMeasures, TrackMeasures } from "./TrackMeasures";
import { LinerTitle } from "./LinerTitle";
import { LINER_LEAF } from "./titles";
import { ArtistPortrait } from "./ArtistPortrait";
import { AlbumRun } from "./AlbumRun";
import { TrackLyrics } from "./TrackLyrics";
import { TrackPlay } from "./TrackPlay";
import { TrackAfter, TrackSteps } from "./TrackSteps";
import { trackPlace, type TrackPlace } from "./trackPlace";
import { AlbumRidge, ridgeDrawn, useAlbumLoudness } from "./AlbumRidge";
import { ArtistRun, useArtistDiscography } from "./ArtistRun";
import { BandChart } from "./BandChart";
import { AppearsOn } from "./AppearsOn";
import { ArtistShelf } from "./ArtistShelf";
import { albumCoreKey } from "@shared/songNotes";
import { PageHeart } from "./PageHeart";
import { YourListening } from "./YourListening";
import { Influences } from "./Influences";
import { WorkedWith } from "./WorkedWith";
import { SimilarArtists } from "./SimilarArtists";
import { TopSongs } from "./TopSongs";
import { ArtistReleases } from "./ArtistReleases";
import { useLeadingNames } from "./LeadingNames";
import { Lineage } from "./Lineage";
import { CoveredBy } from "./CoveredBy";
import { MemberBands } from "./MemberBands";
import { LinerPicture } from "./LinerPicture";
import { useLinerCover } from "./useLinerCover";
import { playingAlbum } from "./playingAlbum";
import type { LinerSubject, NowOn } from "./useLinerSubject";
import { AskingLine } from "./Arriving";
import { useArtistGo } from "./useArtistGo";
import { shownPersonName } from "./personName";
import { showsAlbumFacts } from "./albumFacts";
import { AlongsideLine, useCreditArtist } from "./CreditArtist";
import { useLibraryTheirs } from "./libraryTheirs";
import { useHeldAlbums } from "./heldAlbums";

/**
 * WHAT IS WRITTEN ABOUT IT (0.18.0, Liner Notes step 3; a tab each since the architecture calls):
 * the track, the album and the artist, each as Now Playing's Liner notes panel words it and from the same
 * saved answer (components/notes: one asking home, one wording home, the panel's own rule for the
 * names asked by), between the parts the app measures itself. A fact that is missing shows
 * nothing here, not even a line saying so; with Liner notes off, only what the app holds.
 */

const NO_TRACKS: never[] = [];
const NO_LINEUP: readonly BandMember[] = [];

/** A section of the leaf, a rule above all but the leaf's first. No heading: a tab says whose it
 *  is, and its first lines name it. */
function Part({
  children,
  arrives = false,
  ...data
}: {
  children: React.ReactNode;
  /** Its parts after the first ease in as they land (Arriving), none of them a placeholder's
   *  heading: the Track tab's, its notes, measures and lyrics coming in under its head. */
  arrives?: boolean;
  [data: `data-${string}`]: string | boolean | undefined;
}): React.JSX.Element {
  return (
    <section
      className={cx(
        "flex flex-col gap-3 not-first:pt-5 not-first:mt-6 not-first:border-t not-first:border-edge",
        arrives && "liner-arrives",
      )}
      {...data}
    >
      {children}
    </section>
  );
}

/** A section's links out, in a row. */
function LinkRow({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-1">{children}</div>;
}

/** REFRESH DETAILS, at the end of each tab's links (0.18.0; the Liner notes panel these tabs took the
 *  place of had it): what is written is asked again past what is kept, for an article or a credit
 *  corrected since, the notes standing meanwhile and the arrow turning. The window's alone: a second
 *  screen's reads never ask past it (main/app/guard pageRead). */
function RefreshDetails({
  busy,
  onRefresh,
}: {
  busy: boolean;
  onRefresh(): void;
}): React.JSX.Element | null {
  if (onDisplayPage()) return null;
  return (
    <HeaderChip
      onClick={onRefresh}
      disabled={busy}
      aria-label="Refresh details"
      data-tip="Refresh details"
      data-liner-refresh
      className={cx("tip-top disabled:opacity-60", NOTES_CHIP)}
    >
      {/* a line of the chips' text beside the arrow (an empty one), so it is a chip's height on a
          row of its own too, where stretching to the row left it half that */}
      <span className="flex items-center">
        {"\u200b"}
        <RotateCw size={11} className={cx(busy && "motion-safe:animate-spin")} />
      </span>
    </HeaderChip>
  );
}

/** The track's cover beside its title, its artist and album under it, the names going to their
 *  Library pages as names do everywhere (decision 0012): the album to the track on it. */
function TrackHead({
  subject,
  copy,
  place,
  links,
}: {
  subject: LinerSubject;
  copy: TrackOnCopy | null;
  /** Where it stands on its album, for the arrows either side of it. */
  place: TrackPlace | null;
  /** Its links out, under the names: to hand at the top, and a line's height. */
  links?: React.ReactNode;
}): React.JSX.Element {
  const cover = useLinerCover(subject, copy);
  const track = copy?.tracks[copy.at];
  const ref = useMemo(() => (track ? fromNode(track) : null), [track]);
  return (
    <div className="flex items-start gap-5 min-w-0 @max-[560px]:flex-wrap">
      <div
        className="relative shrink-0 w-[112px] aspect-square rounded-lg overflow-hidden ring-1 ring-edge2 bg-raised shadow-[0_12px_32px_rgb(0_0_0/0.38)] page-lift-card"
        data-liner-track-cover
      >
        <LinerPicture
          {...cover}
          mark={
            subject.isRadio ? (
              <RadioTower size={34} strokeWidth={1} className="text-faint" />
            ) : (
              <Disc3 size={34} strokeWidth={1} className="text-faint" />
            )
          }
        />
      </div>
      <div
        className={cx(
          "flex flex-1 flex-col gap-1.5 min-w-0",
          // a phone's words take the row beside the cover, the arrows and the heart the one under it
          place && "@max-[560px]:basis-[calc(100%-112px-1.25rem)]",
        )}
      >
        <LinerTitle subject={subject}>{subject.title}</LinerTitle>
        {(subject.artist || subject.album) && (
          <div className="text-[13px] text-dim" data-liner-track-names>
            {subject.isRadio ? (
              [subject.artist, subject.album].filter(Boolean).join(FACT_SEP)
            ) : (
              <NameLine artist={subject.artist} album={subject.album} ref={ref} wraps />
            )}
          </div>
        )}
        {links}
      </div>
      {place && <TrackSteps place={place} />}
      {/* a second screen's heart, at the end of the head whether the track plays or is held (the
          window's is beside the song in its playback bar, always there); renders nothing here */}
      {subject.playing ? <PageHeart of="playing" /> : track && <PageHeart of={track} />}
    </div>
  );
}

/** The names asked by: the subject's, with Liner notes on. */
function useAskedNames(subject: LinerSubject): LinerSubject["notes"] | null {
  const on = useStore((s) => s.settings.artistInfo);
  return on && !subject.isRadio ? subject.notes : null;
}

export function ThisTrack({
  subject,
  copy,
  missing,
  made,
}: {
  subject: LinerSubject;
  /** The copy the track is on, its place among the tracks (for its head). */
  copy: TrackOnCopy | null;
  /** Its album as MusicBrainz lists it, where the library doesn't have it (useMissingAlbum). */
  missing: AlbumOfGroup | null | undefined;
  /** Where it was made, which stands with who made it. */
  made?: React.ReactNode;
}): React.JSX.Element {
  const names = useAskedNames(subject);
  const query = names ? notesQueryOf(names) : null;
  const [round, setRound] = useState(0);
  const track = useTrackNotes(query, { active: query != null, refresh: round });
  const info = track.status === "ready" ? track.info : null;
  const links = names
    ? trackLinks(info, { artist: names.artist, title: names.title, duration: names.duration })
    : {};
  const leading = useLeadingNames(info, subject.album);
  const live = subject.playing && !subject.isRadio;
  // a track opened from its menu while something else plays, on the library's copy of it
  const held = subject.held === "track" ? (copy?.tracks[copy.at] ?? null) : null;
  const place = useMemo(() => trackPlace(subject, copy, missing), [subject, copy, missing]);
  return (
    <Part data-liner-track arrives>
      <TrackHead
        subject={subject}
        copy={copy}
        place={place}
        links={
          hasLinks(links) ? (
            <LinkRow>
              <NotesLinkChips
                links={links}
                streaming={
                  names?.artist && names.title
                    ? { kind: "track", artist: names.artist, title: names.title, id: null }
                    : null
                }
              />
              <RefreshDetails busy={track.refreshing} onRefresh={() => setRound((r) => r + 1)} />
            </LinkRow>
          ) : null
        }
      />
      {/* the line under the head while the track's notes are asked (Arriving) */}
      {query && track.status === "loading" && <AskingLine data-liner-track-asking />}
      {/* MusicBrainz never answered: said, never left blank as if nothing were on record */}
      {query && track.unanswered && (
        <UnansweredNote again={track.unanswered === "again"} className="pt-2" />
      )}
      {info && <TrackLead info={info} album={names?.album ?? null} />}
      {live && <TrackMeasures />}
      {held && copy && <TrackPlay key={`${held.serverUdn ?? ""}|${held.id}`} copy={copy} />}
      {held && <HeldMeasures track={held} />}
      {/* over the credits, being what a track is opened for more often. One box whether they are asked
          for or here, so their heading eases in once */}
      <div className="empty:hidden">
        <TrackLyrics
          subject={subject}
          after={place?.after ? <TrackAfter to={place.after} /> : null}
        />
      </div>
      {info && (
        <TrackCredits
          info={info}
          name={leading.name}
          quiet
          className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-x-6 gap-y-2 pt-3"
        />
      )}
      {track.partial && <PartialNote className="pt-2" />}
      {leading.open}
      {made}
      {/* where the song came from and who did it since, under its own words */}
      {info && <Lineage info={info} subject={subject} />}
      {info && <CoveredBy info={info} subject={subject} />}
    </Part>
  );
}

/** What the Album tab knows of its album: the notes asked for, and asking for them again. Asked once
 *  for the tab, so what is written beside the cover (AlbumAbout) and the sections after the tracks
 *  (AlbumStanding) read one answer. */
export interface AlbumAsked {
  names: ReturnType<typeof useAskedNames>;
  notes: Notes<AlbumInfo>;
  refresh(): void;
}

export function useAlbumAbout(
  subject: LinerSubject,
  copy: TrackOnCopy | null,
  /** The tab is showing, and its subject has stood long enough to ask about (useSubjectSettled). */
  settled: boolean,
  /** The copy's matched release, so its notes are asked again by its group once it lands. */
  release?: string | null,
): AlbumAsked {
  const names = useAskedNames(subject);
  // the copy shown, so a matched one's notes are its release group's (main reads them so)
  const udn = copy?.album.serverUdn;
  const query = names ? notesQueryOf(names) : null;
  const ref: AlbumNotesRef | undefined =
    copy && udn
      ? { album: { serverUdn: udn, id: copy.album.id } }
      : subject.group
        ? // an album the library doesn't have, held by its release group: read by it, since a search
          // on its names finds the best known album of that name
          { group: subject.group }
        : query
          ? { playing: query }
          : undefined;
  const [round, setRound] = useState(0);
  const notes = useAlbumNotes(names?.artist ?? null, names?.album ?? null, {
    active: settled && !!names?.artist && !!names.album,
    refresh: round,
    ref,
    of: albumIdentity(subject, copy),
    release,
  });
  return { names, notes, refresh: () => setRound((r) => r + 1) };
}

const NO_GENRES: readonly string[] = [];

/** What is written about the album, beside its cover on the Album tab: its links, its
 *  summary and facts; where MusicBrainz has no such album, a line saying so. */
export function AlbumAbout({
  subject,
  copy,
  about,
}: {
  subject: LinerSubject;
  copy: TrackOnCopy | null;
  about: AlbumAsked;
}): React.JSX.Element | null {
  const { names, notes: asked, refresh } = about;
  const notesOn = useStore((s) => s.settings.artistInfo);
  const info = asked.status === "ready" ? asked.info : null;
  // what MusicBrainz says of it, and a library album's own tags beside that, by the one rule
  const held = useGenresOf(copy?.album ?? null, "album");
  const genres = useMemo(() => genresTogether(info?.genres ?? NO_GENRES, held), [info, held]);
  const genreDoor = useGenreDoors(
    genres,
    copy?.album.title ?? names?.album ?? null,
    copy?.album.artist ?? names?.artist ?? null,
  );
  const genresRow = genres.length > 0 ? <AlbumGenres genres={genres} door={genreDoor} /> : null;
  // the line where the notes will be, while they are asked (Arriving)
  if (asked.status === "loading" && names?.artist && names.album)
    return <AskingLine className="pt-3" data-liner-album-asking />;
  // MusicBrainz never answered: said, never left blank as if nothing were on record
  const unanswered = asked.unanswered ? (
    <UnansweredNote again={asked.unanswered === "again"} className="pt-3" />
  ) : null;
  // NOTHING OF ITS OWN, SAID (0.20.0): an album MusicBrainz has under no name it was asked by left
  // the tab empty, with no word why and no way to ask again; what it can still do stands, a look in
  // the streaming services and, for one held by its release group, its place in the discography
  if (!info) {
    if (!notesOn || !names?.artist || !names.album)
      return genresRow ? (
        <div className="liner-arrive flex flex-col gap-2 pt-1" data-liner-album>
          {genresRow}
          {unanswered}
        </div>
      ) : (
        unanswered
      );
    const nowhere = asked.status === "none" && !unanswered;
    return (
      <div className="liner-arrive flex flex-col gap-2 pt-1" data-liner-album>
        <LinkRow>
          <NotesLinkChips
            links={{}}
            streaming={{
              kind: "album",
              artist: names.artist,
              title: names.album,
              id: subject.group ?? null,
            }}
          />
          <RefreshDetails busy={asked.refreshing} onRefresh={refresh} />
        </LinkRow>
        {genresRow}
        {unanswered}
        {nowhere && !subject.group && (
          <p className="text-[12.5px] text-faint" data-liner-album-nowhere>
            This album wasn&apos;t found on MusicBrainz.
          </p>
        )}
        {subject.group && !copy && <AlbumRun subject={subject} info={null} copy={null} />}
      </div>
    );
  }
  return (
    <div className="liner-arrive flex flex-col gap-2 pt-1" data-liner-album>
      {/* its links first, to hand at the top as on every tab */}
      <LinkRow>
        <NotesLinkChips
          links={{ wikipedia: info.wikipediaUrl, musicbrainz: info.musicbrainzUrl }}
          streaming={{
            kind: "album",
            artist: names?.artist ?? "",
            title: info.title || (names?.album ?? ""),
            id: mbIdIn(info.musicbrainzUrl, "release-group"),
            edition: names?.album,
          }}
        />
        <RefreshDetails busy={asked.refreshing} onRefresh={refresh} />
      </LinkRow>
      {/* the year and label are the etched line's where there is a library copy to etch, the notes'
          own line where there isn't (an album only played, not held); the albums around it the
          run's (AlbumRun) */}
      <AlbumNotesText
        info={info}
        quiet
        // the facts line where it says something new (components/liner/albumFacts)
        facts={showsAlbumFacts(!!copy, info)}
        genres={genresRow}
      />
      {asked.partial && <PartialNote />}
      <AlbumRun
        subject={subject}
        info={info}
        copy={copy ? { serverUdn: copy.album.serverUdn ?? null, id: copy.album.id } : null}
      />
    </div>
  );
}

/** The shape of every track (each one's loudness), after its tracks on the Album tab; nothing until a
 *  track is measured. */
export function AlbumLoudness({
  subject,
  copy,
}: {
  subject: LinerSubject;
  copy: TrackOnCopy | null;
}): React.JSX.Element | null {
  const lines = useAlbumLoudness(copy?.tracks ?? NO_TRACKS);
  const ridge = ridgeDrawn(copy, lines);
  if (!copy || !ridge) return null;
  return (
    <div className="pt-2" data-liner-album-loudness>
      <AlbumRidge subject={subject} copy={copy} lines={lines} />
    </div>
  );
}

export function TheArtist({
  subject,
  now,
  settled,
  fallback,
}: {
  subject: LinerSubject;
  /** What the music is on, which says which of their albums is playing. */
  now: NowOn;
  /** The subject has stood long enough to ask about (useSubjectSettled). */
  settled: boolean;
  /** Shown when nothing is known of the artist (MusicBrainz names no one, or couldn't be asked):
   *  the Artist tab's their albums in the library, by the name the tab is about, with the line that
   *  says MusicBrainz didn't answer under their name when that is why. */
  fallback?: (name: string | null, unanswered: React.ReactNode) => React.ReactNode;
}): React.JSX.Element | null {
  const names = useAskedNames(subject);
  // a compilation held has no artist to write about ("Various Artists" and the like)
  const credit = subject.compilation ? null : (names?.artist ?? null);
  // held by their MusicBrainz id (a name in credits or a lineup, S338): every lookup asks by it
  const mbid = subject.artistId ?? null;
  // a credit of several names is about the artist main finds for it on the playing album
  // (CreditArtist), every part below asking by that one name; nothing asked until it is known
  const shared = useCreditArtist(subject, credit, mbid);
  const resolving = credit != null && !mbid && shared === undefined;
  const name = shared?.artist ?? credit;
  const about = useArtistAbout(name ?? "", settled && !!name && !resolving, mbid);
  const { status, info } = about;
  const [refreshing, setRefreshing] = useState(false);
  const discography = useArtistDiscography(subject, resolving ? null : name);
  // still on its way while the credit's artist is found, never none: the library's own albums alone
  // stood in for it until then
  const albums = resolving ? undefined : discography.value;
  const albumsUnanswered = discography.unanswered;
  // held by id, a namesake's library albums, connections and plays never show under them
  const { theirs: libraryTheirs, sure } = useLibraryTheirs(subject, name, mbid);
  // THE LIBRARY'S OWN, AT ONCE (0.20.0): what it has of theirs stands in the discography while
  // MusicBrainz is asked, or where it never answered; none while the credit's artist is still being
  // found, nor of a namesake's
  const held = useHeldAlbums(
    libraryTheirs && !resolving && (albums === undefined || albumsUnanswered) ? name : null,
  );
  // the album of theirs that is playing, in gold on the shelf and the timeline, whether the library
  // has it or not
  const playing = playingAlbum(albums ?? held, now, name ?? "", !libraryTheirs)?.id ?? null;
  // whether the library has a page for them, for where their name leads (useArtistGo)
  const artistGo = useArtistGo();
  // the library's copies the discography already shows (by server and id), left off the shelf,
  // and the titles it marks where no unmarked album of the list shares one: another copy of an album
  // shown marked isn't "also" in the library (a second server's copy), while a title several of
  // the list's albums have keeps its copies on the shelf (Weezer's)
  const shown = useMemo(
    () =>
      new Set((albums ?? []).flatMap((a) => (a.copy ? [`${a.copy.serverUdn}|${a.copy.id}`] : []))),
    [albums],
  );
  const shownTitles = useMemo(() => {
    const unmarked = new Set(
      (albums ?? []).filter((a) => !a.copy).map((a) => albumCoreKey(a.title)),
    );
    return new Set(
      (albums ?? [])
        .filter((a) => a.copy)
        .map((a) => albumCoreKey(a.title))
        .filter((k) => !unmarked.has(k)),
    );
  }, [albums]);
  // never answered: said, never left blank as if nothing were on record
  const unanswered = about.unanswered ? (
    <UnansweredNote again={about.unanswered === "again"} />
  ) : null;
  // whether their albums can show before anything is known of them: the library's, or all of them
  const early = held.length > 0 || !!albums?.length;
  if (!name || (status === "none" && !(unanswered && early))) {
    return <>{fallback?.(name ?? subject.artist ?? null, unanswered) ?? unanswered}</>;
  }
  const byId = mbid ? { id: mbid, image: info?.image ?? null, theirs: sure } : null;
  const portraitNotes = { asking: status === "loading", image: info?.image ?? null };
  // their name at once, the line under it while what is known of them is asked (Arriving), and the
  // albums that need no waiting for; the same parts in the same places as below, so what is drawn
  // here stays as the rest lands
  if (status !== "ready" || !info)
    return (
      <Part data-liner-artist-asking>
        <div className={LINER_LEAF}>
          <ArtistPortrait name={name} byId={byId} notes={portraitNotes} />
          <div className="flex flex-col gap-3 min-w-0">
            <LinerTitle subject={subject}>{name}</LinerTitle>
            {unanswered ?? <AskingLine key={name} />}
          </div>
        </div>
        {early && (
          <ArtistRun
            albums={albums}
            unanswered={albumsUnanswered}
            held={held}
            saidAbove
            artist={name}
            artistId={mbid}
            playing={playing}
          />
        )}
        {unanswered && libraryTheirs && <AppearsOn name={name} now={now} />}
        {unanswered && libraryTheirs && <YourListening artist={name} />}
      </Part>
    );
  // held by id, their answer's name for what is opened from here (shownPersonName): a missing
  // album held from their shelf or chart names them as the title does, not as the credit did
  const shownName = shownPersonName(name, mbid, info);
  return (
    <Part data-liner-artist>
      {/* their picture where the Album tab's cover is, and at its size (LINER_LEAF), what is said
          of them beside it */}
      <div className={LINER_LEAF}>
        <ArtistPortrait name={name} byId={byId} notes={portraitNotes} />
        <div className="flex flex-col gap-3 min-w-0">
          <ArtistNotesText
            info={info}
            name={name}
            mbid={mbid}
            quiet
            arrives
            head={
              <>
                <LinerTitle subject={subject} data-liner-artist-name>
                  {/* names navigate (decision 0012): the artist's to their page in the Library, where
                    the library has one; else this is their page, the name as words */}
                  {/* held by id, the name is words: a Library page by the name may be a namesake's */}
                  {!mbid && artistGo.has(name) ? (
                    <NameLink
                      kind="artist"
                      name={name}
                      className="text-left hover:underline decoration-1 decoration-accent/50 underline-offset-[6px]"
                      data-liner-name="artist"
                    >
                      {info.name}
                    </NameLink>
                  ) : (
                    info.name
                  )}
                </LinerTitle>
                {/* a shared credit's other names under the artist's (CreditArtist) */}
                {shared?.alongside.length ? <AlongsideLine names={shared.alongside} /> : null}
              </>
            }
            // its links between the facts and the summary, near the top as on every tab, and parting
            // the two runs of text
            links={
              <>
                <ArtistReleases name={name} subject={subject} />
                <LinkRow>
                  <NotesLinkChips
                    links={{ wikipedia: info.wikipediaUrl, musicbrainz: info.musicbrainzUrl }}
                    streaming={{
                      kind: "artist",
                      artist: info.name,
                      title: "",
                      id: mbIdIn(info.musicbrainzUrl, "artist"),
                    }}
                  >
                    <OwnLinkChips info={info} />
                  </NotesLinkChips>
                  <RefreshDetails
                    busy={refreshing}
                    onRefresh={() => {
                      setRefreshing(true);
                      void refreshArtistAbout(name, mbid).finally(() => setRefreshing(false));
                    }}
                  />
                </LinkRow>
              </>
            }
          />
          {about.partial && <PartialNote />}
        </div>
      </div>
      <ArtistRun
        albums={albums}
        unanswered={albumsUnanswered}
        held={held}
        artist={shownName}
        artistId={mbid}
        playing={playing}
      />
      {albums !== undefined && !albumsUnanswered && libraryTheirs && (
        <ArtistShelf
          name={name}
          exclude={shown}
          excludeTitles={shownTitles}
          label={albums?.length ? "Also in your library" : "In your library"}
          now={playing ? undefined : now}
        />
      )}
      {!resolving && libraryTheirs && <AppearsOn name={name} now={playing ? undefined : now} />}
      <BandChart
        albums={albums}
        facts={info.musicbrainzFacts ?? null}
        artist={shownName}
        artistId={mbid}
        ended={artistNotes(info).ended}
        playing={playing}
      />
      <MemberBands
        name={name}
        subject={subject}
        kind={info.musicbrainzFacts?.kind ?? null}
        lineup={info.musicbrainzFacts?.lineup ?? NO_LINEUP}
      />
      {/* who shares a player or a producer with them, beside the bands that share a member */}
      {libraryTheirs && <WorkedWith name={name} />}
      <Influences name={name} subject={subject} />
      <SimilarArtists name={name} subject={subject} />
      {/* the listening last, the artist's story first (0.18.0): everyone's, then your own */}
      <TopSongs name={name} subject={subject} />
      {libraryTheirs && <YourListening artist={name} />}
    </Part>
  );
}
