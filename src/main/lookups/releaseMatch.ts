import { nameKey } from "@shared/keys";
import { plainTitle } from "@shared/songNotes";
import type { FileTags } from "./fileTags";
import type { MbCredit } from "./leadCredit";

/**
 * WHICH RELEASE A COPY IS (0.18.0, Liner Notes step 1), the pure part: what to ask MusicBrainz, in
 * what order, and whether an answer is this copy. The strongest signal first: MusicBrainz's own
 * release id in the files' tags (a tagger wrote it), then a recording's ISRC, then the barcode,
 * then the catalog number, then the releases of the album's release group by their track lists,
 * and last the releases that carry the copy's own name.
 * A release is taken only when its track list is this copy's: the same number of tracks, and most
 * of their lengths and titles agreeing. Never a guess: with none that agrees, the copy stays
 * unmatched and says so (lookups/albumMatch keeps the verdict).
 */

/** The one request a release is asked with: every track's recording (its first release, its
 *  ISRCs, its credits, its song and the song's links), the labels with their catalog numbers, the
 *  barcode and the release group. About 200 KB for an 18-track album. */
export const RELEASE_INC =
  "recordings+artist-credits+recording-level-rels+work-rels+work-level-rels+artist-rels+url-rels+place-rels+labels+release-groups+isrcs";

/** What an answer asked with RELEASE_INC knows, marked on it as it is asked (the request grows): 2
 *  (0.18.0) adds the places a release and its recordings were made at. A kept answer marked lower
 *  is asked again by its id when someone looks (releaseChoices recordFor). */
export const RELEASE_READ = 2;

/** A track of a release as that request answers it, what the match reads. */
export interface MbReleaseTrack {
  position?: number;
  number?: string;
  title?: string;
  /** In milliseconds. */
  length?: number | null;
  /** Whose the track is, as this release credits it. */
  "artist-credit"?: MbCredit[];
  recording?: {
    id: string;
    title?: string;
    length?: number | null;
    isrcs?: string[];
    "first-release-date"?: string;
    /** A video, not a recording to hear (a DVD's films and clips). */
    video?: boolean;
    /** Its credits, its song with the song's own links, and its own links (trackInfo reads them). */
    relations?: Array<Record<string, unknown>>;
  };
}

/** A release as the one request answers it (RELEASE_INC), what the match reads; the rest of the
 *  answer is kept as it came (lookups/releaseAnswers). */
export interface MbReleaseAnswer {
  id: string;
  /** What the request that answered it asked for (RELEASE_READ), marked as it was asked. */
  ttRead?: number;
  title?: string;
  /** Whose release it is: each artist, and the name it credits them under. */
  "artist-credit"?: Array<{
    name?: string;
    joinphrase?: string;
    artist?: { id?: string; name?: string };
  }>;
  status?: string | null;
  date?: string | null;
  country?: string | null;
  barcode?: string | null;
  "label-info"?: Array<{ "catalog-number"?: string | null; label?: { name?: string } | null }>;
  "release-group"?: { id: string; "first-release-date"?: string; "secondary-types"?: string[] };
  media?: Array<{ position?: number; format?: string | null; tracks?: MbReleaseTrack[] }>;
  /** What the Cover Art Archive holds for it. */
  "cover-art-archive"?: { artwork?: boolean; count?: number; back?: boolean };
}

/** A release as a search or a release group's listing names it: enough to choose which to ask. */
export interface MbReleaseListed {
  id: string;
  title?: string;
  status?: string | null;
  date?: string | null;
  "track-count"?: number;
  media?: Array<{ "track-count"?: number; format?: string | null }>;
  /** A search's listing names each label's catalog number (a browse's needs inc=labels). */
  "label-info"?: Array<{ "catalog-number"?: string | null }> | null;
}

/** A catalog number as compared: its letters and digits alone ("7243 5 29871 2 2" is
 *  "724352987122"). */
const catalogKey = (c: string | null | undefined): string =>
  (c ?? "").toLowerCase().replace(/[^0-9a-z]/g, "");

/** A copy's track as the match compares it, in its running order. */
export interface CopyTrack {
  title: string;
  secs: number | null;
}

type MbMedium = NonNullable<MbReleaseAnswer["media"]>[number];

/** A medium of videos alone (a DVD's or a Blu-ray's films and clips): no copy in a library of
 *  music holds its tracks. */
const videoMedium = (m: MbMedium): boolean =>
  (m.tracks?.length ?? 0) > 0 && (m.tracks ?? []).every((t) => t.recording?.video === true);

/** A release's media of music, in order (its video media left out). */
export function audioMedia(r: MbReleaseAnswer): MbMedium[] {
  return [...(r.media ?? [])]
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .filter((m) => !videoMedium(m));
}

const tracksOfMedium = (m: MbMedium): MbReleaseTrack[] =>
  [...(m.tracks ?? [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));

/** A release's tracks in running order, every medium of music's in turn (a CD and DVD edition's
 *  videos left out, which a rip of it never holds). */
export function releaseTracks(r: MbReleaseAnswer): MbReleaseTrack[] {
  return audioMedia(r).flatMap(tracksOfMedium);
}

/** The release's tracks a copy is: its whole music, or the one medium its match names. */
export function copyTracksOf(r: MbReleaseAnswer, medium?: number | null): MbReleaseTrack[] {
  if (medium == null) return releaseTracks(r);
  const m = (r.media ?? []).find((x) => x.position === medium);
  return m ? tracksOfMedium(m) : [];
}

/** How many tracks a listed release has. */
export function listedTracks(r: MbReleaseListed): number {
  return r["track-count"] ?? (r.media ?? []).reduce((n, m) => n + (m["track-count"] ?? 0), 0);
}

/** A title without what an edition adds to it ("Song 2 (2012 Remaster)", "Song 2 [Live]",
 *  "Song 2 - Remastered"), as a key; MusicBrainz's curly quotes read as a file's straight ones. */
export const titleCore = (t: string | null | undefined): string => {
  const plain = plainTitle(t ?? "");
  return nameKey(plain.replace(/\s*(?:[([].*|\s-\s.*)$/, "") || plain);
};

/** Within this many seconds, or this share of the track, two lengths are one recording's. */
const LENGTH_SLACK_SECS = 3;
const LENGTH_SLACK_SHARE = 0.02;
/** At least this share of the lengths known on both sides agreeing, and of the titles. */
const LENGTHS_AGREE = 0.8;
const TITLES_AGREE = 0.6;

/** Whether a release track's length (ms) and a copy track's (seconds) are one recording's. */
const sameLength = (ms: number, secs: number): boolean =>
  Math.abs(ms / 1000 - secs) <= Math.max(LENGTH_SLACK_SECS, secs * LENGTH_SLACK_SHARE);

/** Whether a release's track list is this copy's: the same count, and most of the lengths known
 *  on both sides agreeing, and most titles too (where no length is known, the titles alone). */
export function trackListAgrees(copy: readonly CopyTrack[], release: MbReleaseAnswer): boolean {
  return listAgrees(copy, releaseTracks(release));
}

/** The one medium of a release of several that a copy is (a disc of a set kept as its own album),
 *  by its position; null when the release has one medium of music, or none or two agree. */
export function mediumAgrees(copy: readonly CopyTrack[], release: MbReleaseAnswer): number | null {
  const media = audioMedia(release);
  if (media.length < 2) return null;
  const agree = media.filter((m) => listAgrees(copy, tracksOfMedium(m)));
  return agree.length === 1 ? (agree[0].position ?? null) : null;
}

function listAgrees(copy: readonly CopyTrack[], tracks: readonly MbReleaseTrack[]): boolean {
  if (copy.length === 0 || tracks.length !== copy.length) return false;
  let known = 0;
  let lengths = 0;
  let titles = 0;
  copy.forEach((c, i) => {
    const t = tracks[i];
    const ms = t.length ?? t.recording?.length ?? null;
    if (ms != null && c.secs != null) {
      known++;
      if (sameLength(ms, c.secs)) lengths++;
    }
    if (titleCore(c.title) === titleCore(t.title ?? t.recording?.title)) titles++;
  });
  const titlesAgree = titles / copy.length >= TITLES_AGREE;
  if (known === 0) return titlesAgree;
  // every length agreeing is the copy, whatever its titles say (a foreign-language edition)
  return lengths === known || (lengths / known >= LENGTHS_AGREE && titlesAgree);
}

/** Whether a copy's track and a release's track at its place are one: the length agreeing, or
 *  with either length unknown the title. */
function sameTrack(c: CopyTrack, t: MbReleaseTrack): boolean {
  const ms = t.length ?? t.recording?.length ?? null;
  if (ms != null && c.secs != null) return sameLength(ms, c.secs);
  return titleCore(c.title) === titleCore(t.title ?? t.recording?.title);
}

/** The release's track at a copy's track's place (the copy matched to the release, so the two run
 *  in one order), when the two agree; null when they don't, or the place is past the release's
 *  end. */
export function releaseTrackAt(
  copy: readonly CopyTrack[],
  at: number,
  release: MbReleaseAnswer,
  /** The medium the copy is, when its match names one. */
  medium?: number | null,
): MbReleaseTrack | null {
  const tracks = copyTracksOf(release, medium);
  if (at < 0 || at >= copy.length || tracks.length !== copy.length) return null;
  const t = tracks[at];
  return t.recording && sameTrack(copy[at], t) ? t : null;
}

/** What to ask MusicBrainz, strongest first. */
export type ReleaseAsk =
  | { kind: "release"; id: string }
  | { kind: "isrc"; isrc: string }
  | { kind: "barcode"; barcode: string }
  | { kind: "catalog"; catalog: string }
  | { kind: "group" }
  | { kind: "named" };

/** The asks a copy's tags lead to, strongest first, each once: a release id the tags agree on,
 *  the barcode, the catalog number, then ISRCs (a few: one track's recording is on every pressing
 *  and compilation that holds it, so it finds the album but never names the pressing, and it is
 *  asked only when what does name it found nothing), the release group's releases by their track
 *  lists, and last the releases named as the copy is: a group can go by another name than its
 *  release does ("One All" is filed under "One Nil"), or credit its artist in another script. */
export function asksFor(tags: ReadonlyArray<FileTags | null | undefined>, isrcs = 2): ReleaseAsk[] {
  const read = tags.filter((t): t is FileTags => t != null);
  const out: ReleaseAsk[] = [];
  const releaseIds = [...new Set(read.flatMap((t) => (t.releaseId ? [t.releaseId] : [])))];
  if (releaseIds.length === 1) out.push({ kind: "release", id: releaseIds[0] });
  const barcode = read.find((t) => t.barcode)?.barcode;
  if (barcode) out.push({ kind: "barcode", barcode });
  const catalog = read.find((t) => t.catalogNumber)?.catalogNumber;
  if (catalog) out.push({ kind: "catalog", catalog });
  for (const isrc of [...new Set(read.flatMap((t) => t.isrcs))].slice(0, isrcs))
    out.push({ kind: "isrc", isrc });
  out.push({ kind: "group" }, { kind: "named" });
  return out;
}

/** The listed releases worth asking for in full, best first: the copy's track count, then the
 *  catalog number its tags name (one barcode is often on several countries' pressings, which
 *  their catalog numbers tell apart), then the album's own title, then an official one, then the
 *  earliest. A release of another count is never this copy, so it is not asked; one whose count
 *  the answer doesn't give is asked after those whose count agrees. THE SECOND IS OF ANOTHER KIND
 *  than the first where one is as good: an LP's or a cassette's times are often its sleeve's,
 *  seconds off the CD's (a 1971 LP's by up to 18), so two LPs first could turn a CD's copy down. */
export function candidatesOf(
  listed: readonly MbReleaseListed[],
  tracks: number,
  albumTitle: string | null,
  max = 3,
  /** Of the releases titled otherwise than the album, how many at most. */
  othersMax = Infinity,
  /** The catalog number the copy's tags name, when they do. */
  catalog: string | null = null,
): string[] {
  const want = titleCore(albumTitle);
  const catno = catalogKey(catalog);
  let others = 0;
  const rank = (r: MbReleaseListed): number[] => [
    listedTracks(r) === tracks ? 1 : 0,
    catno && (r["label-info"] ?? []).some((l) => catalogKey(l["catalog-number"]) === catno) ? 1 : 0,
    want && titleCore(r.title) === want ? 1 : 0,
    r.status === "Official" ? 1 : 0,
  ];
  const kept = [...new Map(listed.map((r) => [r.id, r])).values()]
    .filter((r) => listedTracks(r) === tracks || listedTracks(r) === 0)
    .sort((a, b) => {
      const x = rank(a);
      const y = rank(b);
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i];
      return (a.date || "9999").localeCompare(b.date || "9999");
    })
    .filter((r) => (want && titleCore(r.title) === want) || others++ < othersMax);
  if (kept.length > 2) {
    const asGood = rank(kept[1]).join();
    const at = kept.findIndex(
      (r, i) => i > 0 && printedTimes(r) !== printedTimes(kept[0]) && rank(r).join() === asGood,
    );
    if (at > 1) kept.splice(1, 0, ...kept.splice(at, 1));
  }
  return kept.slice(0, max).map((r) => r.id);
}

/** The releases of a search by the copy's name worth asking for in full, best first: those of the
 *  copy's count, then the sets with a disc of that count (one kept as its own album), a set always
 *  given a place: an album's own pressings of the count could fill them all. */
export function namedCandidates(
  listed: readonly MbReleaseListed[],
  tracks: number,
  albumTitle: string | null,
  max: number,
): string[] {
  const set = (r: MbReleaseListed): boolean =>
    listedTracks(r) !== tracks && (r.media ?? []).some((m) => m["track-count"] === tracks);
  const whole = candidatesOf(
    listed.filter((r) => !set(r)),
    tracks,
    albumTitle,
    max,
  );
  const discs = candidatesOf(
    listed.filter(set).map((r) => ({ ...r, "track-count": tracks })),
    tracks,
    albumTitle,
    max,
  );
  return [...whole.slice(0, discs.length > 0 ? max - 1 : max), ...discs].slice(0, max);
}

/** Whether a listed release is of a kind whose times are often its sleeve's (vinyl, tape), rather
 *  than read from a disc or a file. */
const printedTimes = (r: MbReleaseListed): boolean =>
  (r.media ?? []).some((m) => /vinyl|shellac|cassette|cartridge|reel/i.test(m.format ?? ""));
