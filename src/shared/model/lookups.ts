import type { CopyFacts } from "./copies";
import type { MediaNode } from "./media";

// What the app looks up about the music on the internet: artist, album and track context
// (MusicBrainz, Wikipedia), a disc's track list, and lyrics.

// ------------------------------------------------------------- Wikidata's facts

/** A date as Wikidata states it, only to the precision it has: a year alone is not the first of
 *  January, so a month and a day are null unless the entry has them. */
export interface WdDate {
  year: number;
  month: number | null;
  day: number | null;
}

/** Another entry a fact points at (a member, a place, an album, a label): its id, and its name
 *  once someone has looked (the names are asked for only then, and null without one). */
export interface WdRef {
  id: string;
  name: string | null;
}

/** What an artist's Wikidata entry says (0.17.0-rc.5). Every field null, or a list empty, when
 *  the entry doesn't say. */
export interface ArtistFacts {
  /** A group (a band, a duo, an orchestra) or a person, when the entry makes it plain. */
  kind: "group" | "person" | null;
  /** A group's start (P571) and end (P576), and where it began (P740). */
  formed: WdDate | null;
  dissolved: WdDate | null;
  formedIn: WdRef | null;
  /** A group's members (P527), in the entry's order. */
  members: WdRef[];
  /** A person's birth (P569), death (P570) and birthplace (P19). */
  born: WdDate | null;
  died: WdDate | null;
  birthplace: WdRef | null;
  /** The official website (P856) and the Bandcamp page (P3283, as an address). */
  website: string | null;
  bandcamp: string | null;
  /** The logo (P154): a file on Wikimedia Commons, by its name. */
  logo: string | null;
  /** Who the entry says influenced them (P737), in its order (0.18.0). Absent on facts read
   *  before it was: asked again when someone looks. */
  influences?: WdRef[];
}

/** What an album's Wikidata entry says (0.17.0-rc.5). */
export interface AlbumFacts {
  /** Its publication date (P577). */
  released: WdDate | null;
  /** Its record labels (P264). */
  labels: WdRef[];
  /** The albums before and after it: its series' (P179 or P361, with follows and followed by),
   *  else its own (P155, P156). */
  follows: WdRef | null;
  followedBy: WdRef | null;
}

/** A song's video on YouTube (P1651): its id there, its length when the entry gives one, and
 *  whether the entry marks it as the one to prefer. The app links it and never contacts YouTube. */
export interface SongVideo {
  id: string;
  secs: number | null;
  preferred: boolean;
}

/** What a song's Wikidata entry says (0.17.0-rc.5). */
export interface SongFacts {
  /** Its videos (P1651), the deprecated ones left out. */
  videos: SongVideo[];
  /** Its publication date (P577). */
  released: WdDate | null;
  /** The album it was released as a single from (P13602). */
  album: WdRef | null;
}

/** An artist's logo (0.17.0-rc.5), ready to draw as a mark in the theme's ink: the picture cut
 *  to its own box, a PNG as a data address, with its size and where it came from. Drawn above
 *  the name, never in place of it or of the photo. */
export interface ArtistLogo {
  src: string;
  width: number;
  height: number;
  source: "fanart.tv" | "wikidata";
  /** The same mark kept larger (0.18.0), for the Gallery's artist moment, which fills a screen
   *  with it; null where the picture was no taller than the small one. A logo kept before it has
   *  none (lookups/artistLogo asks again for those). */
  large?: { src: string; width: number; height: number } | null;
}

/** What MusicBrainz's own artist answer says (0.17.0-rc.5): the facts line's second source, for
 *  an artist Wikidata says less about, read from the request the lookup makes anyway. */
/** One stint of a member in a band, as MusicBrainz's "member of band" relation says it. */
export interface BandMember {
  name: string;
  /** Their MusicBrainz id, when the answer gives one; none for someone only the band's Wikipedia
   *  article names, whom MusicBrainz may not know. */
  id: string | null;
  /** When they joined and left, as MusicBrainz dates them ("1992-02-14", "1993"); end null while
   *  they're in the band, or when it doesn't know. */
  begin: string | null;
  end: string | null;
  /** They left, whether or not MusicBrainz knows when. */
  ended: boolean;
  /** Their instruments and voice as MusicBrainz names them ("lead vocals", "drums (drum set)"). */
  roles: string[];
  /** An additional member: on tour, or alongside the band rather than in it (a supporting
   *  musician is one too). */
  additional: boolean;
  /** A supporting musician, never a member: MusicBrainz's way of entering a touring player (Iron
   *  Maiden's keyboardist on tour since 1988). Absent on a lineup saved before they were read:
   *  asked again when someone looks. */
  supporting?: boolean;
  /** The name the band credits them under in this stint, where MusicBrainz records one that isn't
   *  their own (a stage persona: Ghost's singer as Papa Emeritus II); null where it records none.
   *  Absent on a lineup saved before it was read: asked again when someone looks. */
  credit?: string | null;
}

export interface MbArtistFacts {
  /** A group (Group, Orchestra, Choir) or a person, when MusicBrainz types it so. */
  kind: "group" | "person" | null;
  /** Its life-span's begin and end as MusicBrainz dates them ("1990", "1968-03-23"): a group's
   *  start and end, a person's birth and death. */
  begin: string | null;
  end: string | null;
  /** Whether MusicBrainz says it is over (a group ended, a person died), which it can without a
   *  date. Absent on an answer saved before it was read. */
  ended?: boolean;
  /** Where it began (begin-area): a group's city, a person's birthplace. */
  beginArea: string | null;
  /** A group's members, the current ones (all of them when none is current), in its order. */
  members: string[];
  /** A group's whole lineup over the years (0.18.0, the Liner Notes band chart): every member's
   *  stints with their dates and instruments, the band first by when they joined, additional
   *  members after; empty for a person. What MusicBrainz leaves out is filled from the
   *  band's Wikipedia article and Wikidata as someone looks (0.20.0, lookups/bandLineup), and so
   *  are the members. Absent on an answer saved
   *  before it was read: asked again when someone looks. */
  lineup?: BandMember[];
  /** Its links by kind: the official homepage and its Bandcamp page. */
  website: string | null;
  bandcamp: string | null;
}

// ------------------------------------------------------------- artist context

export interface ArtistInfo {
  /** MusicBrainz's canonical name for the matched artist. */
  name: string;
  /** Wikipedia summary extract, when the chain resolved one. */
  summary: string | null;
  wikipediaUrl: string | null;
  musicbrainzUrl: string | null;
  /** The artist's photo: the lead picture of their Wikipedia article (0.11.0), or null when
   *  the article has none. Absent on an answer cached before it was read (asked again). */
  image?: string | null;
  /** Its Wikidata entry's id (0.17.0-rc.5), null when there is none. Absent on an answer
   *  saved before it was read: asked again when someone looks. */
  wikidata?: string | null;
  /** With no entry linked by MusicBrainz, Wikidata was asked for one by the MusicBrainz id (0.20.0).
   *  Absent where it wasn't: asked when someone looks. */
  entryAsked?: boolean;
  /** What that entry says: null with no entry; absent while it hasn't been read (a lookup no one
   *  is waiting on reads only an entry it downloads anyway, and the first look reads the rest). */
  wikidataFacts?: ArtistFacts | null;
  /** What MusicBrainz's artist answer says (0.17.0-rc.5): null with no match. Absent on an answer
   *  saved before it was read: asked again when someone looks. */
  musicbrainzFacts?: MbArtistFacts | null;
  /** Some of the answer's requests went unanswered (MusicBrainz or Wikipedia busy or away): shown
   *  as far as it goes, never kept, and asked again (0.18.0). Absent on a whole answer. */
  incomplete?: boolean;
}

/**
 * AN ARTIST'S CHOSEN PICTURE (0.13.0 round 7, like Plexamp: Wikipedia's lead image is often a
 * poor stage photo). Within the rules that a photo changes only when asked (choosing is asking,
 * and nothing replaces a choice but another, or a reset) and that no API key ships: another
 * image from the artist's Wikipedia article, one of their album covers in the library, or a
 * picture file (copied into the app's data, so moving the original loses nothing). It outranks
 * every other picture: the page's, the Artists view's rows, the Library's Artists card.
 */
export type ArtistChoice =
  /** An image from the artist's Wikipedia article (its address on Wikimedia). */
  | { kind: "image"; url: string }
  /** One of the artist's album covers: the album by server and title, so a cover whose address
   *  moves (the streamer's drive, after a standby) is found again; `url` as it was chosen. */
  | { kind: "cover"; url: string; album: string; serverUdn: string | null }
  /** A picture file, copied into the app's data under `file`. */
  | { kind: "file"; file: string };
// (0.14.0) A picture or a cover chosen is copied into the app's data too, and drawn from the copy
// (main/lookups/choiceCopies): main keeps the copy's name beside the choice, never a window.

/** A picture offered in the chooser (0.14.0): the address chosen, a smaller one for its tile where
 *  the source has one (Wikimedia Commons), its full size where the source says (Wikipedia and
 *  Commons), and the file's page there. */
export interface PictureOffer {
  url: string;
  thumb: string | null;
  width: number | null;
  height: number | null;
  page: string | null;
}

/** A picture chosen for an artist as a window draws it (ipc artistChoices): the address to draw
 *  (its kept copy, 0.14.0, once made), the address it was offered at (a moved cover found again;
 *  the chooser finds its tile by it), what it is, and whether a reset brings back the artist's
 *  Wikipedia photo (one is known, and no picture of the server's own outranks it), which the
 *  reset's label says. */
export interface ChosenPicture {
  kind: ArtistChoice["kind"];
  url: string;
  offered: string;
  photoAfter: boolean;
}

/** A label, and how many of an album's first year's releases name it. */
export interface YearLabel {
  name: string;
  releases: number;
}

export interface AlbumInfo {
  /** MusicBrainz's canonical title for the matched release group. */
  title: string;
  /** Year of first release, e.g. "2011". */
  year: string | null;
  /** Release-group primary type, e.g. "Album", "EP". */
  type: string | null;
  /** Its secondary types, e.g. "Compilation", "Live" (0.17.0-rc.5). Absent on an answer saved
   *  before (asked again when someone looks). */
  secondaryTypes?: string[];
  /** MusicBrainz's label for it, when known: the one most releases of its first year name. */
  label: string | null;
  /** Every label those releases name, the most named first (shared/albumNotes picks among them).
   *  Absent on an answer saved before, whose label is the earliest release's, whichever country's
   *  that was: asked again when someone looks. */
  yearLabels?: YearLabel[];
  /** MusicBrainz genre tags, most-voted first. */
  genres: string[];
  /** The genres are MusicBrainz's curated ones (its free tags before). Absent on an answer saved
   *  before: asked again when someone looks. */
  genresCurated?: boolean;
  /** Release-level relationship credits (producer etc.), when MB has them. */
  credits: Array<{ role: string; name: string }>;
  /** Wikipedia summary extract, when the chain resolved one. */
  summary: string | null;
  wikipediaUrl: string | null;
  musicbrainzUrl: string | null;
  /** Its Wikidata entry's id (0.17.0-rc.5), null when there is none. Absent on an answer
   *  saved before it was read: asked again when someone looks. */
  wikidata?: string | null;
  /** As an artist's (ArtistInfo.entryAsked). */
  entryAsked?: boolean;
  /** What that entry says: null with no entry; absent while it hasn't been read (a lookup no one
   *  is waiting on reads only an entry it downloads anyway, and the first look reads the rest). */
  wikidataFacts?: AlbumFacts | null;
  /** The series MusicBrainz lists it in (0.20.0): the lists and awards among them are
   *  shared/albumLists' to say. Absent on an answer saved before: asked again when someone looks. */
  series?: AlbumSeries[];
  /** The albums tied to it (its covers, remixes, live performances and the sets it is in). */
  related?: RelatedAlbum[];
  /** What MusicBrainz's readers rate it, null with no votes. */
  rating?: AlbumRating | null;
  /** Some of the answer's requests went unanswered (MusicBrainz busy or away): shown as far as it
   *  goes, never kept, and asked again (0.18.0). Absent on a whole answer. */
  incomplete?: boolean;
}

/** A series an album is in, as MusicBrainz links it: a magazine's list, an award, a book's. */
export interface AlbumSeries {
  /** "Rolling Stone: 500 Greatest Albums of All Time: 2023 edition". */
  name: string;
  /** What tells it from a series of the same name ("2005 edition"). */
  note: string | null;
  /** The number it is linked under, as written: a place ("6"), an award's year ("1998 winner"). */
  number: string | null;
}

/** How an album is tied to another: a cover of the whole album, a remix of it, a live performance
 *  of it, a set it is in, the album it is itself one of those of, or one of the albums in it. */
export type AlbumTie = "cover" | "remix" | "live" | "collection" | "original" | "within";

/** An album tied to another (main/lookups/albumStanding). */
export interface RelatedAlbum {
  /** The release group's id. */
  id: string;
  title: string;
  year: number | null;
  /** Whose it is, as credited, and their MusicBrainz id where it is one artist's. */
  artist: string | null;
  artistId: string | null;
  how: AlbumTie;
  /** The cover to show, and the library's copy of it: filled for the window, never kept. */
  cover?: string | null;
  copy?: ArtistAlbum["copy"];
}

/** An album's rating by MusicBrainz's readers: the average of five stars, and of how many. */
export interface AlbumRating {
  stars: number;
  votes: number;
}

export interface TrackInfoQuery {
  artist: string;
  title: string;
  album: string | null;
  /** Playing length in seconds, if known — disambiguates same-titled recordings. */
  duration: number | null;
  /** What the play says of the copy playing it (its picture, rate, depth, length; shared/model
   *  copies playingFacts), so the library's copy it is can be told from another of the album. */
  facts?: CopyFacts;
}

/** How an album copy's release was found (0.18.0, Liner Notes step 1; main/data/albumMatches):
 *  by the MusicBrainz release id its files' tags name, an ISRC, the barcode, the catalog number,
 *  its track list among the album's releases, a person's choice, or none agreeing. */
export type MatchHow = "tags" | "isrc" | "barcode" | "catalog" | "tracklist" | "chosen" | "none";

/** Which album copy the release chooser is about: a library album by its server and id, or the
 *  album of the track playing. */
export type AlbumReleaseRef =
  | {
      album: {
        serverUdn: string;
        id: string;
        /** What the server calls it, for an album come to through its folders, where the id can be
         *  another than the library's. */
        title?: string;
        artist?: string | null;
        year?: string | null;
      };
    }
  | { playing: TrackInfoQuery };

/** Which album its notes are asked of: a copy, or an album the library doesn't have, by its
 *  MusicBrainz release group. */
export type AlbumNotesRef = AlbumReleaseRef | { group: string };

/** A release as the chooser lists it: what tells one pressing of an album from another. */
export interface ReleaseChoice {
  /** The MusicBrainz release's id. */
  id: string;
  title: string;
  date: string | null;
  /** MusicBrainz's country code ("GB"; "XE" Europe, "XW" worldwide). */
  country: string | null;
  label: string | null;
  catalog: string | null;
  /** Each medium's format, in order ("CD", "CD"). */
  formats: string[];
  tracks: number | null;
  status: string | null;
  /** MusicBrainz's note telling it from its siblings ("remastered"). */
  note: string | null;
  /** Its track count is the copy's. */
  fits: boolean;
}

/** The releases a copy could be, and whether MusicBrainz answered for all of them (now, or within
 *  the thirty days a listing is kept); false, some may be missing or out of date. */
export interface ReleaseListing {
  choices: ReleaseChoice[];
  whole: boolean;
}

/** An album copy's release as the chooser opens on it, asking nothing. */
export interface AlbumReleaseState {
  title: string;
  artist: string | null;
  /** The copy's track count. */
  tracks: number;
  /** Its match: the release (null when none agreed, or a person said none), how, and whether a
   *  person chose it; null when it isn't matched yet. */
  match: {
    release: string | null;
    how: MatchHow;
    chosen: boolean;
    /** The disc of the release this copy is, when it is one disc of a set. */
    medium?: number;
  } | null;
  /** The matched release's row, from its kept answer. */
  release: ReleaseChoice | null;
  /** The year the album first came out (its release group's), from the same answer. */
  firstYear?: number | null;
  /** A later version of the app keeps this copy's match in a shape this one doesn't read: it is
   *  settled, and this version neither matches nor chooses for it. */
  later?: boolean;
}

/** Whether a match names the pressing itself, not only the album: a release id in the files'
 *  tags, a barcode, a catalog number, or a person's choice. A track list, or the recordings'
 *  codes, finds the right album among pressings that share them, so the screen shows only the
 *  album's facts (its label and year) for those, and the chooser says how it was matched. */
export function pressingKnown(match: { how: MatchHow; chosen: boolean }): boolean {
  return match.chosen || match.how === "tags" || match.how === "barcode" || match.how === "catalog";
}

/** One scan of a release on the Cover Art Archive (the back cover, a booklet page, the disc), as
 *  the Liner Notes screen shows it. */
export interface ReleaseScan {
  /** The archive's types for it: Front, Back, Booklet, Medium, Tray and the like. */
  types: string[];
  comment: string | null;
  /** The 1200 px rendering where the archive has one. */
  url: string;
  /** Its 250 px rendering, for the strip's small squares; null without one. */
  thumb?: string | null;
}

/** The record in hand (0.18.0, the Liner Notes screen): the copy's release as the chooser knows
 *  it, and the matched release's scans. */
export interface AlbumRecord {
  state: AlbumReleaseState;
  /** null when the copy matched no release, the archive holds none of it, or Missing album art
   *  is off. */
  scans: ReleaseScan[] | null;
  /** Whose scans they are: the matched release's own, or (none of its own on the archive)
   *  another pressing of the album, with what says which. */
  scansOf?: { own: boolean; date: string | null; country: string | null; formats: string[] } | null;
}

/** WHO PLAYED ON WHICH TRACK (0.18.0, the Album tab): a matched release's credits as a grid, the
 *  release's tracks across, the people down, read from the release's kept answer. */
export interface AlbumCreditGrid {
  /** The release's tracks in running order: their number on it and their title. */
  tracks: Array<{ number: string; title: string }>;
  /** Each person once a kind of credit (playing, writing, production), their roles, and the
   *  tracks they're on (by place in `tracks`) with what they did on each. */
  people: Array<{
    name: string;
    /** Their MusicBrainz id, when the release's answer gives one (their name a link by it). */
    id: string | null;
    kind: "performers" | "writing" | "production";
    roles: string[];
    on: Array<{ track: number; roles: string[] }>;
  }>;
}

/** WHERE IT WAS MADE (0.18.0, the Album and Track tabs): the places a release and its recordings
 *  were made at, as MusicBrainz links them, each once a role. */
export interface AlbumPlaces {
  /** How many tracks the release has (a place on all of them names no tracks). */
  tracks: number;
  /** A set's discs, each's track count in order, when it has more than one: a place's tracks are
   *  then named by disc, as each disc's own numbers begin at 1. */
  discs?: number[];
  places: Array<{
    /** MusicBrainz's link, as words: "Recorded at", "Mixed at", "Mastered at". */
    role: string;
    place: string;
    /** Its area (a city or a neighborhood), when MusicBrainz says. */
    area: string | null;
    /** When, as MusicBrainz dates it ("1993-08"), each end when known. */
    begin: string | null;
    end: string | null;
    /** The tracks made there (by place on the release), in order. */
    on: number[];
  }>;
}

/** A single from an album (0.18.0, the Album tab): its title as MusicBrainz lists it, when it came
 *  out, and which of the album's tracks it is (by place on the copy). */
export interface AlbumSingle {
  title: string;
  date: string | null;
  track: number;
}

/** EVERY VERSION OF THE ALBUM (0.18.0, the Album tab): its release group's releases, each with the
 *  library's copies matched to it and whether it is the one the screen's copy was matched to. */
export interface AlbumVersions {
  versions: Array<
    ReleaseChoice & {
      /** The library's copies matched to this release, by server and id. */
      yours: Array<{ serverUdn: string; id: string; title: string; artist: string | null }>;
      /** The release the screen's copy was matched to. */
      current: boolean;
    }
  >;
}

/** AN ALBUM THE LIBRARY DOESN'T HAVE, AS MUSICBRAINZ LISTS IT (0.18.0, Liner Notes): its versions,
 *  and from its earliest official version that lists its tracks (the one read): those tracks, who
 *  played on them, where they were made and its booklet, by its release group. */
export interface AlbumOfGroup {
  /** Its versions, oldest first, as the chooser words them (none of them yours, none current). */
  versions: AlbumVersions["versions"];
  /** The version read: its label, catalog number, date, country and formats. */
  release: ReleaseChoice | null;
  /** That version's tracks: the disc, the track's number as printed, its title and its length, and
   *  whose it is where that isn't the album's own artist (a compilation's, a guest's). */
  tracks: Array<{
    disc: number;
    number: string;
    title: string;
    seconds: number | null;
    artist?: string;
  }>;
  /** Who played on which track, from that version's credits, as a copy's grid. */
  credits: AlbumCreditGrid | null;
  /** Where it was made, as a copy's. */
  places: AlbumPlaces | null;
  /** Its booklet on the Cover Art Archive (with Missing album art on), and whose it is. */
  scans: ReleaseScan[] | null;
}

/** INFLUENCES AND FOLLOWERS (0.18.0, the Artist tab): who an artist names as an influence and who
 *  names them, each marked when the library has them. */
/** A related artist on Liner Notes' Artist tab (0.18.0): who they are, whether the library has
 *  them, and, for the ones shown, their MusicBrainz id (a touch holds the screen on them by it) and
 *  a picture standing in for their photo. */
/**
 * WHO A SHARED CREDIT'S ARTIST IS (0.18.0-rc.4): a track a credit of several names plays
 * ("ISOxo & Brutalismus 3000" on ISOxo's album, "Dusk Parade feat. June Vale"), the artist Liner
 * Notes' Artist tab is about, as the credit writes them, and the others it names, in its order.
 */
export interface CreditArtist {
  artist: string;
  alongside: string[];
}

export interface ArtistTie {
  name: string;
  inLibrary: boolean;
  /** Another act by the name of one the library has (main's relatedTies). */
  namesake?: boolean;
  mbid?: string | null;
  image?: string | null;
}

/** The bands around an artist (0.19.0, Liner Notes' Artist tab): the others a band's members are or
 *  were in, each with who links it, or a person's own (no one named on them). */
export interface MemberBands {
  kind: "group" | "person";
  bands: Array<ArtistTie & { members: string[] }>;
  /** MusicBrainz didn't answer for one or more of the members (busy or away), so theirs are missing:
   *  asked again while the section is shown. */
  incomplete?: boolean;
}

/** The most related artists a section shows, opened (a giant is named as an influence by hundreds);
 *  main dresses these with an id and a picture. Closed, a section shows the one row that fits. */
export const TIES_SHOWN = 48;

export interface ArtistInfluences {
  /** Who they name as an influence, the library's first. */
  influences: Array<ArtistTie & { qid: string }>;
  /** Who names them as an influence, the library's first. */
  followers: Array<ArtistTie & { qid: string }>;
}

/** An album's sound as measured (0.18.0, "sounds like, in your library"): the means of its
 *  measured tracks' dynamic range, loudness, loudness range, tonal balance and stereo width. */
export interface AlbumSound {
  dr: number;
  lufs: number | null;
  lra: number | null;
  tone: number[];
  width: number | null;
}

/** The library's albums closest in sound to one (0.18.0, the Album tab). */
export interface SoundsLike {
  self: AlbumSound;
  near: Array<{ copy: NonNullable<ArtistAlbum["copy"]>; sound: AlbumSound }>;
}

/** A pressing as Discogs lists it (0.18.0, with the reader's own Discogs token): who made it and
 *  what is stamped on it, for an album whose match names its pressing. Its text only: no
 *  pictures, no marketplace or community figures. */
export interface DiscogsPressing {
  /** The release's page on discogs.com, where "Data provided by Discogs." links. */
  url: string;
  country: string | null;
  /** As Discogs dates it: "2000-10-30", "2000-10", "2000". */
  released: string | null;
  /** Each format as Discogs words it: "CD, Album, Remastered", "2 × Vinyl, LP". */
  formats: string[];
  /** The companies that made the record (pressed, mastered, cut, recorded), in Discogs's order. */
  companies: { role: string; name: string }[];
  /** The people credited with its mastering and cutting. */
  credits: { role: string; name: string; tracks: string | null }[];
  /** What is printed or stamped on it: its matrix and run-out, SID codes, barcode. */
  identifiers: { type: string; value: string; description: string | null }[];
  notes: string | null;
  /** When it was read from Discogs (ms since the epoch): its terms let it show six hours at most,
   *  so a screen left up drops it then and asks again. */
  readAt: number;
}

/** What kind of album MusicBrainz files a release group as, by its secondary types: a studio album
 *  has none; a live compilation is live; anything else MusicBrainz names (a soundtrack, a remix
 *  album, a mixtape) is other. */
export const ALBUM_KINDS = ["studio", "live", "compilation", "demo", "other"] as const;
export type AlbumKind = (typeof ALBUM_KINDS)[number];

/** The longest discography read, in albums: an artist with more has none shown, and a line says so. */
export const DISCOGRAPHY_MAX = 300;

/** One of an artist's albums as MusicBrainz lists their discography (0.18.0, Liner Notes step 4):
 *  its release group, and the library's copy of it when the library has one. */
export interface ArtistAlbum {
  /** The release group's id. */
  id: string;
  title: string;
  /** Its first release's year, when MusicBrainz knows it. */
  year: number | null;
  /** When it comes out, as exactly as MusicBrainz knows ("2027-01-15", "2027-01", "2027"), while
   *  that is still to come and the library has no copy. */
  coming?: string;
  kind: AlbumKind;
  /** MusicBrainz's note telling it from a same-named album ("Blue Album"), or null. */
  note: string | null;
  /** The cover to show: the library copy's art, else (Missing album art on) the Cover Art
   *  Archive's front of its release group; null for none. */
  cover: string | null;
  /** A copy in the library (by its matched release's group, else by its title): the page's album
   *  node a click holds the Liner Notes screen on; null when the library lacks it. */
  copy: {
    serverUdn: string;
    id: string;
    title: string;
    artist: string | null;
    artUrl: string | null;
  } | null;
}

/** One of the library's albums by someone else with songs of an artist's on it (main's appearsOn). */
export interface AppearsOnAlbum extends ArtistAlbum {
  /** Whose album it is. */
  by: string | null;
  /** How many of its tracks are theirs. */
  tracks: number;
}

/** Whose new releases the Library shows (0.19.0): the artists played most, the ones the library has
 *  albums by, or the ones ListenBrainz's listeners play most. */
export const RELEASES_BY = ["most", "library", "popular"] as const;
export type ReleasesBy = (typeof RELEASES_BY)[number];
/** How far back the ones already out reach: 30 days, three months, six or a year. */
export const RELEASES_SPANS = ["month", "quarter", "half", "year"] as const;
export type ReleasesSpan = (typeof RELEASES_SPANS)[number];
/** The plays, ever, that make an artist one of the most played. */
export const MOST_PLAYED_FROM = 10;

/** An album or an EP just out, or on its way (main/lookups/newReleases). */
export interface NewRelease {
  /** The release group's id. */
  id: string;
  title: string;
  /** Its artist credit, as MusicBrainz has it. */
  artist: string;
  /** The artist's MusicBrainz id, where the credit is one artist's. */
  artistId: string | null;
  /** The day it comes out ("2026-12-25"). */
  date: string;
  /** Out by today, on this computer's calendar. */
  out: boolean;
  ep: boolean;
  /** The library copy's cover, else (Missing album art on) the Cover Art Archive's; null for none. */
  cover: string | null;
  /** The library's copy, when it has one. */
  copy: ArtistAlbum["copy"];
  /** Its place by its artist, the most played (or most popular) first, the ones out and the ones
   *  coming counted together: which of one day's stands first. */
  place: number;
}

/** One of an artist's most-played songs (0.20.0, Liner Notes' Artist tab), as ListenBrainz counts
 *  them: how often everyone there has played it, and the library's copy where it has one. */
export interface TopSong {
  title: string;
  /** Its artist credit, as ListenBrainz has it. */
  artist: string;
  album: string | null;
  seconds: number | null;
  plays: number;
  copy: MediaNode | null;
}

export interface NewReleases {
  /** Whose they are: as asked, or the one picked for an ask that left it open. */
  by: ReleasesBy;
  /** Out in the time asked for, the most played (or most popular) artist's first. */
  out: NewRelease[];
  /** On their way, the soonest first. */
  coming: NewRelease[];
}

/** Who made a picture and under which license (0.18.0, Liner Notes step 5), as its file's page on
 *  Wikimedia Commons says; either may be missing. */
export interface PictureCredit {
  author: string | null;
  license: string | null;
}

/** One line of a recording's lineage (0.18.0, Liner Notes step 4): how it is linked to another
 *  recording, and that recording. */
export interface LineageLine {
  kind: "remix-of" | "remixed-as" | "samples" | "sampled-in" | "mashes-up" | "mashed-up-in";
  title: string;
  artist: string | null;
  /** The other recording's artist's MusicBrainz id, when one artist alone is credited (their name a
   *  link by it); null for a shared credit, or a line kept before ids were read. */
  artistId?: string | null;
  /** The other recording's MusicBrainz id. */
  recording: string;
  /** The library's copy of it, where it has one. */
  copy?: MediaNode | null;
}

/** An album of the library a person is on (0.18.0, Liner Notes step 4): the album, and their roles
 *  on it (empty when the album is theirs). */
export interface PersonAlbum {
  copy: NonNullable<ArtistAlbum["copy"]>;
  roles: string[];
}

/** Another artist in the library this one has worked with (0.18.0, Liner Notes step 4): who links
 *  them (a person on both artists' albums, with their role on the other's; or a person on this
 *  artist's albums whose own albums these are, role null), and the linked albums. */
export interface WorkedWith {
  artist: string;
  people: Array<{ name: string; role: string | null }>;
  albums: Array<NonNullable<ArtistAlbum["copy"]>>;
}

/** A person's pick in the chooser: a release (its id or MusicBrainz link), none of them, or
 *  matching it again. */
export type AlbumReleasePick = { release: string } | { none: true } | { again: true };

export interface TrackCredit {
  /** Human role: an instrument name, "Lead vocals", "Producer", "Composer"… */
  role: string;
  name: string;
  /** Their MusicBrainz id (0.18.0), so a name leads to the same person, never a namesake. */
  id?: string | null;
}

/**
 * Recording-level credits for the playing track — who is actually ON it.
 * Groups mirror how MusicBrainz relates people to a recording: performers
 * (instrument/vocal relationships on the recording), production (producer,
 * engineering, mixing), and writing (composer/lyricist from the linked work).
 * Any group can be empty; coverage varies a lot by catalogue era.
 */
/**
 * A NOTES LOOKUP MUSICBRAINZ NEVER ANSWERED (busy or away), as the window and a second screen are
 * told it: nothing to show and nothing kept, so it is asked again, and the view can say so. Never
 * "nothing on record", which is null and kept. Main's lookups say it among themselves as undefined.
 */
export interface NotesUnanswered {
  unanswered: true;
}
export const NOTES_UNANSWERED: NotesUnanswered = { unanswered: true };
export const isUnanswered = (v: unknown): v is NotesUnanswered =>
  typeof v === "object" && v != null && (v as { unanswered?: unknown }).unanswered === true;

export interface TrackInfo {
  /** MusicBrainz's canonical title for the matched recording. */
  title: string;
  performers: TrackCredit[];
  production: TrackCredit[];
  writing: TrackCredit[];
  musicbrainzUrl: string | null;
  /** The song's Wikipedia summary, from the recording's work (0.17.0): null with no linked work,
   *  a work with no page, or a medley (several works, the first only one part of it). For a
   *  cover it is the song's page, which may open with another artist. */
  summary: string | null;
  wikipediaUrl: string | null;
  /** When the recording first came out, as MusicBrainz dates it ("1997-01-29", or a year alone),
   *  null when it doesn't (0.17.0-rc.5). Absent on an answer saved before (asked again). */
  firstReleased?: string | null;
  /** The year the playing album first came out, from the same answer's releases of that title
   *  (0.17.0-rc.5), null when none of them is dated or none matched. */
  albumYear?: number | null;
  /** How the recording performs its one song, as MusicBrainz marks the link ("cover", "live",
   *  "partial"…; 0.17.0-rc.5): empty for a plain performance or with no one song. Absent on an
   *  answer saved before (asked again when someone looks). */
  performance?: string[];
  /** The song's Wikidata entry's id, from the recording's one work, (0.17.0-rc.5), null when MusicBrainz links none. Absent on an answer
   *  saved before it was read: asked again when someone looks. */
  wikidata?: string | null;
  /** What that entry says: null with no entry; absent while it hasn't been read (a lookup no one
   *  is waiting on reads only an entry it downloads anyway, and the first look reads the rest). */
  wikidataFacts?: SongFacts | null;
  /** Some of the answer's requests went unanswered (MusicBrainz busy or away): shown as far as it
   *  goes, never kept, and asked again (0.18.0). Absent on a whole answer. */
  incomplete?: boolean;
}

// ------------------------------------------------------------------- lyrics

export interface LyricsQuery {
  artist: string;
  title: string;
  album: string | null;
  /** Track length in seconds, if known — LRCLIB uses it for exact matching. */
  duration: number | null;
}

export interface LyricsResult {
  plain: string | null;
  /** LRC-format synced lyrics ("[mm:ss.xx] line"), when the record has them. */
  synced: string | null;
  instrumental: boolean;
}

// ------------------------------------------------------------------ disc tracks

/** One track of a disc as MusicBrainz lists it (0.10.0, the CD): its number, its title and
 *  its length when the release gives one. */
export interface DiscTrack {
  n: number;
  title: string;
  secs: number | null;
}

/** A disc's track list from the MusicBrainz release its cover came from: the medium whose
 *  track count (and, among equals, whose length) matches the disc in the player. */
export interface DiscTracks {
  releaseId: string;
  tracks: DiscTrack[];
}
