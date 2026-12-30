// THE SERVICES THE APP TALKS TO (0.15.0: the site's and PRIVACY.md's "complete list" of what
// leaves the machine had drifted from the code, missing fanart.tv,
// Wikimedia Commons and the background artist lookups). One home: every request the main process
// logs names one of these (loggedFetch takes a ServiceId), so a new service cannot be called
// without a line here, and services.test.ts holds PRIVACY.md's list to the internet
// ones' hosts.

export interface Service {
  /** Where the requests go: devices on the local network, the internet, or either (art is kept
   *  wherever its source keeps it). */
  where: "lan" | "internet" | "either";
  /** The hosts an internet service is reached at, as PRIVACY.md names them. */
  hosts?: readonly string[];
  /** What an internet service is asked for: the rows of PRIVACY.md's table that name its hosts, by
   *  their first column. A second use of a service is a second row, held both ways by
   *  services.test (one host once had let a new use go unlisted). */
  uses?: readonly string[];
  /** What it is sent, in the reader's words. */
  sent: string;
}

export const SERVICES = {
  upnp: { where: "lan", sent: "browsing, searching and queueing on your local media servers" },
  ssdp: { where: "lan", sent: "finding your streamer and local media servers" },
  "media-art": { where: "lan", sent: "a track's file, for the art inside it" },
  "media-tags": { where: "lan", sent: "a track's file, for the tags inside it" },
  "media-audio": { where: "lan", sent: "a track's file, to analyze its audio" },
  demo: { where: "lan", sent: "the built-in demo streamer, on your own computer" },
  art: {
    where: "either",
    sent: "album art, station logos and artist pictures, from where each is kept",
  },
  lrclib: {
    where: "internet",
    hosts: ["lrclib.net"],
    uses: ["Lyrics"],
    sent: "a track's title, artist, album and duration, when it plays or you open it in Liner Notes",
  },
  musicbrainz: {
    where: "internet",
    hosts: ["musicbrainz.org"],
    uses: ["Liner notes", "Album matching", "Artist photos", "Missing album art"],
    sent: "artist and album names, a CD's release, and the codes in your files' tags",
  },
  wikidata: {
    where: "internet",
    hosts: ["wikidata.org"],
    uses: ["Liner notes", "Artist photos", "Related artists"],
    sent: "an artist's or album's identifier from MusicBrainz, and an artist's Wikidata identifier or Wikipedia article when the Liner Notes screen asks who names them as an influence, or who was in a band",
  },
  wikipedia: {
    where: "internet",
    hosts: ["wikipedia.org"],
    uses: ["Liner notes", "Artist photos", "Related artists"],
    sent: "an article's title",
  },
  commons: {
    where: "internet",
    hosts: ["commons.wikimedia.org", "upload.wikimedia.org", "thumb.wikimedia.org"],
    uses: [
      "Artist photos",
      "Related artists",
      "Picture suggestions",
      "Artist logos",
      "Photo credits",
    ],
    sent: "an artist's name, when you look for a picture of them, their logo's file name, when you open their page or the Artist tab, and their photo's file name, when the Gallery shows it",
  },
  fanart: {
    where: "internet",
    hosts: ["fanart.tv"],
    uses: ["Artist logos", "fanart.tv photos, logos, backdrops and disc art"],
    sent: "an artist's MusicBrainz identifier, with your key, when you open their page, the Artist tab or the Liner Notes screen on one of their albums, or look for a picture of them",
  },
  discogs: {
    where: "internet",
    hosts: ["discogs.com"],
    uses: ["Edition details"],
    sent: "an album's barcode or catalog number, with your token, when the Liner Notes screen opens on an album matched to its exact release",
  },
  caa: {
    where: "internet",
    hosts: ["coverartarchive.org", "archive.org"],
    uses: ["Missing album art", "New releases"],
    sent: "an album's MusicBrainz identifier",
  },
  "radio-browser": {
    where: "internet",
    hosts: ["radio-browser.info"],
    uses: ["Radio directory"],
    sent: "your station searches",
  },
  listenbrainz: {
    where: "internet",
    hosts: ["listenbrainz.org"],
    uses: ["Related artists", "Most-played songs", "New releases", "Hearts", "Scrobbles"],
    sent: "your listens and hearts, with your token, artists' MusicBrainz identifiers, when the Liner Notes screen shows related artists, an artist's most-played songs or who covered a song, and the dates of the new releases to list",
  },
  github: {
    where: "internet",
    hosts: ["github.com"],
    uses: ["Update check"],
    sent: "a request for the latest release",
  },
} as const satisfies Record<string, Service>;

export type ServiceId = keyof typeof SERVICES;
