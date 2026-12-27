import { useState } from "react";
import { nameKey } from "@shared/keys";
import type { TrackOnCopy } from "@shared/model";
import { useStore } from "@/store";
import { albumIdentity, sameAlbum } from "@/lib/albumIdentity";
import { deriveNowPlaying } from "@/lib/format";
import { playingQuery, useBestArt } from "@/lib/bestArt";
import { useRadioCover } from "@/lib/radioCover";
import { useDecodedArt } from "@/hooks/useDecodedArt";
import { useQueueSourceActive } from "@/hooks/useQueueSourceActive";
import { artSrc } from "@/lib/artSrc";
import { onDisplayPage } from "@/lib/onDisplayPage";
import type { LinerSubject } from "./useLinerSubject";

/** The size a row of covers in Liner Notes draws its own (ArtistRun), which is the copy at hand as
 *  the album pressed there opens. */
const ROW_PX = 92;
/** The sleeve's, on a screen of two pixels to each. */
const SLEEVE_PX = 240;

/**
 * THE SUBJECT'S COVER (0.18.0), one rule for the Album tab's sleeve and the Track tab's: while it
 * plays, the hero's own picture (the best art, a station's announced song's cover); held or last
 * played, the subject's.
 *
 * WHOSE IT IS (0.20.0, `of`, for LinerPicture): the last cover is held until the next has decoded only
 * while the music moves on from one track to the next, as the hero's is. Turned to another album or
 * track, nothing of the last one's is held: its cover had stood under the new name for as long as the
 * new one took to come. AN ALBUM HELD AND THEN PLAYED KEEPS THE COVER IT HAS until the music moves on to
 * another: what plays names its new song a beat before its picture, and the last song's cover had come
 * and gone on the page of an album that never changed. An
 * album or a track held asks for its cover at the size it is drawn, which the card pressed has as a
 * rule already brought (main/lookups/artThumbs makes every size from one fetch), not for the whole
 * picture; a second screen's sleeve can be a phone's whole width, so there the whole one follows.
 */
export function useLinerCover(
  subject: LinerSubject,
  copy: TrackOnCopy | null,
): { of: number; src: string | null | undefined; small: string | null } {
  const playState = useStore((s) => s.playState);
  const nowPlaying = useStore((s) => s.nowPlaying);
  const queueSourceActive = useQueueSourceActive();
  const meta = deriveNowPlaying(playState, nowPlaying);
  const heroQuery = playingQuery(meta);
  const playingArt = useRadioCover(meta, useBestArt(meta.artUrl, heroQuery, queueSourceActive));
  const { playing } = subject;
  const held = subject.held != null;
  const page = onDisplayPage();
  // on a second screen, a library picture comes through the app's display server (lib/artSrc), as
  // every other cover there does: the library's own address may not be one the tablet can reach
  const heldArt = held ? artSrc(subject.artUrl, page ? 480 : SLEEVE_PX) : null;
  const album = albumIdentity(subject, copy);
  const key = album?.key ?? `title:${nameKey(subject.title)}`;
  const [turned, setTurned] = useState({ key, album, playing, of: 0, heldArt });
  let of = turned.of;
  let own = heldArt ?? turned.heldArt;
  // settled as it is drawn, so no frame of the new page has the last one's
  if (turned.key !== key || turned.playing !== playing) {
    const same = sameAlbum(turned.album, album);
    if (!same) own = heldArt;
    if (!same && !(turned.playing && playing)) of++;
    setTurned({ key, album, playing, of, heldArt: own });
  }
  const art = playing ? playingArt : subject.artUrl;
  const src = own ?? (page ? artSrc(art, 480) : art);
  return {
    of,
    src: useDecodedArt(src, undefined, of).art,
    small: held ? artSrc(subject.artUrl, ROW_PX) : null,
  };
}
