import { plainKey } from "./keys";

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
const REMASTER = String.raw`(?:\d{4}\s+)?(?:digital(?:ly)?\s+)?(?:remaster(?:ed)?|(?<=digital\s+)master)(?:\s+(?:in\s+)?\d{4})?(?:\s+version)?`;
const NAMED = String.raw`(?:radio|single|album|lp|full(?:[- ]length)?|extended|original|club|clean|explicit|edited|7["”]|12["”])\s+(?:edit|version|mix)`;
const SIDES = String.raw`(?:\d{4}\s+)?(?:mono|stereo)(?:\s+(?:version|mix))?`;
const LIVE = String.raw`live(?:\s+(?:at|from|in|on)\b.*|\s+(?:version|session|acoustic)|\s+\d{4})?`;
const NOTE = new RegExp(
  String.raw`^(?:${REMASTER}|${NAMED}|(?:\d{4}\s+)?(?:re)?mix|${LIVE}|acoustic(?:\s+version)?|${SIDES}|demo|instrumental|edit|bonus\s+track)$`,
  "i",
);

/** Whether `text` is a version's note, the whole of it: "Remastered 2011", "2011 Remaster", "Radio
 *  Edit", "Single Version", "Live at Wembley", "Acoustic". */
export const isVersionNote = (text: string): boolean => NOTE.test(text.trim());

/** The notes that leave a song the same performance: a remaster, an edit, a mono or stereo issue, a
 *  bonus track, whose film it is from, its guests. A live take, a remix, an acoustic one or a demo
 *  is another recording, so its note is none of these. */
const SAME_TAKE = new RegExp(
  String.raw`^(?:${REMASTER}|${NAMED}|${SIDES}|edit|bonus\s+track|from\s+["“'‘].*|(?:feat\.?|ft\.?|featuring)\s.*)$`,
  "i",
);
const sameTake = (note: string): boolean =>
  note.split(/\s*[;/]\s*/).every((n) => SAME_TAKE.test(n.trim()));

/**
 * A SONG BY THE NAME IT IS FILED UNDER (0.20.0). A streaming service adds its note to the title after
 * a dash ("Come Together - Remastered 2009"), Apple Music and a file in brackets, and MusicBrainz
 * files the song without one, so a search by the title as it plays finds nothing. Each closing note
 * that leaves it the same performance comes off; any other (a live take's, a remix's), and a dash
 * or a bracket that is part of the name, stays.
 */
export function filedTitle(title: string): string {
  let song = title.trim();
  for (;;) {
    const m = /^(.+?)(?:\s*[([]([^()[\]]+)[)\]]|\s+[-–—]\s+((?:(?!\s[-–—]\s).)+))$/u.exec(song);
    if (!m || !sameTake(m[2] ?? m[3])) return song;
    song = m[1].trim();
  }
}

/** A bracket, and whether it says which edition this is, or who the guests are. A "version" is one
 *  only by a name known for it (isVersionNote, sameTake): "(Spanish Version)" is another recording. */
const BRACKET = /\s*[([]([^)\]]*)[)\]]/g;
const EDITION =
  /\b(?:remaster(?:ed)?|deluxe|edition|mono|stereo|live|bonus|expanded|anniversary)\b|^(?:feat\.?|ft\.?|featuring)\s/;
/** What a service and a file write differently: "Help!", "What's Up?", "Mr. Blue". */
const STOPS = /[?!.,…]/g;

/** A title as a heard-elsewhere line meets the library by: lowercased, its edition note gone
 *  ("(Remastered 2011)", "[Deluxe Edition]", " - Live"), its guests ("(feat. …)") and its stops,
 *  since a streaming service and a file rarely agree on those. */
export function editionless(title: string): string {
  const whole = plainKey(title);
  const parts = whole
    .replace(BRACKET, (all, note: string) =>
      EDITION.test(note) || isVersionNote(note) || sameTake(note) ? "" : all,
    )
    .split(/\s+-\s+/);
  const note = parts.findIndex((part, i) => i > 0 && (isVersionNote(part) || sameTake(part)));
  const song = (note < 0 ? parts : parts.slice(0, note)).join(" - ").replace(/\s+/g, " ").trim();
  // a title that is all note ("(Live)"), or all stops ("!!!"), is its own name, never the empty key
  // every such one shares
  return song.replace(STOPS, "").trim() || song || whole;
}

/** The song without a closing note: "Love Story (Taylor's Version)" → "Love Story", "Something
 *  Better [Cydelix Remix]" → "Something Better". A note that opens the title stays. */
export const withoutClosingNote = (s: string): string =>
  s.replace(/\s*[([][^()[\]]*[)\]]\s*$/u, "").trim() || s.trim();
