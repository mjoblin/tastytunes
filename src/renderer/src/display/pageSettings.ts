import {
  ALBUM_KINDS,
  DEFAULT_SETTINGS,
  DISPLAY_TEXT_SIZES,
  RELEASES_BY,
  RELEASES_SPANS,
  type AppSettings,
  type ReleasesBy,
  type ReleasesSpan,
} from "@shared/model";
import { SCENE_TEXT } from "@shared/scenes";
import { hideHint, isLinerHint, type LinerHintId } from "@shared/linerHints";
import { TRACK_ORDERS, type TrackOrder } from "@shared/trackOrder";
import { isTouchScreen } from "@/lib/touchScreen";

/**
 * WHAT A SCREEN KEEPS FOR ITSELF (0.17.0, Display on other screens): a screen can show a scene
 * other than the one TastyTunes shows (the lyrics on a tablet across the room, say), and set the
 * scenes' display-wide settings its own way (the glass's flicker, the corners, the lyric line, the
 * drops, the sync with the sound, which a screen across the network may want to differ), and choose
 * the kinds of album Liner Notes' Discography shows (0.18.0-rc.2). Kept in
 * this browser only and never sent to the app: the page has no way back (the plan's rule 5, a
 * choice made on the page stays on the page). A setting the screen hasn't set is the app's.
 */
const KEY = "tastytunes.display";

const isBool = (v: unknown): boolean => typeof v === "boolean";
const SCENE_IDS = new Set<string>(SCENE_TEXT.map((s) => s.id));
/** The scenes' settings a screen may keep, each with what a kept value may be. */
const SCENES = {
  displayScene: (v: unknown) => typeof v === "string" && SCENE_IDS.has(v),
  displayFinish: (v: unknown) => v === "plain" || v === "cathode",
  displayCathodeCurve: (v: unknown) => v === "gentle" || v === "deep",
  displayCathodeFill: isBool,
  displayCathodeFlicker: isBool,
  displayCornerTitle: isBool,
  displayCornerClock: isBool,
  displayProgress: isBool,
  // the window's switch is Display mode's corner button, which the page doesn't draw: the page's is
  // its Progress row (ScenePicker SyncRow), the waveform, a plain line or none
  displayWaveform: isBool,
  displayFormat: isBool,
  displaySource: isBool,
  displayTextSize: (v: unknown) => DISPLAY_TEXT_SIZES.some((s) => s === v),
  // the window's switch is Display mode's corner button, which the page doesn't draw: the page's
  // is a line of its own in Settings (ScenePicker's SyncRow)
  displayLyrics: isBool,
  displayDrops: (v: unknown) => v === "off" || v === "loose" || v === "normal" || v === "strict",
  displaySyncMs: (v: unknown) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1000,
} satisfies Partial<Record<keyof AppSettings, (v: unknown) => boolean>>;
/** Every setting a screen may keep: the scenes', the kinds of album Liner Notes' Discography shows
 *  (ArtistRun's chips), its lyrics opened whole (TrackLyrics) and how its Lineup is laid out
 *  (BandChart), which otherwise went back to the app's at its next settings push; and the tab
 *  Liner Notes was left on. */
const OWN = {
  ...SCENES,
  linerAlbumKinds: (v: unknown) =>
    Array.isArray(v) && v.every((k) => ALBUM_KINDS.some((a) => a === k)),
  linerLyricsOpen: isBool,
  linerBandChartBy: (v: unknown) => v === "member" || v === "instrument",
  // the tab Liner Notes was left on; the Gallery is the window's alone
  linerTab: (v: unknown) => v === "artist" || v === "album" || v === "track",
} satisfies Partial<Record<keyof AppSettings, (v: unknown) => boolean>>;
export type OwnKey = keyof typeof OWN;

/** The Library's views on a screen (display/PageLibrary), and the orders each offers there: the
 *  window's own, less those a screen has no facts for (the analysis's and the listening record's). */
export const LIBRARY_TABS = ["artists", "albums", "tracks", "releases"] as const;
export type LibraryTab = (typeof LIBRARY_TABS)[number];
export const LIBRARY_ALBUM_SORTS = ["artist", "title", "added", "year"] as const;
export const LIBRARY_ARTIST_SORTS = ["name", "added"] as const;
/** The Tracks view's (0.20.0): the orders the app answers a page in. */
export const LIBRARY_TRACK_SORTS = TRACK_ORDERS;
export type LibraryTrackSort = TrackOrder;
export type LibraryAlbumSort = (typeof LIBRARY_ALBUM_SORTS)[number];
export type LibraryArtistSort = (typeof LIBRARY_ARTIST_SORTS)[number];
/** The list's tabs in their order (display/PageList). */
export const LIST_TAB_IDS = ["queue", "presets", "playlists", "favorites", "sources"] as const;
export type ListTab = (typeof LIST_TAB_IDS)[number];
/** What a screen keeps that the app has no setting for: its controls locked (display/
 *  PageTransport), so a touch shows only the corner buttons and the keys do nothing; and the tab its
 *  list was left on, with the queue, the presets, the playlists and the favorites each as rows or
 *  cards (the menu bar panel's choice). */
const isView = (v: unknown): boolean => v === "rows" || v === "cards";
const HERE = {
  lockControls: isBool,
  listTab: (v: unknown) => LIST_TAB_IDS.some((t) => t === v),
  queueView: isView,
  presetsView: isView,
  playlistsView: isView,
  favoritesView: isView,
  // the phone remote layout, on or off (display/PageTransport)
  remoteLayout: isBool,
  // which side the volume fader stands on, or the bottom: the volume in the row (display/VolumeFader)
  volumeSide: (v: unknown) => v === "left" || v === "right" || v === "bottom",
  // the screen held on while the music plays (display/awake), on unless turned off here
  keepAwake: isBool,
  // the controls along the foot of the screens over the page (display/sheetBar), on unless turned
  // off here
  sheetBar: isBool,
  // and its Library's view and orders (display/PageLibrary)
  libraryTab: (v: unknown) => LIBRARY_TABS.some((t) => t === v),
  // whose new releases it shows (0.19.0)
  libraryReleasesBy: (v: unknown) => RELEASES_BY.some((b) => b === v),
  libraryReleasesSpan: (v: unknown) => RELEASES_SPANS.some((s) => s === v),
  libraryAlbumsSort: (v: unknown) => LIBRARY_ALBUM_SORTS.some((o) => o === v),
  libraryArtistsSort: (v: unknown) => LIBRARY_ARTIST_SORTS.some((o) => o === v),
  libraryTracksSort: (v: unknown) => LIBRARY_TRACK_SORTS.some((o) => o === v),
  // and each view as rows or cards
  libraryAlbumsView: isView,
  libraryArtistsView: isView,
  libraryTracksView: isView,
  // the Liner Notes hints this screen put away (shared/linerHints): a screen's own, never the app's
  linerHintsHidden: (v: unknown) => Array.isArray(v) && v.every(isLinerHint),
  // and the line saying the page can join the Home Screen, put away (display/HomeScreenHint)
  homeScreenHintHidden: isBool,
  // a key kept without its check here was dropped as it was read back, so the type asks for each
} as const satisfies Record<keyof Here, (v: unknown) => boolean>;
export type ListView = "rows" | "cards";
type Here = {
  lockControls?: boolean;
  linerHintsHidden?: LinerHintId[];
  homeScreenHintHidden?: boolean;
  listTab?: ListTab;
  queueView?: ListView;
  presetsView?: ListView;
  playlistsView?: ListView;
  favoritesView?: ListView;
  remoteLayout?: boolean;
  volumeSide?: VolumeSide;
  keepAwake?: boolean;
  /** The controls along the foot of the screens over the page (display/sheetBar). */
  sheetBar?: boolean;
  libraryTab?: LibraryTab;
  libraryReleasesBy?: ReleasesBy;
  libraryReleasesSpan?: ReleasesSpan;
  libraryAlbumsSort?: LibraryAlbumSort;
  libraryArtistsSort?: LibraryArtistSort;
  libraryTracksSort?: LibraryTrackSort;
  libraryAlbumsView?: ListView;
  libraryArtistsView?: ListView;
  libraryTracksView?: ListView;
};
/** The tabs shown as rows or cards: all but the inputs, which have no pictures. */
export type ViewedTab = Exclude<ListTab, "sources">;
const VIEW_KEY = {
  queue: "queueView",
  presets: "presetsView",
  playlists: "playlistsView",
  favorites: "favoritesView",
} as const satisfies Record<ViewedTab, keyof Here>;
/** Each tab's view until this screen chooses: the presets as cards (the window's Presets screen),
 *  the queue and the playlists as rows (the menu bar panel's). */
const VIEW_FIRST: Record<ViewedTab, ListView> = {
  queue: "rows",
  presets: "cards",
  playlists: "rows",
  favorites: "rows",
};
/** Every setting a screen may keep. */
export const OWN_KEYS = Object.keys(OWN) as OwnKey[];
type Own = Partial<Pick<AppSettings, OwnKey>>;
/** The scenes' display-wide settings (the window's All scenes, and the lyric line): every
 *  scene key but the scene. */
export const ALL_SCENES_KEYS = (Object.keys(SCENES) as OwnKey[]).filter(
  (k) => k !== "displayScene",
);

// what this screen keeps when the browser's storage refuses it (a private window), for the
// page's life
let memory: (Own & Here) | null = null;

/** Everything kept, each key checked against what it may be; anything else is dropped. */
function kept(): Own & Here {
  let raw: unknown = memory;
  if (memory == null)
    try {
      raw = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    } catch {
      raw = {};
    }
  const out: Record<string, unknown> = {};
  if (raw && typeof raw === "object")
    for (const [k, ok] of [...Object.entries(OWN), ...Object.entries(HERE)]) {
      const v = (raw as Record<string, unknown>)[k];
      if (v !== undefined && ok(v)) out[k] = v;
    }
  return out;
}

/** What this screen keeps of the app's settings: only known settings, each a value it may have. */
export function ownSettings(): Own {
  const all: Record<string, unknown> = { ...kept() };
  for (const k of Object.keys(HERE)) delete all[k];
  return all;
}

/** What this screen keeps of its own. */
function here(): Here {
  const all = kept();
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(HERE)) if (k in all) out[k] = (all as Record<string, unknown>)[k];
  return out;
}

/** Keep these of this screen's own, beside the rest it keeps. */
function keepHere(patch: Here): void {
  write({ ...ownSettings(), ...here(), ...patch });
}

function write(own: Own & Here): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(own));
    memory = null;
  } catch {
    memory = own;
  }
}

/** The app's settings this screen keeps, beside what it keeps of its own. */
function store(own: Own): void {
  write({ ...own, ...here() });
}

/** Whether this screen's controls are locked. */
export function controlsLocked(): boolean {
  return kept().lockControls === true;
}

/** Lock this screen's controls, or let them be used again. */
export function lockControls(on: boolean): void {
  keepHere({ lockControls: on });
}

/** The tab this screen's list was left on; null until one is chosen here (the first there is). */
export function keptListTab(): ListTab | null {
  return here().listTab ?? null;
}

export function keepListTab(tab: ListTab): void {
  keepHere({ listTab: tab });
}

/** How this screen's list shows a tab (VIEW_FIRST until it chooses). */
export function listView(tab: ViewedTab): ListView {
  return here()[VIEW_KEY[tab]] ?? VIEW_FIRST[tab];
}

export function keepListView(tab: ViewedTab, view: ListView): void {
  const patch: Partial<Here> = {};
  patch[VIEW_KEY[tab]] = view;
  keepHere(patch);
}

/** A phone, by its touch and its size: the remote layout's first setting there. */
export const isPhone = (): boolean =>
  isTouchScreen() && Math.min(window.screen.width, window.screen.height) <= 520;

/** Whether this screen shows the phone remote layout: as it chose, else on for a phone. */
export function remoteLayout(): boolean {
  return here().remoteLayout ?? isPhone();
}

export function keepRemoteLayout(on: boolean): void {
  keepHere({ remoteLayout: on });
}

/** Which side of the screen the volume fader stands on (display/VolumeFader), or the bottom: the
 *  volume, mute, the sleep timer and power in the row beside the transport, as before the fader. */
export type VolumeSide = "left" | "right" | "bottom";
/** A side the fader stands on. */
export type FaderSide = Exclude<VolumeSide, "bottom">;

/** The fader's side on this screen: as it chose, else the right. */
export function volumeSide(): VolumeSide {
  return here().volumeSide ?? "right";
}

export function keepVolumeSide(side: VolumeSide): void {
  keepHere({ volumeSide: side });
}

/** Whether this screen is held on while the music plays (display/awake): on unless turned off. */
export function keepsAwake(): boolean {
  return here().keepAwake ?? true;
}

export function keepKeepAwake(on: boolean): void {
  keepHere({ keepAwake: on });
}

/** Whether this screen shows the controls along the foot of Liner Notes, the Library and Radio
 *  (display/sheetBar), where it has room: on unless turned off. */
export function sheetBarOn(): boolean {
  return here().sheetBar ?? true;
}

export function keepSheetBar(on: boolean): void {
  keepHere({ sheetBar: on });
}

/** How this screen's Library opens: the view, each view's order and each as rows or cards, as
 *  last chosen here, else Albums by artist and Artists by name, both as cards, and Tracks by title,
 *  as rows (a cover says an album, not which of its tracks). */
export function libraryView(): {
  tab: LibraryTab;
  /** Whose new releases; null until chosen here. */
  releasesBy: ReleasesBy | null;
  releasesSpan: ReleasesSpan;
  albums: LibraryAlbumSort;
  artists: LibraryArtistSort;
  tracks: LibraryTrackSort;
  albumsView: ListView;
  artistsView: ListView;
  tracksView: ListView;
} {
  const h = here();
  return {
    tab: h.libraryTab ?? "albums",
    releasesBy: h.libraryReleasesBy ?? null,
    releasesSpan: h.libraryReleasesSpan ?? "month",
    albums: h.libraryAlbumsSort ?? "artist",
    artists: h.libraryArtistsSort ?? "name",
    tracks: h.libraryTracksSort ?? "title",
    albumsView: h.libraryAlbumsView ?? "cards",
    artistsView: h.libraryArtistsView ?? "cards",
    tracksView: h.libraryTracksView ?? "rows",
  };
}

export function keepLibraryView(
  patch: Partial<
    Pick<
      Here,
      | "libraryTab"
      | "libraryReleasesBy"
      | "libraryReleasesSpan"
      | "libraryAlbumsSort"
      | "libraryArtistsSort"
      | "libraryTracksSort"
      | "libraryAlbumsView"
      | "libraryArtistsView"
      | "libraryTracksView"
    >
  >,
): void {
  keepHere(patch);
}

/** Keep, for this screen, the settings of `patch` a screen may keep (the rest are dropped). */
export function keepOwn(patch: Partial<AppSettings>): void {
  const own: Record<string, unknown> = { ...ownSettings() };
  for (const [k, ok] of Object.entries(OWN)) {
    const v = (patch as Record<string, unknown>)[k];
    if (v !== undefined && ok(v)) own[k] = v;
  }
  store(own);
}

/** Let these go: this screen shows the app's again. */
export function forgetOwn(keys: readonly OwnKey[]): void {
  const own = { ...ownSettings() };
  for (const k of keys) delete own[k];
  store(own);
}

let scenesHere = true;
/** Whether this browser draws the scenes (display/page asks it once); without, the Sleeve. */
export function drawsScenes(on: boolean): void {
  scenesHere = on;
}

/** The app's settings as this screen draws them: its own where it has them, and the Sleeve where
 *  it can't draw a scene. */
/** Whether the app lets this screen have the listening record: one it allowed (display/page, from
 *  the control line). Elsewhere its plays, "Your listening" and the most-played line are simply
 *  absent, no line saying why, as the app sends it nothing of the record (decisions/0018). */
let listeningHere = false;
export function listeningAllowedHere(on: boolean): void {
  listeningHere = on;
}

export function forThisPage(s: AppSettings): AppSettings {
  const own = ownSettings();
  const out: AppSettings = { ...s, ...own };
  // where the window left Liner Notes says nothing of this screen
  out.linerTab = own.linerTab ?? DEFAULT_SETTINGS.linerTab;
  if (!scenesHere) out.displayScene = "sleeve";
  if (!listeningHere) {
    out.listeningRecord = false;
    out.showListeningHistory = false;
  }
  return out;
}

/** The Liner Notes hints this screen put away. */
export function pageHintsHidden(): LinerHintId[] {
  return here().linerHintsHidden ?? [];
}

/** Put one away on this screen. */
export function hidePageHint(id: LinerHintId): void {
  keepHere({ linerHintsHidden: hideHint(here().linerHintsHidden, id) });
}

/** Whether this screen put away the line about the Home Screen (display/HomeScreenHint). */
export function homeScreenHintHidden(): boolean {
  return here().homeScreenHintHidden === true;
}

/** Put it away on this screen. */
export function hideHomeScreenHint(): void {
  keepHere({ homeScreenHintHidden: true });
}
