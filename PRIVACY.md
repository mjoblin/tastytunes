# What leaves your machine

TastyTunes runs on your computer and connects to the streamer over your local
network. There's no account, and no analytics or telemetry. This is the complete
list of what it connects to.

## On your local network

| Traffic | Where it goes | When |
|---|---|---|
| Streamer control | your streamer | always (it's the app) |
| Library browsing | your local media servers | always (it's the app) |
| Second screen | the screens that open its address | off until you turn it on |
| MCP server | the AI agents you connect to it | off until you turn it on |

Anyone who has a second screen's address can see what's playing, browse your
library and read its Liner Notes. Your listening history is shown only on
screens you've allowed to control playback.

Anything an AI agent reads goes to that agent, and for a cloud agent, to the
company running it.

## On the internet

| Traffic | Where it goes | What is sent | When |
|---|---|---|---|
| Lyrics | lrclib.net | the title, artist, album and length of each track that plays, or that you open in Liner Notes | on by default; toggleable |
| Liner notes | musicbrainz.org · wikidata.org · wikipedia.org | artist, album and track names, and a CD's MusicBrainz ID | on by default; toggleable |
| Album matching | musicbrainz.org | artist and album names, and the codes in your files' tags (such as a barcode) | with Liner notes on, for every album in your library |
| Artist photos | musicbrainz.org · wikidata.org · wikipedia.org · upload.wikimedia.org · thumb.wikimedia.org | artist names | with Liner notes on, for every artist in your library |
| Related artists | listenbrainz.org · wikidata.org · wikipedia.org · commons.wikimedia.org · upload.wikimedia.org · thumb.wikimedia.org | artists' MusicBrainz and Wikidata IDs, and the titles of their Wikipedia articles | with Liner notes on, when you open the Artist tab or the Track tab |
| Most-played songs | listenbrainz.org | the artist's MusicBrainz ID, with your token | with Liner notes on, when you open the Artist tab; off until you add your token |
| Picture suggestions | commons.wikimedia.org · upload.wikimedia.org · thumb.wikimedia.org | the artist's name | with Liner notes on, when you look for an artist's picture |
| Artist logos | commons.wikimedia.org · thumb.wikimedia.org, and fanart.tv with your key | the logo's file name, and the artist's MusicBrainz ID to fanart.tv | with Liner notes on, when you open an artist's page or the Artist tab |
| Photo credits | commons.wikimedia.org | the photo's file name | with Liner notes on, when the Gallery shows an artist's photo |
| fanart.tv photos, logos, backdrops and disc art | fanart.tv | the artist's MusicBrainz ID, with your key | off until you add your own key |
| Edition details | discogs.com | the album's barcode or catalog number, with your token | off until you add your own Discogs token |
| Missing album art | musicbrainz.org · coverartarchive.org · archive.org | the artist, and the album or song title | on by default; toggleable |
| New releases | listenbrainz.org · coverartarchive.org · archive.org | the dates to list, and the MusicBrainz ID of each album shown, for its cover | on by default; toggleable |
| Radio directory | radio-browser.info | what you search for or browse | when you search (in Search or on the Radio screen) or browse Radio; toggleable |
| Station logos | each station's own website or image host | a request for the picture | when a station is shown |
| Streaming album art | the streaming service's image host | a request for the picture | while a streaming source such as Spotify or TIDAL plays |
| Update check | github.com | a request for the latest release | on by default; toggleable |
| Hearts | listenbrainz.org | each track's artist, title and album, or its MusicBrainz ID, when you add or remove its heart, with your token | off until you turn it on |
| Scrobbles | listenbrainz.org | each track's artist, title, album and length, and when it played, with your token | off until you add your token |

Missing album art is looked up for:

- Albums with no artwork on your local media server
- Songs on internet radio
- AirPlay and streaming tracks with no artwork
- Back covers and booklets (for the Liner Notes screen or an agent's export)
- An artist's albums that aren't in your library

Exports for AI agents use the same lookups, and only the ones that are on.

The lists of new releases are the same for everyone. TastyTunes compares them
with what you play on your computer, so your listening history isn't sent.

The radio directory sees your searches, but not which station you played, and
radio is never scrobbled.

Each row of Settings › Connections states what its service is sent, and the
requests console (<kbd>`</kbd>) shows the traffic live.

This application uses Discogs’ API but is not affiliated with, sponsored or
endorsed by Discogs. ‘Discogs’ is a trademark of Zink Media, LLC.
