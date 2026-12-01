import { useMemo } from "react";
import type { AlbumReleaseRef, TrackOnCopy } from "@shared/model";
import { artistNotes } from "@shared/artistNotes";
import { useStore } from "@/store";
import { useArtistAbout, OwnLinkChips } from "@/components/media/ArtistAbout";
import { notesQueryOf, useAlbumNotes, useTrackNotes } from "@/components/notes/useNotes";
import {
  AlbumNotesText,
  ArtistNotesText,
  hasLinks,
  NotesLinkChips,
  TrackCredits,
  TrackLead,
  trackLinks,
} from "@/components/notes/NotesText";
import { TrackMeasures } from "./TrackMeasures";
import { LyricsFollowing } from "./LyricsFollowing";
import { AlbumRidge, ridgeDrawn, useAlbumLoudness } from "./AlbumRidge";
import { ArtistRun, useArtistAlbums } from "./ArtistRun";
import { BandChart } from "./BandChart";
import { ArtistShelf } from "./ArtistShelf";
import { YourListening } from "./YourListening";
import { Influences } from "./Influences";
import { WorkedWith } from "./WorkedWith";
import { useLeadingNames } from "./LeadingNames";
import { Lineage } from "./Lineage";
import { YouMayNotKnow } from "./YouMayNotKnow";
import type { LinerSubject } from "./useLinerSubject";

/**
 * WHAT IS WRITTEN ABOUT IT (0.18.0, Liner Notes step 3; a tab each since the architecture calls):
 * the track, the album and the artist, each as Now Playing's Liner notes panel words it and from the same
 * saved answer (components/notes: one asking home, one wording home, the panel's own rule for the
 * names asked by), between the parts the app measures itself. A fact that is missing shows
 * nothing here, not even a line saying so; with Liner notes off, only what the app holds.
 */

const NO_TRACKS: never[] = [];

/** A section of the leaf: its small heading, a rule above all but the leaf's first. */
function Part({
  label,
  children,
  ...data
}: {
  label: string;
  children: React.ReactNode;
  [data: `data-${string}`]: string | boolean | undefined;
}): React.JSX.Element {
  return (
    <section
      className="flex flex-col gap-3 not-first:pt-5 not-first:mt-6 not-first:border-t not-first:border-edge"
      {...data}
    >
      <div className="microlabel text-dim">{label}</div>
      {children}
    </section>
  );
}

/** A section's links out, in a row. */
function LinkRow({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-1">{children}</div>;
}

/** The track's artist and album under its title, each the way to its own tab. */
function SubjectLinks({ subject }: { subject: LinerSubject }): React.JSX.Element | null {
  const setLinerTab = useStore((s) => s.setLinerTab);
  const parts: Array<[string, "artist" | "album"]> = [];
  if (subject.artist) parts.push([subject.artist, "artist"]);
  if (subject.album) parts.push([subject.album, "album"]);
  if (parts.length === 0) return null;
  return (
    <div className="text-[12.5px] text-dim pt-1.5">
      {parts.map(([name, tab], i) => (
        <span key={tab}>
          {i > 0 && " · "}
          <button
            type="button"
            onClick={() => setLinerTab(tab)}
            className="hover:text-ink underline decoration-edge2 underline-offset-[3px]"
            data-liner-to={tab}
          >
            {name}
          </button>
        </span>
      ))}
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
}: {
  subject: LinerSubject;
  /** The copy the track is on, its place among the tracks (for one thing you may not know). */
  copy: TrackOnCopy | null;
}): React.JSX.Element {
  const names = useAskedNames(subject);
  const query = names ? notesQueryOf(names) : null;
  const track = useTrackNotes(query, { active: query != null, refresh: 0 });
  const info = track.status === "ready" ? track.info : null;
  const links = names
    ? trackLinks(info, { artist: names.artist, title: names.title, duration: names.duration })
    : {};
  const leading = useLeadingNames(info, subject.album);
  const live = subject.playing && !subject.isRadio;
  return (
    <Part label="This track" data-liner-track>
      <div>
        <div className="font-display font-bold text-[34px] leading-[1.05] tracking-tight">
          {subject.title}
        </div>
        <SubjectLinks subject={subject} />
      </div>
      {info && <TrackLead info={info} album={names?.album ?? null} />}
      {live && <TrackMeasures />}
      {info && (
        <TrackCredits
          info={info}
          name={leading.name}
          quiet
          className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-x-6 gap-y-2 pt-3"
        />
      )}
      {leading.open}
      {info && <Lineage info={info} />}
      {copy && subject.playing && <YouMayNotKnow copy={copy} />}
      {live && <LyricsFollowing />}
      {hasLinks(links) && (
        <LinkRow>
          <NotesLinkChips links={links} />
        </LinkRow>
      )}
    </Part>
  );
}

/** What is written about the album, beside its cover on the Album tab: its summary and facts, its
 *  links; nothing until there is something to say. */
export function AlbumAbout({
  subject,
  copy,
  settled,
}: {
  subject: LinerSubject;
  copy: TrackOnCopy | null;
  /** The subject has stood long enough to ask about (useSubjectSettled). */
  settled: boolean;
}): React.JSX.Element | null {
  const names = useAskedNames(subject);
  // the copy shown, so a matched one's notes are its release group's (main reads them so)
  const udn = copy?.album.serverUdn;
  const query = names ? notesQueryOf(names) : null;
  const ref: AlbumReleaseRef | undefined =
    copy && udn
      ? { album: { serverUdn: udn, id: copy.album.id } }
      : query
        ? { playing: query }
        : undefined;
  const asked = useAlbumNotes(names?.artist ?? null, names?.album ?? null, {
    active: settled && !!names?.artist && !!names.album,
    refresh: 0,
    ref,
    copy: copy?.album.copy?.key ?? "",
  });
  const info = asked.status === "ready" ? asked.info : null;
  if (!info) return null;
  return (
    <div className="flex flex-col gap-3 pt-2" data-liner-album>
      <AlbumNotesText info={info} artist={names?.artist ?? null} quiet />
      {(info.wikipediaUrl || info.musicbrainzUrl) && (
        <LinkRow>
          <NotesLinkChips
            links={{ wikipedia: info.wikipediaUrl, musicbrainz: info.musicbrainzUrl }}
          />
        </LinkRow>
      )}
    </div>
  );
}

/** The album's loudness track by track, after its tracks on the Album tab; nothing until a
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
  settled,
  fallback,
}: {
  subject: LinerSubject;
  /** The subject has stood long enough to ask about (useSubjectSettled). */
  settled: boolean;
  /** Shown when nothing is known of the artist (MusicBrainz names no one, or couldn't be asked):
   *  the Artist tab's their albums in the library. */
  fallback?: React.ReactNode;
}): React.JSX.Element | null {
  const names = useAskedNames(subject);
  // a compilation held has no artist to write about ("Various Artists" and the like)
  const name = subject.compilation ? null : (names?.artist ?? null);
  const { status, info } = useArtistAbout(name ?? "", settled && !!name);
  const albums = useArtistAlbums(name ?? "");
  // the library's copies the discography already shows (by server and id), left off the shelf
  const shown = useMemo(
    () =>
      new Set((albums ?? []).flatMap((a) => (a.copy ? [`${a.copy.serverUdn}|${a.copy.id}`] : []))),
    [albums],
  );
  if (!name || status === "none") return <>{fallback ?? null}</>;
  if (status !== "ready" || !info)
    return (
      <div className="text-[12.5px] text-faint" data-liner-artist-asking>
        {`Looking up ${name}…`}
      </div>
    );
  const own = artistNotes(info);
  return (
    <Part label="The artist" data-liner-artist>
      <ArtistNotesText
        info={info}
        name={name}
        quiet
        logo={{ height: 30, maxWidth: 260 }}
        head={
          <div className="font-display font-bold text-[22px] leading-[1.15] tracking-tight">
            {info.name}
          </div>
        }
      />
      {(info.wikipediaUrl || info.musicbrainzUrl || own.website || own.bandcamp) && (
        <LinkRow>
          <NotesLinkChips
            links={{ wikipedia: info.wikipediaUrl, musicbrainz: info.musicbrainzUrl }}
          >
            <OwnLinkChips info={info} />
          </NotesLinkChips>
        </LinkRow>
      )}
      <ArtistRun albums={albums} />
      {albums !== undefined && (
        <ArtistShelf
          name={name}
          head={false}
          exclude={shown}
          label={albums?.length ? "Also in your library" : "In your library"}
        />
      )}
      <YourListening artist={name} />
      <BandChart albums={albums} facts={info.musicbrainzFacts ?? null} />
      <Influences name={name} />
      <WorkedWith name={name} />
    </Part>
  );
}
