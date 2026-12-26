import { nameKey } from "@shared/keys";
import { readoutDisc, type TrackOnCopy } from "@shared/model";
import type { LinerTab } from "@/store";
import type { LinerSubject } from "./useLinerSubject";

/**
 * WHAT A PAGE OF LINER NOTES IS ABOUT, for whether it is still the same one (0.20.0). A page follows
 * the music, and what names its subject changes while the subject doesn't: the streamer names an
 * album by its file's tags, so a two-disc album plays as "X [Disc 1]" and then "X [Disc 2]"; a
 * guest's track names another artist; and an album looked at and then played goes from held to
 * followed. Each had started the page again at its top, under the finger that had just tapped a
 * track halfway down it.
 */
export interface LinerPage {
  tab: LinerTab;
  artist: string;
  /** The album by name, its disc aside. */
  album: string;
  title: string;
  /** The library's copy of the album, by its server and id; null where there is none. */
  copy: string | null;
}

/** An album's name as a page knows it: without the disc the streamer adds (model readoutDisc). */
export const albumPageKey = (album: string | null | undefined): string =>
  nameKey((album && readoutDisc(album)?.base) || album);

export function linerPageOf(
  tab: LinerTab,
  subject: Pick<LinerSubject, "artist" | "album" | "title">,
  copy: Pick<TrackOnCopy, "album"> | null,
): LinerPage {
  return {
    tab,
    artist: nameKey(subject.artist),
    album: albumPageKey(copy?.album.title ?? subject.album),
    title: nameKey(subject.title),
    copy: copy ? `${copy.album.serverUdn ?? ""}|${copy.album.id}` : null,
  };
}

/** Whether the page showing `now` is the page that showed `was`: the same tab about the same artist,
 *  the same album (its copy, or its names where one of them has none yet), or the same track. */
export function samePage(was: LinerPage | null, now: LinerPage): boolean {
  if (!was || was.tab !== now.tab) return false;
  if (now.tab === "artist") return was.artist === now.artist;
  const sameAlbum =
    was.copy != null && now.copy != null
      ? was.copy === now.copy
      : was.album === now.album && was.artist === now.artist;
  return sameAlbum && (now.tab !== "track" || was.title === now.title);
}
