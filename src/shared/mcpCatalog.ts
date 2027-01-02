// The MCP tool catalog — every cluster and tool the MCP server can expose.
//
// Split out of ipc.ts 2026-07-26, where its ~490 lines of prose descriptions
// were most of the file. SHARED ON PURPOSE: the Settings screen renders these
// clusters and the server registers from them, so the two cannot drift about
// what exists or what it is called. Schemas and handlers live in
// main/servers/mcp/, one file per cluster (deviceTools.ts and the rest), which
// mcpServer.ts registers; enable/disable state lives in settings.mcp.
//
// Adding a tool = add it here AND implement it in its cluster's file under
// main/servers/mcp/. A cluster whose
// tools change saved things gets `optIn: true` and stays off until the user
// says otherwise.

import { LARGE_QUEUE_TRACKS, type McpSettings } from "./model";

export interface McpToolInfo {
  name: string;
  title: string;
  /** Written for the agent reading tools/list — precise beats promotional. */
  description: string;
  /** What a client may assume (0.16.0, the MCP annotations per tool; they had been set per
   *  cluster, and 24 reads were marked as writes): readOnly for a read in a cluster that also acts;
   *  destructive for a tool that can remove or replace what the user has (the queue, a playlist,
   *  a preset); idempotent for a call that, repeated, does nothing more; openWorld for a tool that
   *  asks a service outside this network. */
  hints?: { readOnly?: true; destructive?: true; idempotent?: true; openWorld?: true };
}

export interface McpClusterInfo {
  id: string;
  title: string;
  /** Written for the human toggling clusters in Settings. */
  description: string;
  readOnly?: boolean;
  /** Settings-UI grouping: read = look-never-touch, control = transient
   *  actions, write = persists changes (queue order, preset slots). */
  group: "read" | "control" | "write";
  /** Off until the user explicitly enables it (mcp.enabledClusters) — for
   *  clusters whose tools change saved things. */
  optIn?: boolean;
  tools: McpToolInfo[];
}

/** Effective cluster gate — shared by the server and the Settings screen.
 *  Opt-in clusters require an explicit enable; everything else is on unless
 *  disabled. */
export function mcpClusterEnabled(c: McpClusterInfo, mcp: McpSettings): boolean {
  return c.optIn === true
    ? (mcp.enabledClusters ?? []).includes(c.id)
    : !mcp.disabledClusters.includes(c.id);
}

/**
 * Everything the MCP server can expose — shared so the Settings screen and the
 * server agree exactly. Schemas and handlers live in main (mcpServer.ts);
 * enable/disable state lives in settings.mcp.
 */
/** Tools renamed since they first shipped, old name to new: a tool the user switched off under
 *  its old name stays off (data/persist reads settings.mcp.disabledTools through it). */
export const MCP_RENAMED_TOOLS: Readonly<Record<string, string>> = {
  resume_playback: "resume_album",
};

export const MCP_CLUSTERS: McpClusterInfo[] = [
  {
    id: "status",
    group: "read",
    title: "Status & lists",
    description: "Read-only: what's playing, the queue, presets, sources, devices, history.",
    readOnly: true,
    tools: [
      {
        name: "get_status",
        title: "Get status",
        description:
          "One combined snapshot: the local time and today's date, connection and device, power state, active source, what's playing (title/artist/album/station, format, position/duration), volume and mute, shuffle/repeat, queue position and length, and any armed sleep timer. Call this first. Actions answer with what they did and the same state after it (what plays, volume, queue position), and say when the streamer hasn't confirmed the change yet.",
      },
      {
        name: "list_queue",
        title: "List queue",
        description:
          "The play queue, a page at a time (by default around the playing track): id, position, title, artist, album, and duration per track, the total, and which id and position are current.",
      },
      {
        name: "list_presets",
        title: "List presets",
        description:
          "The device presets (numbered slots for stations and albums): id, name, kind, and whether one is currently playing.",
      },
      {
        name: "list_sources",
        title: "List sources",
        description:
          "Audio sources (media player, internet radio, USB, Bluetooth, …) and which is active.",
      },
      {
        name: "list_devices",
        title: "List devices",
        description:
          "StreamMagic streamers seen on the network now and remembered from before, and which one the TastyTunes window is connected to. Any of them can be named as device on the tools that take it.",
      },
      {
        name: "list_schedules",
        title: "List schedules",
        description:
          "The user's wake/standby schedules (alarms): time, days, action, enabled, and the streamer one acts on when it isn't the window's. Note: schedules fire only while TastyTunes is running.",
      },
      {
        name: "list_scenes",
        title: "List scenes",
        hints: { readOnly: true },
        description:
          "Display mode's scenes in the picker's order: id, name, a one-line description, and which is chosen for display mode ('display') and the Now Playing tile ('tile'). 'sleeve' is the album art; 'shuffle' draws a different scene each track. Also whether display mode is on.",
      },
    ],
  },
  {
    id: "transport",
    group: "control",
    title: "Transport",
    description: "Play, pause, skip, seek, queue jumps, shuffle and repeat.",
    tools: [
      {
        name: "play",
        title: "Play",
        description: "Start or resume playback.",
        hints: { idempotent: true },
      },
      {
        name: "pause",
        title: "Pause",
        description: "Pause playback.",
        hints: { idempotent: true },
      },
      {
        name: "stop",
        title: "Stop",
        description: "Stop playback (mainly internet radio).",
        hints: { idempotent: true },
      },
      { name: "next_track", title: "Next track", description: "Skip to the next track." },
      {
        name: "previous_track",
        title: "Previous track",
        description: "Go back to the previous track.",
      },
      {
        name: "seek",
        title: "Seek",
        description:
          "Jump to a position (seconds) in the current track, or move by relative_seconds from where it is (negative goes back).",
      },
      {
        name: "play_queue_item",
        title: "Play queue item",
        hints: { idempotent: true },
        description: "Jump to a specific track in the queue by its id (see list_queue).",
      },
      {
        name: "set_shuffle",
        title: "Set shuffle",
        description: "Turn shuffle on or off.",
        hints: { idempotent: true },
      },
      {
        name: "set_repeat",
        title: "Set repeat",
        hints: { idempotent: true },
        description: "Set repeat: off, all (the whole queue) or one (the current track).",
      },
    ],
  },
  {
    id: "volume",
    group: "control",
    title: "Volume",
    description: "Absolute volume, relative nudges, and mute.",
    tools: [
      {
        name: "set_volume",
        title: "Set volume",
        hints: { idempotent: true },
        description:
          "Set volume to an absolute percent (0–100), up to the app's volume limit or the streamer's own, the lower. Use only a level the user names. A streamer that only steps its amplifier's volume takes change_volume instead.",
      },
      {
        name: "change_volume",
        title: "Change volume",
        description:
          "Nudge volume up or down by a number of steps (positive or negative). Use this when the user asks for louder or quieter without naming a level.",
      },
      {
        name: "set_mute",
        title: "Set mute",
        description: "Mute or unmute.",
        hints: { idempotent: true },
      },
    ],
  },
  {
    id: "presets",
    group: "control",
    title: "Presets",
    description: "Recall a numbered preset (station or album).",
    tools: [
      {
        name: "recall_preset",
        title: "Recall preset",
        hints: { idempotent: true },
        description: "Recall a preset by its number (see list_presets for names).",
      },
    ],
  },
  {
    id: "sources",
    group: "control",
    title: "Sources",
    description: "Switch the active audio source.",
    tools: [
      {
        name: "set_source",
        title: "Set source",
        hints: { idempotent: true },
        description: "Switch to a source by its id (see list_sources).",
      },
    ],
  },
  {
    id: "power",
    group: "control",
    title: "Power",
    description: "Wake the streamer or send it to network standby.",
    tools: [
      {
        name: "set_power",
        title: "Set power",
        hints: { idempotent: true },
        description:
          "'on' wakes the streamer; 'standby' stops playback and puts it into network standby (it stays reachable).",
      },
    ],
  },
  {
    id: "devices",
    group: "control",
    title: "Devices",
    description: "Switch which streamer the app controls.",
    tools: [
      {
        name: "connect_device",
        title: "Connect device",
        hints: { idempotent: true },
        description:
          "Switch the TastyTunes window to a different streamer, by its name, host or IP from list_devices: the user's window moves with it. To act on another streamer and leave the window as it is, pass device to the tool instead.",
      },
    ],
  },
  {
    id: "sleep",
    group: "control",
    title: "Sleep timer",
    description: "Enable or cancel the sleep timer.",
    tools: [
      {
        name: "set_sleep_timer",
        title: "Set sleep timer",
        description:
          "Arm the sleep timer: either minutes from now, or at the end of the current track. Action is 'pause' or 'standby' (defaults to the user's configured choice).",
      },
      {
        name: "cancel_sleep_timer",
        title: "Cancel sleep timer",
        hints: { idempotent: true },
        description: "Clear any armed sleep timer.",
      },
    ],
  },
  {
    id: "library",
    title: "Library",
    group: "control",
    description: "Search the media servers and play albums or tracks.",
    tools: [
      {
        name: "list_media_servers",
        title: "List media servers",
        hints: { readOnly: true },
        description:
          'UPnP media servers the streamer can play from. Per server: `searchable` = answers LIVE UPnP searches, `index_ready` = TastyTunes holds a local index (search_library and list_albums work with either/the latter). Ready indexes include library counts, so sum `index.albums` across servers for questions like "how many albums do I have".',
      },
      {
        name: "rebuild_library_index",
        title: "Rebuild library index",
        description:
          "Build or rebuild TastyTunes' local index for one media server, then report the result. Needed for Browse-only servers (a streamer's USB drive is the usual case), which never index themselves, so until this runs they answer no searches at all and list_media_servers shows index_ready false. Searchable servers refresh on their own; use this only to force one. Reads the server, writes nothing to it.",
      },
      {
        name: "search_library",
        title: "Search library",
        hints: { readOnly: true },
        description:
          'Search for albums, artists, and tracks across every searchable or index-ready media server at once (or one server_udn). Returns object ids for play_media, a TRUE total, and pages with limit/offset. Page again rather than assuming the first page is everything. match: \'title\' scopes to items whose own title contains the query. Accents and punctuation are ignored ("motorhead" finds Motörhead), and when nothing matches the answer names the nearest artists and albums. Composers are searchable too ("bangalter" finds the tracks Thomas Bangalter wrote); indexed tracks carry album_artist, performers, composers and format when the server sends them.',
      },
      {
        name: "library_facets",
        title: "Library facets",
        hints: { readOnly: true },
        description:
          "The library's shape in one answer: its genres, from MusicBrainz and the files' tags, with album and track counts (spellings joined), how many albums have no genre, the decades and formats, how many tracks are analyzed for dynamic range, loudness, tempo and key, and how many albums have an arrival date. Read it before choosing music by style or era.",
      },
      {
        name: "analyze_album",
        title: "Analyze album",
        description:
          "Measure an album's tracks for dynamic range, loudness, tempo and key in the background, the Library's Analyze audio. Needs the TastyTunes window open and Audio analysis on; the streamer's USB drive can't be read.",
      },
      {
        name: "list_albums",
        title: "List albums",
        hints: { readOnly: true },
        description:
          "Browse albums from the local library index. Filter by title words, artist, genre (spellings joined; the nearest genre names when none matches), decade or year range, arrival since a date, kind (albums vs compilations), hires, format (e.g. '24/96', 'MP3') or composer; sort by title, artist, year, latest arrival, dynamic range, loudness, last played or most played (a measured filter or sort says how many albums are measured); played=true/false keeps the albums the listening record has or has not seen (played=false is the unplayed list); page with limit/offset. Each album comes with what its tracks add up to: track count, discs, runtime, format headline, hires and is_compilation when true; detail 'full' adds the server's name, the folder, size, how many tracks differ in format, and composers (when every track agrees). Returns object ids for play_media / get_media_info. Needs a ready index (see list_media_servers).",
      },
      {
        name: "list_artists",
        title: "List artists",
        hints: { readOnly: true },
        description:
          "Artists from the local library index, with album and track counts. Filter by name, sort by name or album count, and page with limit/offset (up to 1,000 at once, the whole list for most libraries). role 'performers' (default) counts album artists and every performer, featured guests included; role 'composers' lists who wrote the tracks. Needs a ready index (see list_media_servers).",
      },
      {
        name: "list_tracks",
        title: "List tracks",
        hints: { readOnly: true },
        description:
          "Every indexed track as one list, filtered by title words, artist, album, genre, decade, played or never played, format, lossless, hi-res, minimum dynamic range (DR), a tempo range in beats per minute or a key (a measured filter or sort says how many of the tracks are measured), sorted by title, artist, album, year, duration, DR, loudness, tempo, plays or last played. Each row carries its DR, tempo and key when measured, and its play count and last-played time from the listening record when known. The app's Tracks view as a tool.",
      },
      {
        name: "get_track_analysis",
        title: "Get track analysis",
        hints: { readOnly: true },
        description:
          "The audio analysis TastyTunes has for a track (the playing track by default, or one named by server_udn and object_id, or by title, where a title the library has on several tracks answers with the candidates): dynamic range (DR, the TT-DR procedure), peak, RMS and crest in dB, loudness (LUFS, loudness range, true peak), tempo in beats per minute and key with their confidences, plus the album's DR and loudness when the whole album has been analyzed. Says so when a track has not been analyzed yet.",
      },
      {
        name: "get_media_info",
        title: "Get media info",
        hints: { readOnly: true },
        description:
          "Everything the local index knows about one album, track or artist, by server_udn and object id. Its answer matches the app's Info panel: performers, album artist, composers, year, genres, track/disc numbers, duration, format (codec, bit depth, sample rate, bitrate, size), server and object ids, art URL. An album also gets its tracks summed (count, discs, runtime, size, format, composers, compilation) and its full track list; an artist gets their library page (albums with year/format, track count, guest appearances, composer credits, genres, active years). Read-only, index-backed.",
      },
      {
        name: "get_album_art",
        title: "Get album art",
        hints: { readOnly: true },
        description:
          "An album's picture as an image, resized by TastyTunes to 480 px ('card', the default) or 320 px ('thumb'); a track answers with its album's picture. When the server has no art, the picture inside the audio file is used (off with Album art from audio files in Settings). Errors when neither has one.",
      },
      {
        name: "play_media",
        title: "Play media",
        hints: { destructive: true },
        description: `Play an album or track by server_udn and object id (from search_library), or a list of tracks in one call with tracks (each {server_udn, object_id} or {title, artist?, album?}, queued in order, the answer counting what landed and naming what didn't). from_track plays an album from one of its tracks (1 = the first), replacing the queue. mode 'play_now' (default) keeps the queue, 'play_next'/'append' insert into it; 'replace' CLEARS the queue first, so only use replace when asked to, and the answer says how long the replaced queue was. A container over ${LARGE_QUEUE_TRACKS} tracks is refused until the user agrees: ask, then call again with confirm_large: true.`,
      },
    ],
  },
  {
    id: "radio",
    title: "Radio",
    group: "control",
    description:
      "Search internet radio (the keyless radio-browser.info directory) and play stations. No listening data is ever reported back.",
    tools: [
      {
        name: "search_radio",
        title: "Search radio",
        hints: { readOnly: true, openWorld: true },
        description:
          "Search the internet-radio directory by name and/or genre, narrowed by country, language and a lowest bitrate, sorted by listeners, votes or bitrate, a page at a time: each station's stream URL (for play_radio or add_favorite), country code, codec, bitrate in kbps and votes.",
      },
      {
        name: "play_radio",
        title: "Play radio",
        hints: { idempotent: true },
        description:
          "Play an internet-radio stream by URL and display name (from search_radio or a station favorite).",
      },
    ],
  },
  {
    id: "favorites",
    title: "Favorites",
    group: "control",
    description: "List, play and add to the user's favorites (stations, albums, tracks).",
    tools: [
      {
        name: "list_favorites",
        title: "List favorites",
        hints: { readOnly: true },
        description:
          "The user's favorites with the keys play_favorite needs, and an album's or track's server_udn and object_id when known.",
      },
      {
        name: "play_favorite",
        title: "Play favorite",
        description: `Play a favorite by its key (see list_favorites). Albums and tracks are found by content, so a stale library id heals via search. An album over ${LARGE_QUEUE_TRACKS} tracks is refused until the user agrees: ask, then call again with confirm_large: true.`,
      },
      {
        name: "add_favorite",
        title: "Add favorite",
        hints: { idempotent: true },
        description:
          "With no arguments, favorite the currently playing track. For a library album or track, pass its server_udn and object_id from a listing (no streamer needed). For an internet-radio station, pass station_url and station_name (e.g. from search_radio).",
      },
    ],
  },
  {
    // removing changes a saved thing, so it is off until the user turns it on (the rule above)
    id: "favoriteedit",
    title: "Favorites editing",
    group: "write",
    optIn: true,
    description: "Remove favorites. Each removal is immediate and there is no undo.",
    tools: [
      {
        name: "remove_favorite",
        title: "Remove favorite",
        hints: { destructive: true, idempotent: true },
        description: "Remove a favorite by its key (see list_favorites).",
      },
    ],
  },
  {
    id: "playlists",
    title: "Playlists",
    group: "control",
    description:
      "List the user's stored playlists (kept in the app, not on the streamer) and load one into the play queue.",
    tools: [
      {
        name: "list_playlists",
        title: "List playlists",
        hints: { readOnly: true },
        description:
          "Stored playlists with their id, track count, runtime, and when each was last played.",
      },
      {
        name: "get_playlist",
        title: "Get playlist",
        hints: { readOnly: true },
        description:
          "The tracks in one playlist, in order, each with its position (edit_playlist's) and, when stored, its server_udn and object_id.",
      },
      {
        name: "play_playlist",
        title: "Play playlist",
        hints: { destructive: true },
        description:
          "Replace the play queue with a playlist's tracks. It's slow by nature, since the streamer takes entries one at a time, and a track no longer on any media server is reported rather than failing the run.",
      },
    ],
  },
  {
    id: "history",
    title: "Listening history",
    group: "read",
    readOnly: true,
    description:
      "Read the local listening record: what played, when, and for how long. What an agent can read is data that reaches that agent's model.",
    tools: [
      {
        name: "list_history",
        title: "List history",
        description:
          "Events from the listening record, newest first, filtered by date range (local days, YYYY-MM-DD), kind and listens only, with local times. Each row is brief (time, kind, title, artist, album, source, seconds played) unless detail is 'full'. A play's listen flag is derived: half the track or four minutes of real play time.",
      },
      {
        name: "history_top",
        title: "Top played",
        description:
          "Most-listened artists, albums or tracks over a date range, counting library plays that reached half the track or four minutes of real play time, each row with its title, artist and album apart and an album's or track's server_udn and object_id when the library has it; or the stations most tuned, and the presets and playlists most started from.",
      },
      {
        name: "history_summary",
        title: "History summary",
        description:
          "The listening record's figures for a period, as History's Stats view shows them: plays, listens, time heard, by source and by quality, distinct albums, artists and tracks, days with listening, and the top albums, artists, tracks, stations, presets and playlists. Listening by weekday and hour, and seconds per day for a calendar, come with include.",
      },
      {
        name: "history_elsewhere",
        title: "Heard elsewhere",
        description:
          "Artists heard through AirPlay, a cast, a streaming service or internet radio, with whether the library has them (the Library's rule for an artist page), how often and where they were heard, and the tracks heard, as History's Elsewhere view shows them. With in_library 'no' it is the list of music heard elsewhere that the library lacks, the nearest thing to a wish list.",
      },
      {
        name: "history_shelves",
        title: "Rediscover shelves",
        description:
          "History's Rediscover view in one answer, four shelves: albums started and not finished, more from the artists played most, albums not heard in a while, and albums never played, each with its plays and last played.",
      },
      {
        name: "history_on_this_day",
        title: "On this day",
        description:
          "Plays from one calendar day across every year of the record, using the local day as it was recorded, newest first, paged with limit and offset.",
      },
      {
        name: "history_first_listen",
        title: "First listen",
        description: "When a track was first played, and when it first reached a full listen.",
      },
      {
        name: "history_stats",
        title: "History stats",
        description:
          "Plays, listens, last played and time heard for one track (the playing track by default, or one named by server_udn and object_id) or, given only an album, for the whole album, from the listening record (library plays only).",
      },
      {
        name: "history_resume",
        title: "Where you left off",
        description:
          "The album most recently left unfinished (a run of plays within the past week that stopped before the album's end) and the track to resume from. Read-only; resume_album acts on it.",
      },
    ],
  },
  {
    id: "playlistedit",
    title: "Playlist editing",
    group: "write",
    optIn: true,
    description:
      "Create, edit and delete playlists, and add tracks to them. These change the playlists TastyTunes stores on your computer.",
    tools: [
      {
        name: "create_playlist",
        title: "Create playlist",
        description:
          "Create a playlist from a list of tracks (each {server_udn, object_id} from a listing or {title, artist?, album?}, stored with their ids, the play queue untouched), or seeded with the current play queue (from_queue: true), or empty.",
      },
      {
        name: "add_to_playlist",
        title: "Add to playlist",
        description:
          "Add tracks to the end of a playlist by id (see list_playlists): a list (each {server_udn, object_id} or {title, artist?, album?}), or by default the currently playing track. Tracks only, since a radio stream can't hold a position in an ordered list.",
      },
      {
        name: "edit_playlist",
        title: "Edit playlist",
        hints: { destructive: true },
        description:
          "Rename a playlist, take rows out by position (get_playlist's), or move one row, in one call.",
      },
      {
        name: "delete_playlist",
        title: "Delete playlist",
        hints: { destructive: true, idempotent: true },
        description: "Delete a playlist by id. No undo.",
      },
    ],
  },
  {
    id: "audio",
    title: "Tone & EQ",
    group: "control",
    description:
      "Read and shape the sound: 7-band EQ, tone tilt, balance. Only offered on streamers whose firmware has tone controls; every change is a device setting the user can see and undo on the Device screen.",
    tools: [
      {
        name: "get_audio_settings",
        title: "Get audio settings",
        hints: { readOnly: true },
        description:
          "Current EQ band gains, tilt, and balance, plus the allowed ranges. Errors on streamers without tone controls.",
      },
      {
        name: "set_eq_band",
        title: "Set EQ band",
        hints: { idempotent: true },
        description:
          "Set one EQ band's gain in dB, from −6 to +3 (band index 0–6, low to high frequency). Enables the user EQ when needed.",
      },
      {
        name: "set_tilt",
        title: "Set tone tilt",
        hints: { idempotent: true },
        description:
          "Set the tone-tilt intensity (negative = warmer/darker, positive = brighter; range from get_audio_settings). Enables tilt when needed.",
      },
      {
        name: "set_balance",
        title: "Set balance",
        hints: { idempotent: true },
        description:
          "Left/right balance (negative = left, positive = right; range from get_audio_settings).",
      },
      {
        name: "apply_eq_preset",
        title: "Apply EQ preset",
        hints: { idempotent: true },
        description:
          "Apply one of the user's saved EQ presets by name (get_audio_settings lists them).",
      },
      {
        name: "reset_eq",
        title: "Reset EQ",
        hints: { idempotent: true },
        description: "Set all 7 EQ bands back to 0 dB, the same as the Flat button in the app.",
      },
    ],
  },
  {
    id: "display",
    title: "Display",
    group: "control",
    description: "The streamer's front-panel display brightness (models that have a display).",
    tools: [
      {
        name: "set_display_brightness",
        title: "Set display brightness",
        hints: { idempotent: true },
        description:
          "Front-panel brightness: 'off', 'dim', or 'bright'. Errors on headless models.",
      },
    ],
  },
  {
    id: "scenes",
    title: "Scenes",
    group: "control",
    description:
      "Display mode's scenes: which scene shows in display mode and in the Now Playing tile, and display mode on or off.",
    tools: [
      {
        name: "set_scene",
        title: "Set scene",
        hints: { idempotent: true },
        description:
          "Choose the scene for display mode (where 'display') or the Now Playing tile (where 'tile'): a scene id from list_scenes, 'sleeve' for the album art, or 'shuffle'. Takes effect at once; an abstract scene draws once the playing track has been analyzed, and shows the album art until then.",
      },
      {
        name: "set_display_mode",
        title: "Set display mode",
        hints: { idempotent: true },
        description:
          "Turn display mode, the full-screen scene view of the TastyTunes window, on or off.",
      },
    ],
  },
  {
    id: "lookups",
    title: "Lookups",
    group: "read",
    readOnly: true,
    description:
      "Lyrics and artist/album context for what's playing. These call the same services as the app's panels and obey the Connections toggles; while a toggle is off, the matching tool refuses (off means no requests will be sent).",
    tools: [
      {
        name: "get_lyrics",
        title: "Get lyrics",
        hints: { openWorld: true },
        description:
          "Lyrics for the currently playing track via LRCLIB. Refuses when the user has lyrics disabled in Settings › Connections.",
      },
      {
        name: "get_artist_info",
        title: "Get artist info",
        hints: { openWorld: true },
        description:
          "Artist bio from MusicBrainz, Wikidata and Wikipedia, with when and where a group formed and its members, or when and where a person was born, and their website and Bandcamp page. The current artist by default, or a named one. Refuses when the user has Liner notes disabled in Settings › Connections.",
      },
      {
        name: "get_album_info",
        title: "Get album info",
        hints: { openWorld: true },
        description:
          "Album facts from MusicBrainz, Wikidata and Wikipedia: year, type, label, genres, credits, summary, the artist's albums before and after it, its rating by MusicBrainz's users, the lists and awards it is on, and related albums (covers of it, remixes, live versions, box sets). The playing album by default, or a named artist and album. Refuses when the user has Liner notes disabled in Settings › Connections.",
      },
    ],
  },
  {
    id: "queueedit",
    title: "Queue editing",
    group: "write",
    optIn: true,
    description:
      "Remove or reorder tracks in the play queue. Removals are immediate and there is no undo.",
    tools: [
      {
        name: "remove_queue_item",
        title: "Remove queue item",
        hints: { destructive: true },
        description: "Remove one track from the queue by its id (see list_queue). No undo.",
      },
      {
        name: "move_queue_item",
        title: "Move queue item",
        description: "Move a queue track (by id) to a new position (0-based; see list_queue).",
      },
      {
        name: "clear_queue",
        title: "Clear queue",
        hints: { destructive: true, idempotent: true },
        description: "Remove every item from the play queue (the streamer's clear-all).",
      },
      {
        name: "resume_album",
        title: "Resume where you left off",
        hints: { destructive: true },
        description:
          "Play the album history_resume names from the track it names: the queue is replaced with that album from that track on (the app's Play from here). Refuses when nothing is left unfinished.",
      },
    ],
  },
  {
    id: "presetsave",
    title: "Preset saving",
    group: "write",
    optIn: true,
    description:
      "Save the queue or the current playback into numbered preset slots. A slot that already holds a preset is only replaced when the tool call says overwrite explicitly.",
    tools: [
      {
        name: "save_queue_as_preset",
        title: "Save queue as preset",
        hints: { destructive: true },
        description:
          "Snapshot the whole queue into a preset slot (1–99) with a name. If the slot is occupied, the call fails unless overwrite is true, so always check list_presets first.",
      },
      {
        name: "repair_preset",
        title: "Repair preset",
        hints: { destructive: true },
        description:
          "Re-point a preset at content its media server no longer resolves. A preset whose stored object id has gone stale (the server re-mints ids on a rescan) is ACCEPTED by the streamer and then silently ignored, so it will not play, and no error shows anywhere. The artwork survives that churn, so this matches the preset's art against the library index and writes the album's CURRENT id back into the same slot. Fails rather than guessing when the artwork matches no album, or more than one. Media presets only: radio presets have no index to match against.",
      },
      {
        name: "save_playing_to_preset",
        title: "Save playing to preset",
        hints: { destructive: true },
        description:
          "Save the CURRENT playback (a station, or a single track) to a preset slot (1–99); optional name. Occupied slots need overwrite: true. For whole albums or queues use save_queue_as_preset.",
      },
      {
        name: "save_media_to_preset",
        title: "Save media to preset",
        hints: { destructive: true },
        description:
          "Save a library album, track or other item to a preset slot by its server_udn and object_id, without playing it (for a wake schedule with that album, say). An occupied slot needs overwrite: true.",
      },
    ],
  },
  {
    id: "schedules",
    title: "Schedules",
    group: "write",
    optIn: true,
    description:
      "Create, toggle, and delete wake/standby schedules (alarms). These are standing actions that fire on their own later. Reading schedules needs no opt-in (list_schedules, under Status & lists).",
    tools: [
      {
        name: "create_schedule",
        title: "Create schedule",
        description:
          "Add a schedule: time (24h HH:MM), days of the week, and wake (power on, optionally recall a preset and set a volume) or standby. By default it acts on the streamer the TastyTunes window shows when it fires; device names another (its presets are that streamer's). Fires only while TastyTunes is running.",
      },
      {
        name: "set_schedule_enabled",
        title: "Enable/disable schedule",
        hints: { idempotent: true },
        description: "Arm or disarm one schedule by id (see list_schedules) without deleting it.",
      },
      {
        name: "delete_schedule",
        title: "Delete schedule",
        hints: { destructive: true, idempotent: true },
        description: "Delete one schedule by id (see list_schedules). No undo.",
      },
    ],
  },
  {
    id: "export",
    title: "Exports",
    group: "write",
    optIn: true,
    description:
      "Write everything TastyTunes knows about a track or an album into a folder you choose, for another agent to work from: the analysis, the lyrics, the credits, the pictures and, when asked, the audio. Nothing is written outside that folder, and nothing there is overwritten.",
    tools: [
      {
        name: "export_track",
        title: "Export track",
        hints: { openWorld: true },
        description:
          "Write everything TastyTunes knows about one track into a new dated folder inside the export folder the user chose, and answer with the folder's path, its files and what is missing. The folder holds README.md (every file and field explained), track.json (identity, file and format, measured facts, lyrics with timed lines, credits, album and artist notes, play counts, the favorites, playlists and presets that hold it, a timeline of the track's sections with their lyric lines and the moments worth cutting on, and what is missing with its remedy), analysis.json (the whole audio analysis, decoded: beats, sections, key, chord changes, drops, drum hits, and loudness, bands, timbre, stereo and chroma frame by frame), the lyrics as .lrc and .txt, and pictures/ (the sleeve at full size, the artist's pictures, the artist's other sleeves in the library, and pictures.json). The playing track by default, or one named by server_udn and object_id, or by title (with artist or album to tell tracks apart). fill: also look up what is missing, as far as Settings › Connections allows, and analyze the audio first when it hasn't been (then it answers to call again later). audio: 'link' (the default: the track's address on the user's network), 'copy' (the file itself, counted against a 2 GB cap) or 'none'. redact: leave out addresses on the user's network, server ids and the dates of plays, so the folder can be handed on. plays: with redact off, also list every play with its date. Refuses when no export folder is chosen, and for a stream, the radio or AirPlay, which have no file to export.",
      },
      {
        name: "export_album",
        title: "Export album",
        hints: { openWorld: true },
        description:
          "export_track for a whole album: album.json (the album, its notes, what was measured across it, its tracks in order), one folder per track under tracks/ with the track's own files, and the pictures once. The playing album by default, or one named by server_udn and object_id (list_albums), or by album and artist. The same fill, audio, redact and plays arguments; lookups for a long album stop after 45 seconds so the answer comes in time. A second call writes a new folder with the rest, leaving the first as it is, and is quick, since the lookups already made are kept. Refuses as export_track does.",
      },
    ],
  },
];
