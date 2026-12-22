import { isUnanswered, type ArtistInfo, type NotesUnanswered } from "@shared/model";
import { tt } from "@/api";
import { Lru } from "@/lib/lru";
import { heardOf, wentUnanswered } from "@/lib/askAgain";
import { answeredOrHad, recall } from "@/lib/rememberedAnswers";

/**
 * AN ARTIST'S NOTES AS ASKED (0.18.0): one ask of main shared by every view of an artist, and kept
 * for the session's views once it is whole. MAIN REMEMBERS MISSES, THE WINDOW REMEMBERS ANSWERS:
 * main keeps neither an artist MusicBrainz never answered about nor one that came in part, so
 * keeping either here turned one bad second into "nothing on record", or an artist without their
 * details, until the app was restarted. Nothing on record is asked again too, which main answers
 * from what it keeps.
 */
export interface ArtistAnswer {
  /** What is known of them; the notes had before where this ask wasn't answered. */
  info: ArtistInfo | null;
  /** MusicBrainz never answered this ask. */
  unanswered: boolean;
  /** Main's whole answer, nothing left to ask again: null is nothing on record. */
  whole: boolean;
}

const KIND = "artist-about";
const kept = new Lru<string, Promise<ArtistAnswer>>(300);

/** What an artist's answers are kept under: their name, or their name and id when asked by their
 *  MusicBrainz id (a name in credits or a lineup), apart from whoever the name finds. */
export const artistKey = (name: string, mbid: string | null | undefined): string =>
  mbid ? `${name}\u0000${mbid}` : name;

/** The notes had before for an artist, asking nothing. */
export const artistHad = (key: string): ArtistInfo | undefined => recall<ArtistInfo>(KIND, key);

/** Whether MusicBrainz didn't answer the last time an artist was asked about (lib/askAgain). */
export const artistUnanswered = (key: string): boolean => wentUnanswered(KIND, key);

function asked(
  key: string,
  ask: () => Promise<ArtistInfo | NotesUnanswered | null>,
): Promise<ArtistAnswer> {
  let unanswered = false;
  let whole = false;
  const answer = ask().then((v) => {
    heardOf(KIND, key, isUnanswered(v) ? "unanswered" : "answered");
    if (isUnanswered(v)) {
      // a failed ask, so the notes had stand (lib/rememberedAnswers)
      unanswered = true;
      throw new Error("unanswered");
    }
    whole = !v?.incomplete;
    return v;
  });
  const p = answeredOrHad(KIND, key, answer).then((info) => ({ info, unanswered, whole }));
  kept.set(key, p);
  void p.then((a) => {
    if ((!a.whole || a.info == null) && kept.peek(key) === p) kept.delete(key);
  });
  return p;
}

/** An artist's notes: the session's whole answer, the ask on its way, or a new one. */
export function askArtist(name: string, mbid: string | null = null): Promise<ArtistAnswer> {
  const key = artistKey(name, mbid);
  return kept.get(key) ?? asked(key, () => tt.fetchArtistInfo(name, false, mbid));
}

/**
 * Asked past main's cache (Refresh details: the artist's picture or a Wikipedia page may have
 * appeared since the last check). An ask that comes back with nothing, or with less than was held,
 * keeps the answer held: a refresh never takes away what the page was showing.
 */
export function refreshArtist(name: string, mbid: string | null = null): Promise<ArtistAnswer> {
  const key = artistKey(name, mbid);
  const held = artistHad(key) ?? null;
  return asked(key, async () => {
    const got = await tt.fetchArtistInfo(name, true, mbid);
    if (held == null || (got != null && !isUnanswered(got) && !got.incomplete)) return got;
    return isUnanswered(got) || got == null || !held.incomplete ? held : got;
  });
}
