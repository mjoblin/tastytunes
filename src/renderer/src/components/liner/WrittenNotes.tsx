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
import { WorkedWith } from "./WorkedWith";
import { useLeadingNames } from "./LeadingNames";
import { Lineage } from "./Lineage";
import { YouMayNotKnow } from "./YouMayNotKnow";
import type { LinerSubject } from "./useLinerSubject";

/**
 * WHAT IS WRITTEN ABOUT IT (0.18.0, Liner Notes step 3), the right leaf: the track, then the
 * album, then the artist, each as Now Playing's Liner notes panel words it and from the same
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
        {subject.artist && <div className="text-[12.5px] text-dim pt-1.5">{subject.artist}</div>}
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

export function TheAlbum({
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
  const lines = useAlbumLoudness(copy?.tracks ?? NO_TRACKS);
  const ridge = ridgeDrawn(copy, lines);
  // nothing written and nothing measured yet: no section, not a heading alone
  if (!info && !ridge) return null;
  return (
    <Part label="The album" data-liner-album>
      {info && <AlbumNotesText info={info} artist={names?.artist ?? null} quiet />}
      {info && (info.wikipediaUrl || info.musicbrainzUrl) && (
        <LinkRow>
          <NotesLinkChips
            links={{ wikipedia: info.wikipediaUrl, musicbrainz: info.musicbrainzUrl }}
          />
        </LinkRow>
      )}
      {copy && ridge && <AlbumRidge subject={subject} copy={copy} lines={lines} />}
    </Part>
  );
}

export function TheArtist({
  subject,
  settled,
}: {
  subject: LinerSubject;
  /** The subject has stood long enough to ask about (useSubjectSettled). */
  settled: boolean;
}): React.JSX.Element | null {
  const names = useAskedNames(subject);
  // a compilation held has no artist to write about ("Various Artists" and the like)
  const name = subject.compilation ? null : (names?.artist ?? null);
  const { status, info } = useArtistAbout(name ?? "", settled && !!name);
  const albums = useArtistAlbums(name ?? "");
  if (!name || status !== "ready" || !info) return null;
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
      <BandChart albums={albums} facts={info.musicbrainzFacts ?? null} />
      <WorkedWith name={name} />
    </Part>
  );
}
