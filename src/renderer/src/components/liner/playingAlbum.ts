import type { ArtistAlbum } from "@shared/model";
import { plainKey } from "@shared/keys";
import { creditParts } from "@shared/credits";
import { thisOne } from "./AlbumRun";
import type { NowOn } from "./useLinerSubject";

/**
 * WHICH OF AN ARTIST'S ALBUMS IS PLAYING (0.20.0), for the gold every one of their lists gives it
 * (the Artist tab's shelf and timeline, the Gallery's wall): by the library's copy that plays, else
 * by its title, whether the library has it or not. By title only where the music is this artist's,
 * or one they share its credit with: two artists can each have a "Greatest Hits". Whatever the
 * screen holds, it is what the music is on; null with nothing playing.
 */
export function playingAlbum(
  albums: readonly ArtistAlbum[] | null | undefined,
  now: NowOn,
  /** Whose albums they are. */
  artist: string,
  /** The artist of that name isn't who the albums are of (libraryTheirs): never by title then. */
  namesake = false,
): ArtistAlbum | null {
  const { subject, copy } = now;
  if (!albums?.length || !subject?.playing || subject.isRadio) return null;
  const held = copy
    ? albums.find(
        (a) => a.copy?.id === copy.album.id && a.copy.serverUdn === (copy.album.serverUdn ?? null),
      )
    : undefined;
  if (held) return held;
  const credit = subject.notes.artist ?? subject.artist ?? "";
  const theirs = [credit, ...creditParts(credit)].some((n) => plainKey(n) === plainKey(artist));
  if (!theirs || namesake) return null;
  return thisOne(albums, null, null, null, subject.album, copy?.album.year ?? null);
}
