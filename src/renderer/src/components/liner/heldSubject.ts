import { nameKey } from "@shared/keys";
import { heartFacts, isCompilation } from "@shared/model";
import type { LinerHold } from "@/store";
import type { LinerSubject } from "./useLinerSubject";

/** The subject a way in holds on: an album (its page's node), a track (its menu's), or an artist by
 *  name. */
export function heldSubject(hold: LinerHold): LinerSubject {
  const none = { isRadio: false, duration: null, playing: false };
  if ("track" in hold) {
    const { title, album, artUrl, durationSecs } = hold.track;
    const artist = hold.track.artist?.trim() || null;
    // opened from an album the library doesn't have: its page goes with it, and its artist's id
    // where the track is theirs
    const { from } = hold;
    const theirs = from != null && nameKey(from.artist) === nameKey(artist);
    return {
      ...none,
      title,
      artist,
      album,
      artUrl,
      duration: durationSecs,
      notes: { artist, album, title, duration: durationSecs, facts: heartFacts(hold.track) },
      held: "track",
      group: from?.group ?? null,
      albumArtist: from && !theirs ? { name: from.artist, mbid: from.artistMbid ?? null } : null,
      year: from?.year ?? null,
      artistId: theirs ? (from.artistMbid ?? null) : null,
    };
  }
  if ("album" in hold) {
    const a = hold.album;
    const artist = a.artist?.trim() || null;
    return {
      ...none,
      compilation: isCompilation(a),
      title: a.title,
      artist,
      album: a.title,
      artUrl: a.artUrl ?? null,
      notes: { artist, album: a.title, title: null, duration: null },
      held: "album",
      group: hold.group ?? null,
      year: a.year ?? null,
      artistId: hold.artistMbid ?? null,
    };
  }
  return {
    ...none,
    title: hold.artist,
    artist: hold.artist,
    album: null,
    artUrl: null,
    notes: { artist: hold.artist, album: null, title: null, duration: null },
    held: "artist",
    artistId: hold.mbid ?? null,
  };
}
