import { ExternalLink, Search } from "lucide-react";
import type { AlbumInfo, ArtistInfo, TrackCredit, TrackInfo } from "@shared/model";
import { tt } from "@/api";
import { cx } from "@/lib/format";
import { FACT_SEP } from "@/lib/mediaFacts";
import { onDisplayPage } from "@/lib/onDisplayPage";
import { firstRelease, recordingVideo, youtubeSearchUrl, youtubeUrl } from "@shared/songNotes";
import { albumKind, albumLabel } from "@shared/albumNotes";
import { yearsAgoToday } from "@shared/yearsAgo";
import { yearsAgoText } from "@/lib/yearsAgo";
import { HeaderChip } from "@/components/chrome/Chrome";
import { ArtistFactLines, NameBesideLogo } from "@/components/media/ArtistAbout";
import { PageLinks } from "@/components/media/PageLinks";
import { StreamingChip } from "@/components/media/StreamingMenu";
import type { StreamingSubject } from "@shared/streaming";

/**
 * THE NOTES' WORDS, ONE HOME (0.18.0, Liner Notes step 3): a track's and an album's notes as Now
 * Playing's Liner notes panel and the Liner Notes screen both show them, so the quick look and the
 * full view never word one fact two ways. Each surface sets its own heading; quiet leaves out the
 * lines that only say something is missing (the screen shows nothing for a missing fact).
 */

/** Where the song first came out, and its anniversary when the day is today: only where it adds
 *  something to the album playing (a best-of, a reissue). */
export function firstReleasedLine(info: TrackInfo, album: string | null): string | null {
  const firstOut = firstRelease(info, album);
  if (!firstOut) return null;
  // the song's: only when MusicBrainz's own date for the recording has no day or the same one
  const today = yearsAgoToday(
    info.wikidataFacts?.released,
    firstOut.year,
    undefined,
    info.firstReleased ?? null,
  );
  return `First released ${today ? yearsAgoText(today) : `in ${firstOut.year}`}${firstOut.album ? `, on ${firstOut.album}` : ""}.`;
}

/** Said under notes that came in part, once no more asks are coming (components/notes/useNotes),
 *  so a detail MusicBrainz didn't answer for is never taken for one it doesn't have. */
/** NOTES MUSICBRAINZ NEVER ANSWERED (busy or away), in PartialNote's quiet line: asking again while
 *  the view stays, then that the next visit asks. Never shown for nothing on record. */
export function UnansweredNote({
  again,
  what = "These notes",
  className,
}: {
  /** Another ask is coming while the view stays. */
  again: boolean;
  /** What is asked for, at the head of the sentence. */
  what?: string;
  className?: string;
}): React.JSX.Element {
  return (
    <p
      className={cx("text-[12.5px] text-faint", className)}
      data-notes-unanswered={again ? "again" : "spent"}
    >
      {again
        ? "MusicBrainz didn't answer. Asking again in a moment."
        : `MusicBrainz didn't answer. ${what} will be asked for again next time.`}
    </p>
  );
}

export function PartialNote({ className }: { className?: string }): React.JSX.Element {
  return (
    <p className={cx("text-[12.5px] text-faint", className)} data-notes-partial>
      Some details couldn&apos;t be loaded from MusicBrainz. They&apos;ll be asked for again next
      time.
    </p>
  );
}

/** Who is on the recording, by kind, each kind only when it has someone. */
export function creditGroups(info: TrackInfo): Array<{ label: string; credits: TrackCredit[] }> {
  return [
    { label: "performers", credits: info.performers },
    { label: "production", credits: info.production },
    { label: "writing", credits: info.writing },
  ].filter((g) => g.credits.length > 0);
}

/** The album's facts line: its year (with its anniversary when today), kind and label. */
export function albumFactsLine(info: AlbumInfo): string {
  // a release date that falls today (shared/yearsAgo), only with Wikidata's day and the year stated
  const today = yearsAgoToday(info.wikidataFacts?.released, info.year ? Number(info.year) : null);
  return [
    info.year && today ? `${info.year} (${yearsAgoText(today)})` : info.year,
    albumKind(info),
    albumLabel(info),
  ]
    .filter(Boolean)
    .join(FACT_SEP);
}

export interface NotesLinks {
  wikipedia?: string | null;
  musicbrainz?: string | null;
  /** The song's video, when one is known. */
  video?: string | null;
  /** With no video known, a YouTube search for the song (the click sends its artist and title;
   *  the app asks nothing). */
  search?: string | null;
}

/** A track's links out: its pages, and its video or a search for it, on a track found or not. */
export function trackLinks(
  info: TrackInfo | null,
  names: { artist: string | null; title: string | null; duration: number | null },
): NotesLinks {
  const video = info ? recordingVideo(info, names.duration) : null;
  const videoUrl = video ? youtubeUrl(video.id) : null;
  return {
    wikipedia: info?.wikipediaUrl ?? null,
    musicbrainz: info?.musicbrainzUrl ?? null,
    video: videoUrl,
    search:
      !videoUrl && names.artist && names.title ? youtubeSearchUrl(names.artist, names.title) : null,
  };
}

export const hasLinks = (l: NotesLinks): boolean =>
  !!(l.wikipedia || l.musicbrainz || l.video || l.search);

/** A link chip's shape, worn by whatever stands in a row of them. */
export const NOTES_CHIP =
  "microlabel flex items-center gap-1.5 px-2.5 py-1.5 motion-safe:active:scale-90";

/** The links out: the pages' round marks first (media/PageLinks), then as chips YouTube (its
 *  link-out mark for the video, a magnifier for a search, each tip saying which) and the streaming
 *  services' menu, which stands for every artist, album and track, so it keeps its place; children
 *  (an artist's own links, there for some alone) come after. */
export function NotesLinkChips({
  links,
  streaming,
  children,
}: {
  links: NotesLinks;
  /** What the streaming services are looked through for. */
  streaming?: StreamingSubject | null;
  children?: React.ReactNode;
}): React.JSX.Element {
  const { wikipedia, musicbrainz, video, search } = links;
  return (
    <>
      <PageLinks wikipedia={wikipedia} musicbrainz={musicbrainz} />
      {video && (
        <HeaderChip
          onClick={() => void tt.openExternal(video)}
          className={cx("tip-top", NOTES_CHIP)}
          aria-label="Watch the video on YouTube"
          data-tip="Watch the video on YouTube"
          data-track-video
        >
          youtube <ExternalLink size={10} />
        </HeaderChip>
      )}
      {search && (
        <HeaderChip
          onClick={() => void tt.openExternal(search)}
          className={cx("tip-top", NOTES_CHIP)}
          aria-label="Search YouTube for this song"
          data-tip="Search YouTube for this song"
          data-track-youtube-search
        >
          youtube <Search size={10} />
        </HeaderChip>
      )}
      {streaming && <StreamingChip subject={streaming} className={NOTES_CHIP} />}
      {children}
    </>
  );
}

/** One kind of credit: its name, then each role and name on a line. */
function CreditGroup({
  label,
  credits,
  name,
}: {
  label: string;
  credits: readonly { role: string; name: string; id?: string | null }[];
  /** A name drawn another way (the screen's names that lead across the library, or to a person by
   *  their MusicBrainz id); plain text
   *  where it gives nothing. */
  name?: (name: string, id: string | null) => React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="space-y-1 pt-1" data-credit-group={label}>
      <div className="microlabel text-ink/80">{label}</div>
      {credits.map((c) => (
        <div key={`${c.role}|${c.name}`} className="text-[13px]">
          <span className="text-faint">{c.role}</span>{" "}
          {/* the name set a little apart from the role before it, as Who played what sets them; a
              real space beside the margin, so the words copy and read as two */}
          <span className="ml-1">
            {name?.(c.name, c.id ?? null) ?? <span className="text-dim">{c.name}</span>}
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * A track's notes, the words before its credits: where it first came out (under the surface's own
 * heading, as the album's facts sit) and the song's own page. With no page linked, nothing about
 * the absence.
 */
export function TrackLead({
  info,
  album,
  head,
}: {
  info: TrackInfo;
  /** The album playing, which the first-release line only names when it differs. */
  album: string | null;
  head?: React.ReactNode;
}): React.JSX.Element {
  const first = firstReleasedLine(info, album);
  return (
    <>
      {(head || first) && (
        <div>
          {head}
          {first && (
            <div className="text-[12.5px] text-dim pt-1" data-track-first-released>
              {first}
            </div>
          )}
        </div>
      )}
      {info.summary && (
        <p
          className="text-[13.5px] leading-relaxed text-dim whitespace-pre-wrap"
          data-track-summary
        >
          {info.summary}
        </p>
      )}
    </>
  );
}

/** Who is on the recording, by kind; with nobody recorded, a line saying so unless quiet.
 *  className lays the kinds out (the panel stacks them, the screen sets them side by side). */
export function TrackCredits({
  info,
  quiet = false,
  className = "space-y-3",
  name,
}: {
  info: TrackInfo;
  quiet?: boolean;
  className?: string;
  /** A name drawn another way (see CreditGroup). */
  name?: (name: string, id: string | null) => React.ReactNode;
}): React.JSX.Element | null {
  const groups = creditGroups(info);
  if (groups.length === 0)
    return quiet ? null : (
      <p className="text-[13px] text-faint">
        Matched on MusicBrainz, but no personnel are recorded for this track.
      </p>
    );
  return (
    <div className={className} data-track-credits>
      {groups.map((g) => (
        <CreditGroup key={g.label} label={g.label} credits={g.credits} name={name} />
      ))}
    </div>
  );
}

/** A track's notes whole, as the panel's Track tab shows them: the lead, then the credits. */
export function TrackNotesText({
  info,
  album,
  head,
}: {
  info: TrackInfo;
  album: string | null;
  head?: React.ReactNode;
}): React.JSX.Element {
  return (
    <>
      <TrackLead info={info} album={album} head={head} />
      <TrackCredits info={info} />
    </>
  );
}

/**
 * An album's genres, in its own light tint, told apart from the link chips above them: a ring where
 * one opens the library's other albums of it, as what can be pressed has, none where it is a word
 * about the album alone. Nothing for an album with none.
 */
export function AlbumGenres({
  genres,
  door,
}: {
  genres: readonly string[];
  /** What a press on a genre opens (the library's albums of it, lib/libraryGenres); null for one
   *  that leads nowhere, which is no button. */
  door: (genre: string) => (() => void) | null;
}): React.JSX.Element | null {
  // a link chip's height on a second screen, for a finger
  const touch = onDisplayPage();
  const pill = cx(
    "microlabel rounded-full bg-accent/[0.12] text-dim",
    touch ? "px-2.5 py-1.5" : "px-2 py-0.5",
  );
  if (genres.length === 0) return null;
  return (
    <div className={cx("flex flex-wrap", touch ? "gap-2" : "gap-1.5")} data-album-genres>
      {genres.map((g) => {
        const open = door(g);
        return open ? (
          <button
            key={g}
            type="button"
            data-album-genre={g}
            aria-label={`Show your ${g} albums`}
            data-tip={`Show your ${g} albums`}
            onClick={open}
            className={cx(
              "tip-top",
              pill,
              "ring-1 ring-edge2 transition-colors hover:bg-accent/20 hover:text-ink motion-safe:active:scale-95",
            )}
          >
            {g}
          </button>
        ) : (
          <span key={g} className={pill}>
            {g}
          </span>
        );
      })}
    </div>
  );
}

/**
 * An album's notes under the surface's own heading: its facts (year, kind, label), its genres, its
 * summary and its credits. With no summary linked, a line saying
 * so unless quiet.
 */
export function AlbumNotesText({
  info,
  head,
  quiet = false,
  facts: withFacts = true,
  genres,
}: {
  info: AlbumInfo;
  head?: React.ReactNode;
  quiet?: boolean;
  /** Its year, kind and label in a line: none where the surface already says them (the Liner
   *  Notes Album tab's etched line). */
  facts?: boolean;
  /** Its genres (AlbumGenres), between its facts and its summary. */
  genres?: React.ReactNode;
}): React.JSX.Element {
  const facts = withFacts ? albumFactsLine(info) : null;
  return (
    <>
      {(head || facts) && (
        <div>
          {head}
          {facts && (
            <div className="text-[12.5px] text-dim pt-1" data-album-facts>
              {facts}
            </div>
          )}
        </div>
      )}
      {genres}
      {info.summary ? (
        <p
          className="text-[13.5px] leading-relaxed text-dim whitespace-pre-wrap"
          data-album-summary
        >
          {info.summary}
        </p>
      ) : (
        !quiet && (
          <p className="text-[13px] text-faint">
            Matched on MusicBrainz, but no Wikipedia summary is linked.
          </p>
        )
      )}
      {info.credits.length > 0 && <CreditGroup label="credits" credits={info.credits} />}
    </>
  );
}

/**
 * An artist's notes under the surface's own heading: their logo beside it (asked by the name the
 * notes were looked up by, so one lookup), the lines of facts under it (formed or born, the
 * members), the surface's links, if it gives them, between the facts and the prose, and their
 * summary. With no summary linked, a line saying so unless quiet.
 */
export function ArtistNotesText({
  info,
  name,
  mbid = null,
  head,
  links,
  arrives = false,
  quiet = false,
}: {
  info: ArtistInfo;
  /** The name the notes were asked by. */
  name: string;
  /** And their MusicBrainz id, where they were asked by it (the logo asked so too). */
  mbid?: string | null;
  head?: React.ReactNode;
  /** Set between the facts and the summary, so the two runs of text don't read as one. */
  links?: React.ReactNode;
  /** What follows the name eases in as it lands (the Liner Notes screen's, its name already
   *  drawn while the artist was asked). */
  arrives?: boolean;
  quiet?: boolean;
}): React.JSX.Element {
  const top = (
    <div>
      <NameBesideLogo name={name} mbid={mbid}>
        {head}
      </NameBesideLogo>
      {/* when and where they began a step quieter than the name and the members above it */}
      <ArtistFactLines
        info={info}
        className={cx("text-dim pt-2", arrives && "liner-arrive")}
        lifeClassName="text-faint"
      />
    </div>
  );
  return (
    <>
      {top}
      {/* a caller's links may all turn out to draw nothing: no gap is left for them then */}
      {links && <div className={cx("empty:hidden", arrives && "liner-arrive")}>{links}</div>}
      {info.summary ? (
        <p
          className={cx(
            "text-[13.5px] leading-relaxed text-dim whitespace-pre-wrap",
            arrives && "liner-arrive",
          )}
          data-artist-summary
        >
          {info.summary}
        </p>
      ) : (
        !quiet && (
          <p className="text-[13px] text-faint">
            Matched on MusicBrainz, but no Wikipedia summary is linked.
          </p>
        )
      )}
    </>
  );
}
