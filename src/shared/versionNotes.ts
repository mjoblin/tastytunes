/**
 * A TITLE'S VERSION NOTE ("(Remastered 2011)", " - Live at Wembley", "[Cydelix Remix]"), read in one
 * home, two ways on purpose:
 *
 * - isVersionNote is strict: the whole of the text has to be a version's note, because what follows
 *   a " - " can as well be a station's own line ("Live and Local", "Today's Best Mix") or the rest of
 *   the title. The station's line and the in-library key (editionless) both read a dash by it.
 * - withoutClosingNote is loose: any closing bracket goes, whatever it says, because its one reader
 *   (the search for a radio song's cover) then has MusicBrainz's answer to check the song against,
 *   and a remix's name can be anything.
 */
const REMASTER = String.raw`(?:\d{4}\s+)?(?:digital(?:ly)?\s+)?remaster(?:ed)?(?:\s+\d{4})?(?:\s+version)?`;
const NAMED = String.raw`(?:radio|single|album|extended|original|club|clean|explicit|edited)\s+(?:edit|version|mix)`;
const LIVE = String.raw`live(?:\s+(?:at|from|in|on)\b.*|\s+(?:version|session|acoustic)|\s+\d{4})?`;
const NOTE = new RegExp(
  String.raw`^(?:${REMASTER}|${NAMED}|(?:\d{4}\s+)?(?:re)?mix|${LIVE}|acoustic(?:\s+version)?|(?:\d{4}\s+)?(?:mono|stereo)(?:\s+(?:version|mix))?|demo|instrumental|edit)$`,
  "i",
);

/** Whether `text` is a version's note, the whole of it: "Remastered 2011", "2011 Remaster", "Radio
 *  Edit", "Single Version", "Live at Wembley", "Acoustic". */
export const isVersionNote = (text: string): boolean => NOTE.test(text.trim());

/** A bracket that says which edition or version this is. */
const EDITION =
  /\s*[([][^)\]]*\b(?:remaster(?:ed)?|deluxe|edition|version|mono|stereo|live|bonus|expanded|anniversary)\b[^)\]]*[)\]]/g;

/** A title as a heard-elsewhere line meets the library by: lowercased, its edition note gone
 *  ("(Remastered 2011)", "[Deluxe Edition]", " - Live"), since a streaming service and a file rarely
 *  agree on those. */
export function editionless(title: string): string {
  const parts = title
    .toLowerCase()
    .replace(EDITION, "")
    .split(/\s+-\s+/);
  const note = parts.findIndex((part, i) => i > 0 && isVersionNote(part));
  return (note < 0 ? parts : parts.slice(0, note)).join(" - ").replace(/\s+/g, " ").trim();
}

/** The song without a closing note: "Love Story (Taylor's Version)" → "Love Story", "Something
 *  Better [Cydelix Remix]" → "Something Better". A note that opens the title stays. */
export const withoutClosingNote = (s: string): string =>
  s.replace(/\s*[([][^()[\]]*[)\]]\s*$/u, "").trim() || s.trim();
