/**
 * WHAT A PERSON HELD BY THEIR MUSICBRAINZ ID IS CALLED (0.18.0): their answer's name once it is in
 * (MusicBrainz's own for the id), never the spelling the hold was asked with (a sample line's credit
 * writes them its own way); the asked name while the answer is asked, and for anyone held by name.
 * One rule for the Artist tab's shelf and band chart (a missing album opened there is held under it,
 * its head naming them so) and the Gallery, where the asked spelling had stood beside the title's.
 */
export const shownPersonName = (
  asked: string,
  mbid: string | null | undefined,
  info: { name: string } | null | undefined,
): string => (mbid && info?.name ? info.name : asked);
