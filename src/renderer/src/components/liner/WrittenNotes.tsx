import type { TrackOnCopy } from "@shared/model";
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
import { AlbumRidge } from "./AlbumRidge";
import type { LinerSubject } from "./useLinerSubject";

/**
 * WHAT IS WRITTEN ABOUT IT (0.18.0, Liner Notes step 3), the right leaf: the track, then the
 * album, then the artist, each as Now Playing's Liner notes panel words it and from the same
 * saved answer (components/notes: one asking home, one wording home, the panel's own rule for the
 * names asked by), between the parts the app measures itself. A fact that is missing shows
 * nothing here, not even a line saying so; with Liner notes off, only what the app holds.
 */

/** A section of the leaf: its small heading, a rule above all but the first. */
function Part({
  label,
  first = false,
  children,
  ...data
}: {
  label: string;
  first?: boolean;
  children: React.ReactNode;
  [data: `data-${string}`]: string | boolean | undefined;
}): React.JSX.Element {
  return (
    <section
      className={
        first ? "flex flex-col gap-3" : "flex flex-col gap-3 pt-5 mt-6 border-t border-edge"
      }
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

export function ThisTrack({ subject }: { subject: LinerSubject }): React.JSX.Element {
  const names = useAskedNames(subject);
  const query = names ? notesQueryOf(names) : null;
  const track = useTrackNotes(query, { active: query != null, refresh: 0 });
  const info = track.status === "ready" ? track.info : null;
  const links = names
    ? trackLinks(info, { artist: names.artist, title: names.title, duration: names.duration })
    : {};
  const live = subject.playing && !subject.isRadio;
  return (
    <Part label="This track" first data-liner-track>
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
          quiet
          className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-x-6 gap-y-2 pt-3"
        />
      )}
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
}: {
  subject: LinerSubject;
  copy: TrackOnCopy | null;
}): React.JSX.Element | null {
  const names = useAskedNames(subject);
  const asked = useAlbumNotes(names?.artist ?? null, names?.album ?? null, {
    active: !!names?.artist && !!names.album,
    refresh: 0,
  });
  const info = asked.status === "ready" ? asked.info : null;
  if (!info && !copy) return null;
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
      {copy && <AlbumRidge subject={subject} copy={copy} />}
    </Part>
  );
}

export function TheArtist({ subject }: { subject: LinerSubject }): React.JSX.Element | null {
  const names = useAskedNames(subject);
  const name = names?.artist ?? null;
  const { status, info } = useArtistAbout(name ?? "", !!name);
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
    </Part>
  );
}
