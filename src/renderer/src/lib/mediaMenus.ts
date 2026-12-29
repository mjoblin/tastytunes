import { useStore, type LinerHold } from "@/store";
import { tt } from "@/api";
import { youtubeSearchUrl } from "@shared/songNotes";
import type { StreamingSubject } from "@shared/streaming";
import type { NowPlayingMeta } from "@/lib/format";
import { radioSongOf } from "@/lib/radioCover";
import { isFavorited, toggleFavorite } from "@/lib/favorites";
import { albumNodeOf, refToFavorite, type MediaRef } from "@/lib/mediaRef";
import { openInfoForRef } from "@/lib/mediaInfo";
import { artistChoiceNow, chooseArtistPicture, type CoverOffer } from "@/lib/artistPictures";

/**
 * THE menu contents for a piece of media — what RowMenu did for the menu
 * SHELL, done for what's inside it.
 *
 * Every surface used to hand-write its own item list, which is why the same
 * track offered five verbs in the Library, three in Favorites and none in
 * Search. A surface now composes its menu from these builders plus its own
 * local verbs (`extra` — Remove from queue, Remove from playlist…), so a
 * track's menu is the same menu everywhere BY CONSTRUCTION, and a future verb
 * added here lands on every screen at once.
 *
 * Universal verbs live inside the builders: the HEART (derived from the live
 * favorites list via content identity; `heart` cap overrides for surfaces
 * that store richer favorites, e.g. the Library's titlePath), the SEARCH
 * PIVOT (artists pivot on their own name, albums/tracks on their artist), a
 * track's YOUTUBE SEARCH (a link out, by its artist and title) and an artist's
 * PICTURE verbs (artistPictureItems).
 * Surface-dependent verbs arrive as capabilities and are simply omitted when
 * a surface can't offer them.
 */
export interface MediaMenuItem {
  label: string;
  run(): void;
  /** Shown but inert, with the reason as a hint line under the label (never
   *  a hover tooltip: a disabled control swallows the pointer). */
  disabled?: boolean;
  hint?: string;
  /** Opens the streaming services in the menu's place (components/media/RowMenu); run does
   *  nothing. */
  streaming?: StreamingSubject;
}

export interface MediaMenuCaps {
  playNow?(): void;
  playNext?(): void;
  append?(): void;
  replaceQueue?(): void;
  /** Inserted after the queue verbs — the Library's "Play album from here". */
  extraQueueVerbs?: MediaMenuItem[];
  /** Inserted with the navigate verbs — the Library's box-set walk
   *  ("Next volume: …" on the open album's menu). Albums only. */
  extraNavVerbs?: MediaMenuItem[];
  /** Open the entity's home in the Library (favorites, search results). */
  openInLibrary?(): void;
  goToAlbum?(): void;
  goToArtist?(): void;
  /** The artist's page in the Library (the app's own, built from the indexes). Artists only. */
  openArtistPage?(): void;
  saveToPreset?(): void;
  addToPlaylist?(): void;
  /** Override the derived heart (the Library stores richer favorites). */
  heart?: { active: boolean; toggle(): void };
  /** Local verbs, appended last — Remove from queue, delete, unheart… */
  /** Once-and-done utilities (Analyze audio) — above Info…, which anchors
   *  the bottom as the every-time verb; only destructive terminals (extra)
   *  sit beneath it (amended 2026-08-31). */
  utilityVerbs?: MediaMenuItem[];
  extra?: MediaMenuItem[];
  /**
   * Open the Info modal on this entity — everything the DIDL said about it
   * (2026-08-16). A surface holding the real MediaNode (the Library) passes
   * its own; every other surface gets Info derived from the ref (infoItem).
   */
  info?(): void;
  /** The list this row sits in and its place there, so the derived Info steps through it
   *  (lib/infoSteps; tracks only). */
  infoList?: { refs: readonly MediaRef[]; index: number };
  /** The menu on Liner Notes itself: no Open in Liner Notes, the screen it's on. */
  inLinerNotes?: boolean;
  /** In no library: with nothing here to play, the menu opens it in a streaming service. */
  outside?: boolean;
  /** Override the derived Open in Liner Notes (the playing track's follows the music). */
  linerNotes?(): void;
}

/**
 * "Info…" is DERIVED from the ref, like the heart: every entity menu offers
 * it, on every surface, without the surface knowing how (main looks the node
 * up — see lib/mediaInfo). A surface that already holds the full node (the
 * Library) passes `caps.info` and skips the lookup. Stations opt out.
 */
function infoItem(ref: MediaRef, caps: MediaMenuCaps): MediaMenuItem[] {
  if (caps.info) return [{ label: "Info…", run: caps.info }];
  if (ref.kind === "station") return [];
  return [{ label: "Info…", run: () => void openInfoForRef(ref, caps.infoList) }];
}

const pivotEntity = (ref: MediaRef): string =>
  ref.kind === "artist" ? ref.title : (ref.artist ?? ref.title);

function pivotItem(ref: MediaRef): MediaMenuItem[] {
  return pivotOn(pivotEntity(ref));
}

function pivotOn(name: string): MediaMenuItem[] {
  const entity = name.trim();
  if (!entity) return [];
  return [
    {
      label: `Search everything for “${entity}”`,
      run: () => useStore.getState().requestSearch(entity, "everything"),
    },
  ];
}

function heartItem(ref: MediaRef, caps: MediaMenuCaps): MediaMenuItem[] {
  if (caps.heart) {
    return [
      {
        label: caps.heart.active ? "Remove from favorites" : "Add to favorites",
        run: caps.heart.toggle,
      },
    ];
  }
  const fav = refToFavorite(ref);
  if (!fav) return [];
  const active = isFavorited(fav, useStore.getState().favorites);
  return [
    {
      label: active ? "Remove from favorites" : "Add to favorites",
      run: () => void toggleFavorite(fav),
    },
  ];
}

/** A track's YouTube search: a link out in the browser, for a track with an artist and a title
 *  (the Track tab links a song's known video; this finds one for any track). */
function youtubeItem(ref: MediaRef): MediaMenuItem[] {
  return ref.kind === "track" ? youtubeSearchItem(ref.artist ?? "", ref.title) : [];
}

function youtubeSearchItem(artistName: string, titleText: string): MediaMenuItem[] {
  const title = titleText.trim();
  const artist = artistName.trim();
  if (!title || !artist) return [];
  return [
    {
      label: "Search on YouTube",
      run: () => void tt.openExternal(youtubeSearchUrl(artist, title)),
    },
  ];
}

/** "Open in a streaming service…" (0.20.0, shared/streaming): in the menus of what no library has,
 *  where nothing else can play it; the library's own albums have it on their Liner Notes. None
 *  without the names to look for. */
export function streamingItem(subject: StreamingSubject): MediaMenuItem[] {
  if (!subject.artist.trim() || (subject.kind !== "artist" && !subject.title.trim())) return [];
  return [{ label: "Open in a streaming service…", run: () => {}, streaming: subject }];
}

function outsideItem(ref: MediaRef, caps: MediaMenuCaps): MediaMenuItem[] {
  return caps.outside && (ref.kind === "album" || ref.kind === "track")
    ? streamingItem({ kind: ref.kind, artist: ref.artist ?? "", title: ref.title, id: null })
    : [];
}

/** The song playing from a source that isn't the library (radio, AirPlay, a streaming service, a
 *  CD with names), as artist and title, or null: radio's from the song the station announces
 *  (lib/radioCover radioSongOf), the rest from what the source sends. A stopped disc names its
 *  album, no song. */
export function playingSongOf(
  meta: Pick<NowPlayingMeta, "isRadio" | "song" | "track">,
): { artist: string; title: string } | null {
  if (meta.isRadio) {
    const song = radioSongOf(meta);
    return song ? { artist: song.artist, title: song.song } : null;
  }
  const title = meta.track?.title.trim() ?? "";
  const artist = meta.track?.artist?.trim() ?? "";
  return title && artist ? { artist, title } : null;
}

/** The menu of a song playing from outside the library (Now Playing's ⋯): only the verbs that
 *  need no library, the search pivot on its artist, its YouTube search and the streaming
 *  services. */
export function playingSongItems(song: { artist: string; title: string }): MediaMenuItem[] {
  return [
    ...pivotOn(song.artist),
    ...youtubeSearchItem(song.artist, song.title),
    ...streamingItem({ kind: "track", ...song, id: null }),
  ];
}

const cap = (label: string, run?: () => void): MediaMenuItem[] => (run ? [{ label, run }] : []);

/**
 * "Open in Liner Notes" (0.18.0), DERIVED like the heart, so every album, artist and track menu offers
 * it: the screen held on a library album (by its server and id, as its page holds it) or on an
 * artist, or on a track by its names, its library copy found from them (a play from the radio or
 * a streaming service has its notes too). An album with no library copy to name (no server or id)
 * has none, nor a track with no artist to ask about.
 */
function linerItem(ref: MediaRef): MediaMenuItem[] {
  const hold: LinerHold | null =
    ref.kind === "artist"
      ? ref.title.trim()
        ? { artist: ref.title }
        : null
      : ref.kind === "track"
        ? ref.title.trim() && ref.artist?.trim()
          ? { track: ref }
          : null
        : ref.kind === "album" && ref.serverUdn && ref.objectId
          ? {
              album: albumNodeOf({
                serverUdn: ref.serverUdn,
                id: ref.objectId,
                title: ref.title,
                artist: ref.artist,
                artUrl: ref.artUrl,
              }),
            }
          : null;
  return hold
    ? [{ label: "Open in Liner Notes", run: () => useStore.getState().openLinerNotes(hold) }]
    : [];
}

/** Order everywhere: play verbs · navigate (go-to / open / pivot) · write
 *  verbs (preset, playlist) · heart · utilities · Info… · destructive
 *  local extras last. */
export function trackMenuItems(ref: MediaRef, caps: MediaMenuCaps = {}): MediaMenuItem[] {
  return [
    ...cap("Play now", caps.playNow),
    ...cap("Play next", caps.playNext),
    ...cap("Add to end of queue", caps.append),
    ...cap("Replace queue", caps.replaceQueue),
    ...(caps.extraQueueVerbs ?? []),
    ...cap("Go to album", caps.goToAlbum),
    ...cap("Go to artist", caps.goToArtist),
    ...cap("Open in Library", caps.openInLibrary),
    ...(caps.linerNotes ? cap("Open in Liner Notes", caps.linerNotes) : linerItem(ref)),
    ...pivotItem(ref),
    ...youtubeItem(ref),
    ...outsideItem(ref, caps),
    ...cap("Save to preset…", caps.saveToPreset),
    ...cap("Add to playlist…", caps.addToPlaylist),
    ...heartItem(ref, caps),
    ...(caps.utilityVerbs ?? []),
    ...infoItem(ref, caps),
    ...(caps.extra ?? []),
  ];
}

/** An album's: no Replace queue, since Play already replaces the queue and starts at the first
 *  track (a newcomer couldn't tell the two apart; 0.17.0). A track keeps it, where it differs. */
export function albumMenuItems(ref: MediaRef, caps: MediaMenuCaps = {}): MediaMenuItem[] {
  return [
    ...cap("Play", caps.playNow),
    ...cap("Play next", caps.playNext),
    ...cap("Add to end of queue", caps.append),
    ...(caps.extraQueueVerbs ?? []),
    ...cap("Open in Library", caps.openInLibrary),
    ...(caps.extraNavVerbs ?? []),
    ...(caps.inLinerNotes ? [] : linerItem(ref)),
    ...pivotItem(ref),
    ...outsideItem(ref, caps),
    ...cap("Save to preset…", caps.saveToPreset),
    ...cap("Add to playlist…", caps.addToPlaylist),
    ...heartItem(ref, caps),
    ...(caps.utilityVerbs ?? []),
    ...infoItem(ref, caps),
    ...(caps.extra ?? []),
  ];
}

/**
 * An artist's PICTURE verbs (0.13.0 rc.3: in the artist's menu everywhere, so a wrong
 * picture spotted among the Artists view's cards is changed there): Choose a picture… opens the
 * one chooser (ArtistPictureHost), and once a picture is chosen the reset, named for what comes
 * back. Derived like the heart, from the window's map of chosen pictures (lib/artistPictures).
 * The artist page's picture menu is these alone, with the page's own albums as the covers.
 */
export function artistPictureItems(name: string, covers?: readonly CoverOffer[]): MediaMenuItem[] {
  if (!name.trim()) return [];
  const chosen = artistChoiceNow(name);
  return [
    {
      label: "Choose a picture…",
      run: () => useStore.getState().setPictureChooser({ name, covers }),
    },
    ...(chosen
      ? [
          {
            label: chosen.photoAfter ? "Reset to the Wikipedia photo" : "Reset the picture",
            run: () => void chooseArtistPicture(name, null).catch(() => {}),
          },
        ]
      : []),
  ];
}

/** An artist's menu is the pivot and the picture verbs (plus local extras) —
 *  the queue verbs don't apply ("queue a whole artist" is undecided) and
 *  favorites key on album/track identity. Thin, but any future artist verb
 *  has a home here. */
export function artistMenuItems(ref: MediaRef, caps: MediaMenuCaps = {}): MediaMenuItem[] {
  return [
    ...cap("Open artist page", caps.openArtistPage),
    ...linerItem(ref),
    ...pivotItem(ref),
    ...artistPictureItems(ref.title),
    ...(caps.utilityVerbs ?? []),
    ...infoItem(ref, caps),
    ...(caps.extra ?? []),
  ];
}
