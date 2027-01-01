import { join } from "node:path";
import { app } from "electron";
import {
  DISPLAY_VERB_RULES,
  FAVORITES_SENT,
  PLAYLISTS_SENT,
  powerLine,
  powerVerb,
  queueWindow,
  screenCode,
  twinned,
  type DisplayControl,
  type DisplayControlAnswer,
  type DisplayScreen,
  type DisplayVerb,
  type DisplayHeartAsk,
  type DisplayVerbArgs,
  type PowerFacts,
} from "@shared/displayControl";
import { isDeviceArt, isKeptArt } from "@shared/artUrl";
import { errorMessage } from "@shared/guards";
import { pageRead } from "./guard";
import type { DisplayStatus, StreamerCommand } from "@shared/ipc";
import {
  FACT_SEP,
  favoriteIsPlaying,
  playlistFullSentence,
  favoriteKey,
  playlistsInOrder,
  playlistTotalSecs,
  nodeFavorite,
  playingFacts,
  queuedFavorite,
  type AppSettings,
  type Favorite,
  type FavoriteAct,
  type FavoriteMedia,
  type RadioStation,
  playKey,
  savedArtKey,
} from "@shared/model";
import {
  activeSourceId,
  selectableSources,
  isCbusMode,
  isPreAmpMode,
  nextRepeatMode,
  repeatModeOf,
  type QueueListItem,
} from "@shared/smoip";
import { commandForMedia, transportAbilities } from "@shared/transport";
import { jsonFileStore } from "../data/jsonStore";
import { carriedNone, withCarried } from "../data/savedChecks";
import { getPlaylists } from "../data/playlists";
import { getFavorites } from "../data/favorites";
import { artHostTrust, fetchPicture, pictureTimeMs, whyMissing } from "../lookups/artFetch";
import { artThumb } from "../lookups/artThumbs";
import { fetchLyrics } from "../lookups/lyrics";
import { wantedRadioCover } from "../lookups/radioCover";
import { passingCover } from "../lookups/passingCover";
import { audioAnalysisGet } from "../lookups/audioAnalysis";
import { lookupMediaInfo } from "../media/mediaInfo";
import { displayToken, getSettings, newDisplayToken } from "../data/persist";
import { DisplayServer } from "../servers/displayServer";
import { ScreenBook, storedScreens } from "../servers/displayScreens";
import { lanAddress } from "../servers/lanAddress";
import {
  alsoHearPushes,
  alsoHearSettings,
  broadcastDisplayScreens,
  broadcastDisplayStatus,
} from "./broadcast";
import { readKeptArt } from "../lookups/keptArt";
import type { EntryLike } from "@shared/playingEntry";
import { performerFor, performerForSaved, trackIndexFor } from "@shared/queuePerformer";
import { queueAsPlaylist } from "@shared/queuePlaylist";
import { playlistFaces, presetArtKey } from "@shared/savedFaces";
import { volumeCeiling } from "@shared/volumeCeiling";
import { connectedHost, deviceManager, streamerPlayer } from "./runtime";
import { placesBeside } from "../device/queuePlaces";
import { awayLibrary, poolsKept } from "../media/mediaIndex";
import { pageLibrary } from "../media/pageLibrary";
import { PAGE_READS_STATIONS, isLibraryRead } from "@shared/pageReads";
import { playAlbum } from "../media/albumPlay";
import {
  carriedHeart,
  favoritesLost,
  libraryCopies,
  libraryHearts,
  libraryNode,
  madeNow,
  playingAlbumKey,
} from "../media/hearts";
import { playingHeart, type PlayingHeart } from "@shared/playingHeart";
import { actOnFavorite } from "../media/favoriteAct";
import { announceAsk } from "./askNotice";

/**
 * DISPLAY ON OTHER SCREENS, WIRED (0.17.0): the display server (servers/displayServer) follows its
 * switch in Settings › Second screen, answers from the app's own state, and serves the built page
 * (out/renderer/display.html). Settings shows the address it reports here: worked out each time
 * it is asked (the computer's address can change under a running server), and pushed to the
 * windows whenever the server starts, stops or fails.
 *
 * CONTROLS ON THE OTHER SCREENS: with its own switch on (displayControl, apart from viewing), a
 * screen the app has allowed (servers/displayScreens, kept in display-screens.json) may steer what
 * is playing. A verb goes the way the media keys go: commandForMedia against what the source can
 * do at that moment (a seek inside the track playing now), then deviceManager.fire; a volume step
 * with its own switch on, through the same command path and so under the one volume limit
 * (decisions/0017). Standby is the window's own (network standby, so the screen's Wake brings the
 * streamer back), and the sleep timer the app's own (deviceManager.setSleep), armed as the window
 * arms it. Each in the log, with the screen's name.
 */

const MAX_PICTURE_BYTES = 8 * 1024 * 1024;

/** A later version's screens and the list's own form, written back as found (data/savedChecks). */
let screensCarried = carriedNone();

const screensFile = jsonFileStore<DisplayScreen[]>({
  pathOf: () => join(app.getPath("userData"), "display-screens.json"),
  scope: "display screens",
  encode: (next) => withCarried(next, screensCarried),
  kept: () => screensCarried.notes,
  load: (parsed, setAside) => {
    screensCarried = carriedNone();
    return storedScreens(parsed, setAside, screensCarried);
  },
});

/** The screens allowed to control, and the asks (servers/displayScreens). */
export const screenBook = new ScreenBook({
  load: () => screensFile.get(),
  save: (screens) => void screensFile.set(screens),
  now: () => Date.now(),
  changed: () => {
    broadcastDisplayScreens(screenBook.list());
    displayServer.pushControl();
  },
  later: (fn, ms) => void setTimeout(fn, ms),
});

/** The streamer has a volume a screen could step: Pre-Amp mode's level, or Control Bus's steps
 *  (the window's own rule, playback/VolumeCluster). */
function volumeHere(): DisplayControl["volume"] {
  const z = deviceManager.streamerNow.zoneState;
  // the ceiling rides along, the ring's and the fader's as the window's dial's: the app's limit
  // or the streamer's own, the lower (shared/volumeCeiling)
  const limit = volumeCeiling(
    getSettings().volumeLimitPercent,
    deviceManager.streamerNow.zoneAudio?.volume_limit_percent,
  );
  const muted = z?.mute === true;
  if (isPreAmpMode(z))
    return { percent: z?.volume_percent ?? null, step: z?.volume_step ?? null, limit, muted };
  if (isCbusMode(z)) return { percent: null, step: null, limit, muted };
  return null;
}

/** Whether the queue is what plays (the media player): the only source with a queue to show. */
function queueAudible(): boolean {
  const s = deviceManager.streamerNow;
  return activeSourceId(s.zoneState, s.nowPlaying) === "MEDIA_PLAYER";
}

/** The queue's playing row: the streamer's pointer. */
const playingQueueId = (): number | null => {
  const s = deviceManager.streamerNow;
  return s.queue?.play_id ?? s.playState?.queue_id ?? null;
};

/** Who a queue's track is by, where the streamer stores a compilation's under its album artist: the
 *  window's own rule (shared/queuePerformer), over the libraries a screen is answered from. */
const performerOf = (md: EntryLike | null | undefined): string | null =>
  performerFor(md, trackIndexFor(poolsKept()));

/** The next track by name, when the queue is what plays and knows it (not shuffled, not the last). */
function nextInQueue(): DisplayControl["next"] {
  const s = deviceManager.streamerNow;
  if (!queueAudible()) return null;
  if (s.playState?.mode_shuffle === "all") return null;
  const items = s.queue?.items ?? [];
  const at = playingQueueId();
  const i = at == null ? -1 : items.findIndex((it) => it.id === at);
  const md = i >= 0 ? items[i + 1]?.metadata : null;
  return md?.title ? { title: md.title, artist: performerOf(md) ?? md.artist ?? null } : null;
}

/** Shuffle and repeat as the streamer has them, and whether what plays offers each: the window's own
 *  rule (shared/transport), so a disc has them here as it does there. */
function modesHere(): DisplayControl["modes"] {
  const v = deviceManager.streamerNow;
  const can = transportAbilities(v.nowPlaying?.controls, v.playState?.metadata?.duration ?? null);
  if (!can.canShuffle && !can.canRepeat) return null;
  return {
    queue: queueAudible(),
    shuffle: v.playState?.mode_shuffle === "all",
    repeat: repeatModeOf(v.playState),
    canShuffle: can.canShuffle,
    canRepeat: can.canRepeat,
  };
}

/** The queue around the playing track, while the queue is what plays and has anything in it. */
function queueHere(): DisplayControl["queue"] {
  const items = deviceManager.streamerNow.queue?.items ?? [];
  if (items.length === 0) return null;
  // parked while another source plays: the window's Queue shows it so, and a row plays from there
  return queueWindow(items, playingQueueId(), queueAudible(), performerOf);
}

/** The presets, each lit by the window's own rule (shared/litPresets, as main reads it). */
function presetsHere(): DisplayControl["presets"] {
  const v = deviceManager.streamerNow;
  const items = (v.presets?.presets ?? []).filter((p) => p.id != null);
  if (items.length === 0) return null;
  const r = deviceManager.recallsNow;
  const lit = deviceManager.litPresetsNow();
  return items.map((p) => {
    const id = p.id as number;
    return {
      id,
      name: p.name ?? `Preset ${id}`,
      art: p.art_url ?? p.art_urls?.[0] ?? null,
      artKey: presetArtKey(p, getSettings().presetArtists, v.systemInfo?.udn, poolsKept()),
      lit: lit.has(id),
      dead: r.dead.includes(id),
    };
  });
}

/** The streamer is connected and on: a playlist loads into its queue then (loading one doesn't
 *  wake it, unlike a preset's recall). */
function streamerOn(): boolean {
  return (
    deviceManager.connectionNow.phase === "connected" &&
    deviceManager.streamerNow.systemPower?.power === "ON"
  );
}

/** The app's playlists, as the menu bar panel lists them, in the order chosen: the first picture, the track count, the
 *  running time, and how far one on its way into the queue has got. */
function playlistsHere(): DisplayControl["playlists"] {
  const { playlistsSort, playlistsSortReversed } = getSettings();
  const lists = playlistsInOrder(getPlaylists(), playlistsSort, playlistsSortReversed);
  if (lists.length === 0 || !streamerOn()) return null;
  const run = deviceManager.playlistActivation;
  const loading = run && !run.finished ? run : null;
  return lists.slice(0, PLAYLISTS_SENT).map((p) => {
    const secs = playlistTotalSecs(p);
    const face = playlistFaces(p.items, 1).at(0);
    return {
      id: p.id,
      name: p.name,
      art: face?.artUrl ?? null,
      artKey: face ? playKey(face.title, face.artist, face.album) : null,
      tracks: p.items.length,
      secs: secs > 0 ? secs : null,
      loading: loading?.playlistId === p.id ? { done: loading.done, total: loading.total } : null,
    };
  });
}

/** The streamer's inputs, as Device › Sources lists them, while it is on (switching wakes nothing)
 *  and there is another to switch to. */
function sourcesHere(): DisplayControl["sources"] {
  if (!streamerOn()) return null;
  const v = deviceManager.streamerNow;
  const here = selectableSources(v.sources);
  if (here.length < 2) return null;
  const active = activeSourceId(v.zoneState, v.nowPlaying);
  return here.map((s) => ({
    id: s.id,
    name: s.name,
    class: s.class,
    twin: s.twin,
    active: s.id === active,
  }));
}

/** The app's favorites, as its Favorites screen holds them (the newest hearted first): a name, what
 *  else the row says, a picture, whether it plays by the window's rule (favoriteIsPlaying), and
 *  whether it is in no library, with nothing to play it by unless the queue has it. */
function favoritesHere(): DisplayControl["favorites"] {
  const favs = getFavorites();
  if (favs.length === 0) return null;
  const v = deviceManager.streamerNow;
  const audible = queueAudible();
  const index = trackIndexFor(poolsKept());
  const lost = favoritesLost();
  return favs.slice(0, FAVORITES_SENT).map((f) => {
    const key = favoriteKey(f);
    const outside = lost.has(key);
    return {
      key,
      kind: f.kind,
      title: f.kind === "station" ? f.name : f.title,
      detail:
        f.kind === "station"
          ? null
          : f.kind === "album"
            ? f.artist
            : [performerForSaved(f, index) ?? f.artist, f.album].filter(Boolean).join(FACT_SEP) ||
              null,
      art: f.kind === "station" ? f.favicon : f.artUrl,
      artKey: f.kind === "station" ? null : savedArtKey(f),
      playing: favoriteIsPlaying(f, v.playState ?? null, audible, libraryCopies),
      ...(outside ? { outside, rests: f.kind !== "track" || inQueue(f) == null } : {}),
    };
  });
}

/** A favorite track's place in the queue, if it has one: the next of its copies from the playing row
 *  on. */
const inQueue = (fav: FavoriteMedia): QueueListItem | null =>
  queuedFavorite(
    fav,
    deviceManager.streamerNow.queue?.items ?? [],
    playingQueueId(),
    libraryCopies,
  );

/** A favorite played from a screen, as the window's Favorites screen plays it: a station tuned in,
 *  an album from its first track (the queue replaced), a track already in the queue played there
 *  (the next of its copies from the playing row on) and else played now. A media favorite is found
 *  by the one rule (media/favoriteAct: its own copy, else by content); a large album's ask is taken
 *  as no, as an album from Liner Notes is. */
async function playFavoriteHere(fav: Favorite): Promise<void> {
  if (fav.kind === "station") {
    await deviceManager.command({
      type: "streamRadio",
      url: fav.url,
      name: fav.name,
      art: fav.favicon,
      directoryId: fav.radioBrowserUuid,
    });
    return;
  }
  await playMediaHere(fav);
}

/** An album or a track by what a favorite of it holds: a track the queue has already is gone to,
 *  never added a second time, and else goes in after the one playing and starts, the rest kept. */
async function playMediaHere(fav: FavoriteMedia): Promise<void> {
  const there = fav.kind === "track" ? inQueue(fav) : null;
  if (there?.id != null) {
    deviceManager.fire({ type: "playQueueId", queueId: there.id });
    return;
  }
  await actHere(fav, { kind: "play" });
}

/** The same, added to the end of the queue, whether or not the queue has it already: asked for twice
 *  it is there twice, as the window's Add to end of queue has it. A large album's ask is taken as no
 *  (playAlbumHere). */
const queueMediaHere = (fav: FavoriteMedia): Promise<void> =>
  actHere(fav, { kind: "queue", action: "APPEND" });

async function actHere(fav: FavoriteMedia, act: FavoriteAct): Promise<void> {
  const got = await actOnFavorite(streamerPlayer(), fav, act);
  if (got.result === "missing" || got.result === "no-server")
    throw new Error("not found on any media server");
}

/** The moves screens asked for, sent one after another: each one's places are as the one before it left
 *  them (device/queuePlaces). */
let moving: Promise<unknown> = Promise.resolve();

/** A track of the queue moved next to another, the one move to the streamer the window's drag sends. */
function moveQueueHere(
  name: string,
  id: number | undefined,
  beside: number | undefined,
  below: boolean,
): DisplayControlAnswer {
  const { queue } = deviceManager.streamerNow;
  const title = queue?.items?.find((it) => it.id === id)?.metadata?.title ?? `queue row ${id}`;
  const places =
    id == null || beside == null || deviceManager.connectionNow.phase !== "connected"
      ? null
      : placesBeside(queue, id, beside, below);
  const does = !places
    ? "nothing to do"
    : places.from === places.to
      ? "there already"
      : `queueMove ${places.from} to ${places.to}`;
  log(`move ${title} in the queue from ${name}: ${does}`);
  if (id == null || !places) return { refused: "nothing" };
  if (places.from !== places.to)
    moving = moving
      .then(() => deviceManager.command({ type: "queueMove", id, ...places }))
      .catch((e: unknown) => log(`move ${title} from ${name} stopped: ${errorMessage(e)}`));
  return { done: true };
}

/** The queue kept as one of the app's playlists by the name given there, its stored name (a second of
 *  one name gets a number) the answer. */
function saveQueueHere(name: string, playlistName: string): DisplayControlAnswer {
  const items = queueAsPlaylist(deviceManager.streamerNow.queue?.items ?? []);
  if (items.length === 0) {
    log(`save the queue from ${name}: nothing to do`);
    return { refused: "nothing" };
  }
  try {
    const saved = deviceManager.collections.playlistCreate(playlistName, items).name;
    log(`save the queue from ${name}: ${items.length} tracks as ${saved}`);
    return { done: true, saved };
  } catch (e) {
    log(`save the queue from ${name} stopped: ${errorMessage(e)}`);
    const why = playlistFullSentence(e);
    return why ? { refused: "full", why } : { refused: "nothing" };
  }
}

/** The heart of what plays, by the window's own rule (shared/playingHeart), or null where there is
 *  nothing to make a favorite of. */
function heartHere(): PlayingHeart | null {
  const v = deviceManager.streamerNow;
  return playingHeart({
    playState: v.playState ?? null,
    nowPlaying: v.nowPlaying ?? null,
    favorites: getFavorites(),
    started: deviceManager.startedStation,
    carried: carriedHeart,
  });
}

/** The copy of its album that plays, for the album's own heart in Liner Notes there. */
function albumOf(h: PlayingHeart): string | null {
  if (h.kind !== "track") return null;
  const { title, artist, album, durationSecs } = h.make;
  if (!artist) return null;
  const facts = playingFacts(deviceManager.streamerNow.playState?.metadata);
  return playingAlbumKey({ title, artist, album, duration: durationSecs ?? null, facts });
}

/** What a screen's heart is for, as the app knows it: its name, the favorite it already is, and
 *  what one would be made of; null for what no longer plays (the track changed under the tap) and
 *  for an album or a track the library doesn't have. Nothing of it is the page's word. */
function heartAsked(ask: DisplayHeartAsk): {
  name: string;
  favorite: Favorite | null;
  make: Parameters<typeof madeNow>[0] | null;
} | null {
  if ("playing" in ask) {
    const h = heartHere();
    if (h?.key !== ask.playing) return null;
    const of = h.make ?? h.favorite;
    return {
      name: of == null ? "?" : of.kind === "station" ? of.name : of.title,
      favorite: h.favorite,
      make: h.make,
    };
  }
  const node = libraryNode(ask.kind, ask.server, ask.id);
  // a track needs its artist to be found again by, as in the window (lib/mediaRef refToFavorite)
  if (!node || (ask.kind === "track" && !node.artist)) return null;
  const make = nodeFavorite(node);
  return { name: node.title, favorite: carriedHeart(make), make };
}

/** The stations a directory answer handed a screen (0.18.0, a second screen's Radio), by their id
 *  there: the only stations a screen may play, so a page can't have the streamer play an address
 *  it made up. The newest kept, the oldest let go past the cap. */
const heardStations = new Map<string, { url: string; name: string; favicon: string | null }>();
const HEARD_STATIONS_MAX = 2000;
function noteStations(answer: unknown): void {
  if (!Array.isArray(answer)) return;
  for (const st of answer as Array<Partial<RadioStation>>) {
    if (typeof st?.uuid !== "string" || typeof st.url !== "string" || typeof st.name !== "string")
      continue;
    heardStations.delete(st.uuid);
    heardStations.set(st.uuid, {
      url: st.url,
      name: st.name,
      favicon: typeof st.favicon === "string" ? st.favicon : null,
    });
    while (heardStations.size > HEARD_STATIONS_MAX)
      heardStations.delete(heardStations.keys().next().value!);
  }
}

/** What standby and the sleep timer on a screen go by: the streamer on, the app's sleep action,
 *  what is playing (for the end of the track) and the timer as armed. */
function powerFacts(): PowerFacts {
  const v = deviceManager.streamerNow;
  return {
    on: streamerOn(),
    action: getSettings().sleepAction,
    playState: v.playState ?? null,
    nowPlaying: v.nowPlaying ?? null,
    timer: deviceManager.sleepNow,
  };
}

/** A wake can work: the app is connected to a streamer in standby. In Cambridge's default Eco
 *  standby the streamer leaves the network and the app isn't connected, so a screen says it
 *  can't reach it instead of drawing a button that does nothing. */
function wakeCanWork(): boolean {
  const power = deviceManager.streamerNow.systemPower?.power;
  return deviceManager.connectionNow.phase === "connected" && power != null && power !== "ON";
}

/** What TastyTunes holds to pick up where it left off, while the streamer sleeps: a queue's track
 *  or a station (another app's or an input is the window's to offer), unless it was dismissed. */
function resumeHere(): DisplayControl["resume"] {
  if (!wakeCanWork()) return null;
  const h = deviceManager.heldNow;
  if (!h || (h.kind !== "queue" && h.kind !== "radio")) return null;
  if (h.at === getSettings().resumeDismissedAt) return null;
  const title = h.title ?? h.sourceName;
  if (!title) return null;
  return { title, detail: h.kind === "queue" ? h.artist : h.sourceName };
}

/** Where a screen stands, and what it may see of the controls. */
function controlFor(screen: string | null): DisplayControl {
  const s = getSettings();
  const state = screenBook.stateOf(screen, s.displayControl);
  // the short code the page shows while it asks, as the prompt and Settings show it: only where
  // another screen shares its name (twinned), the one case it tells two apart
  const code = screen && twinned(screen, screenBook.known()) ? screenCode(screen) : null;
  if (state !== "allowed")
    return {
      state,
      volume: null,
      next: null,
      heart: null,
      hearts: null,
      queue: null,
      modes: null,
      presets: null,
      playlists: null,
      favorites: null,
      wake: null,
      resume: null,
      standby: false,
      sleep: null,
      code,
    };
  const starts = s.displayControlPresets;
  const heart = heartHere();
  return {
    state,
    code,
    volume: s.displayControlVolume ? volumeHere() : null,
    next: nextInQueue(),
    heart: heart && { key: heart.key, on: heart.favorite != null, album: albumOf(heart) },
    hearts: libraryHearts(),
    queue: queueHere(),
    modes: modesHere(),
    presets: starts ? presetsHere() : null,
    playlists: starts ? playlistsHere() : null,
    // the favorites, under the same switch, while there is a streamer to play them on (a play wakes
    // it, as the window's does)
    favorites: starts && deviceManager.connectionNow.phase === "connected" ? favoritesHere() : null,
    // the streamer's inputs, under the same switch
    sources: starts ? sourcesHere() : null,
    // the station directory, under the same switch, with the window's Radio directory on
    radio:
      starts && deviceManager.connectionNow.phase === "connected" && s.radioDirectory !== false,
    // an album from the Liner Notes Album tab, under the same switch, while there is a streamer to
    // play it (a play wakes it, as the window's does)
    albums: starts && deviceManager.connectionNow.phase === "connected",
    wake: !starts
      ? null
      : wakeCanWork()
        ? "ready"
        : deviceManager.connectionNow.phase !== "connected"
          ? "unreachable"
          : null,
    resume: starts ? resumeHere() : null,
    ...(starts ? powerLine(powerFacts()) : { standby: false, sleep: null }),
  };
}

const log = (text: string): void => deviceManager.log("info", "display", text);

/** ONE LOG LINE FOR A TURN (0.18.0): a screen's volume steps are said together once it has been
 *  quiet this long ("volume up 12 from iPad"), not a line for every post (each a file append and a
 *  push to every window; a turn of the ring made dozens). */
const VOLUME_SAID_MS = 1_500;
const volumeSaid = new Map<
  string,
  { name: string; up: number; down: number; timer: ReturnType<typeof setTimeout> }
>();

/** A turn's line: what went up and what went down, from which screen. */
export const volumeLine = ({
  name,
  up,
  down,
}: {
  name: string;
  up: number;
  down: number;
}): string =>
  `volume ${[up ? `up ${up}` : null, down ? `down ${down}` : null].filter(Boolean).join(", ")} from ${name}`;

function sayVolume(screen: string, name: string, delta: number): void {
  const was = volumeSaid.get(screen);
  if (was) clearTimeout(was.timer);
  const said = {
    name,
    up: (was?.up ?? 0) + Math.max(0, delta),
    down: (was?.down ?? 0) + Math.max(0, -delta),
    timer: setTimeout(() => {
      volumeSaid.delete(screen);
      log(volumeLine(said));
    }, VOLUME_SAID_MS),
  };
  said.timer.unref?.();
  volumeSaid.set(screen, said);
}

/** An album of the library played from a screen, as the window plays one (media/albumPlay): from its
 *  first track, a large album's ask taken as no (a screen has nothing to confirm it with). */
async function playAlbumHere(udn: string, id: string): Promise<void> {
  const played = await playAlbum(streamerPlayer(), udn, id);
  if (!played.ok) throw new Error("the album was not found again on its server");
}

/** A screen's verb, past the route's checks. */
function steer(
  screen: string,
  name: string,
  verb: DisplayVerb,
  {
    id,
    secs,
    playlist,
    playlistName,
    minutes,
    album,
    track,
    favorite,
    station,
    source,
    count,
    heart,
    beside,
    below,
  }: DisplayVerbArgs,
): DisplayControlAnswer {
  const s = getSettings();
  const state = screenBook.stateOf(screen, s.displayControl);
  if (state === "ask") {
    // logged only when it asked: a stream of made-up screens past the cap would fill the log
    const asked = screenBook.ask(screen, name, s.displayControl);
    if (asked === "asking") {
      log(`${name} asks to control playback`);
      announceAsk(name);
    }
    return { refused: asked };
  }
  if (state !== "allowed") return { refused: state };
  // an ask from a screen already allowed: nothing to do
  if (verb === "ask") return { done: true };
  // each verb's own switch (shared/displayControl DISPLAY_VERB_RULES), asked here for all of them
  const { needs } = DISPLAY_VERB_RULES[verb];
  if (needs === "volume" && (!s.displayControlVolume || volumeHere() == null))
    return { refused: "volume" };
  if (needs === "presets" && !s.displayControlPresets) return { refused: "presets" };
  if (verb === "volumeUp" || verb === "volumeDown") {
    // a post's count of steps (a turn of the ring sends what it owes in one), as one step change
    // the one command path holds to the limit, as the agents' change_volume and the links send it
    const delta = (verb === "volumeUp" ? 1 : -1) * (count ?? 1);
    const cmd: StreamerCommand = { type: "volumeStepChange", delta };
    // a step that sends nothing (up at the limit) is nothing to do, so a turn of the ring stops
    // paying off steps that never reached the streamer
    if (!deviceManager.writesAnything(cmd)) return { refused: "nothing" };
    sayVolume(screen, name, delta);
    deviceManager.fire(cmd);
    return { done: true };
  }
  // MUTE (0.18.0), with the volume's own switch: mute and unmute, never a toggle, so a screen a
  // moment behind can't flip it the wrong way; asked for what already is, nothing to do
  if (verb === "mute" || verb === "unmute") {
    const mute = verb === "mute";
    if ((deviceManager.streamerNow.zoneState?.mute === true) === mute)
      return { refused: "nothing" };
    log(`${verb} from ${name}`);
    deviceManager.fire({ type: "setMute", mute });
    return { done: true };
  }
  // THE HEART (0.20.0): made a favorite or taken off them, never a toggle, so a screen a moment
  // behind can't do the other; asked for what already is, nothing to do. Through the app's own
  // favorites, so every window and screen hears it, and ListenBrainz where that is on
  if (verb === "favorite" || verb === "unfavorite") {
    const of = heart ? heartAsked(heart) : null;
    const gone = verb === "unfavorite" ? (of?.favorite ?? null) : null;
    const made = verb === "favorite" && !of?.favorite ? (of?.make ?? null) : null;
    log(
      `${verb} ${of?.name ?? "?"} from ${name}: ${made ? "favoriteAdd" : gone ? "favoriteRemove" : of ? "nothing to do" : "nothing to do (not what plays, or not in the library)"}`,
    );
    if (made) deviceManager.collections.favoriteAdd(madeNow(made));
    else if (gone) deviceManager.collections.favoriteRemove(favoriteKey(gone));
    else return { refused: "nothing" };
    return { done: true };
  }
  // a track already in the queue: view and select, nothing edited; parked while another source
  // plays, a row takes the streamer back to the queue there, as the window's Queue does
  if (verb === "playQueue") {
    const there = (deviceManager.streamerNow.queue?.items ?? []).some((it) => it.id === id);
    log(`play queue row ${id} from ${name}: ${there ? "playQueueId" : "nothing to do"}`);
    if (id == null || !there) return { refused: "nothing" };
    deviceManager.fire({ type: "playQueueId", queueId: id });
    return { done: true };
  }
  // TAKEN OUT OF THE QUEUE (0.20.0): one track, by the row a finger slid aside and then tapped
  if (verb === "removeQueue") {
    const row = (deviceManager.streamerNow.queue?.items ?? []).find((it) => it.id === id);
    log(
      `remove ${row?.metadata?.title ?? `queue row ${id}`} from the queue from ${name}: ${row ? "queueDelete" : "nothing to do"}`,
    );
    if (id == null || !row) return { refused: "nothing" };
    deviceManager.fire({ type: "queueDelete", id });
    return { done: true };
  }
  // MOVED IN THE QUEUE (0.20.0): one track, let go of below or above another
  if (verb === "moveQueue") return moveQueueHere(name, id, beside, below === true);
  // THE QUEUE KEPT AS A PLAYLIST (0.20.0), as the window's Queue keeps it: the whole of it, more
  // than a screen is sent of a long one
  if (verb === "saveQueue") return saveQueueHere(name, playlistName ?? "");
  // STANDBY AND THE SLEEP TIMER, under the switch of the controls that start music: standby as the
  // window's power button and the sleep timer send it, network standby (the screen's Wake brings
  // it back); the timer the app's own, its action and fade the app's settings
  if (verb === "standby" || verb === "sleep" || verb === "sleepCancel") {
    const does = powerVerb(verb, minutes, powerFacts(), Date.now());
    const asked =
      verb === "standby"
        ? "standby"
        : verb === "sleepCancel"
          ? "cancel the sleep timer"
          : minutes === "track"
            ? "sleep at the end of the track"
            : `sleep in ${minutes} min`;
    const did = !does
      ? "nothing to do"
      : "standby" in does
        ? "power NETWORK"
        : does.sleep
          ? `setSleep ${does.sleep.action}`
          : "setSleep off";
    log(`${asked} from ${name}: ${did}`);
    if (!does) return { refused: "nothing" };
    if ("standby" in does) deviceManager.fire({ type: "power", power: "NETWORK" });
    else deviceManager.setSleep(does.sleep);
    return { done: true };
  }
  // THE CONTROLS THAT START MUSIC (step three), with their own switch: a preset (a recall on a
  // sleeping streamer wakes it first, as in the window), Wake, picking up where it left off
  if (
    verb === "playAlbum" ||
    verb === "playTrack" ||
    verb === "queueAlbum" ||
    verb === "queueTrack"
  ) {
    // an album or a track of the library, from Liner Notes: the window's Play album and Play now
    // there, and its Add to end of queue; only one the index knows, never an id the page made up
    const kind = verb === "playAlbum" || verb === "queueAlbum" ? "album" : "track";
    const adds = verb === "queueAlbum" || verb === "queueTrack";
    const ask = kind === "album" ? album : track;
    const known = ask ? libraryNode(kind, ask.server, ask.id) : null;
    // its server off the network: said at once, as the window's Library does, where the play would
    // have failed unheard
    const away = ask && known ? awayLibrary(ask.server) : null;
    const why = !known
      ? `nothing to do (not ${kind === "album" ? "an album" : "a track"} of the library)`
      : deviceManager.connectionNow.phase !== "connected"
        ? "nothing to do (no streamer)"
        : away != null
          ? "nothing to do (its library is off the network)"
          : null;
    const what = `${adds ? "add " : ""}${kind} ${known ? known.title : (ask?.id ?? "?")}`;
    log(`${what} from ${name}: ${why ?? "queueAdd"}`);
    if (known && away != null) return { refused: "away", library: away };
    if (why || !known || !ask) return { refused: "nothing" };
    const play = adds
      ? queueMediaHere({ ...nodeFavorite(known), addedAt: 0 })
      : kind === "album"
        ? playAlbumHere(ask.server, known.id)
        : playMediaHere({ ...nodeFavorite(known), addedAt: 0 });
    void play.catch((e: unknown) => log(`${what} from ${name} stopped: ${errorMessage(e)}`));
    return { done: true };
  }
  if (verb === "playFavorite") {
    // one of the app's favorites, the window's Favorites screen's own play; only one the app
    // holds under that key, never a station's address or a name the page made up
    const fav = getFavorites().find((f) => favoriteKey(f) === favorite) ?? null;
    const what = fav ? (fav.kind === "station" ? fav.name : fav.title) : "?";
    const why = !fav
      ? "nothing to do (not a favorite)"
      : deviceManager.connectionNow.phase !== "connected"
        ? "nothing to do (no streamer)"
        : null;
    log(
      `favorite ${what} from ${name}: ${why ?? (fav?.kind === "station" ? "streamRadio" : "queueAdd")}`,
    );
    if (why || !fav) return { refused: "nothing" };
    void playFavoriteHere(fav).catch((e: unknown) =>
      log(`favorite ${what} from ${name} stopped: ${errorMessage(e)}`),
    );
    return { done: true };
  }
  if (verb === "playStation") {
    // a station of the directory, as the window's Radio plays it; only one a directory answer
    // handed a screen, never an address the page sent
    const st = station != null ? (heardStations.get(station) ?? null) : null;
    const why = !st
      ? "nothing to do (not a station a screen was shown)"
      : deviceManager.connectionNow.phase !== "connected"
        ? "nothing to do (no streamer)"
        : null;
    log(`station ${st ? st.name : (station ?? "?")} from ${name}: ${why ?? "streamRadio"}`);
    if (why || !st) return { refused: "nothing" };
    void deviceManager
      .command({
        type: "streamRadio",
        url: st.url,
        name: st.name,
        art: st.favicon,
        directoryId: station,
      })
      .catch((e: unknown) => log(`station ${st.name} from ${name} stopped: ${errorMessage(e)}`));
    return { done: true };
  }
  if (verb === "switchSource") {
    // one of the streamer's inputs, as Device › Sources switches to it; only one the streamer
    // offers, and not the one it is on
    const to = sourcesHere()?.find((x) => x.id === source) ?? null;
    const why = !to ? "nothing to do (not a source)" : to.active ? "nothing to do" : null;
    log(`source ${to ? to.name : (source ?? "?")} from ${name}: ${why ?? "setSource"}`);
    if (why || !to) return { refused: "nothing" };
    deviceManager.fire({ type: "setSource", sourceId: to.id });
    return { done: true };
  }
  if (verb === "stopPlaylist") {
    // a playlist on its way into the queue, stopped: the window's Stop loading (what is already
    // in the queue stays, as there)
    const run = deviceManager.playlistActivation;
    const loading = run && !run.finished ? run : null;
    log(
      `stop loading ${loading ? loading.name : "a playlist"} from ${name}: ${loading ? "cancelPlaylistActivation" : "nothing to do"}`,
    );
    if (!loading) return { refused: "nothing" };
    deviceManager.cancelPlaylistActivation();
    return { done: true };
  }
  if (verb === "deletePlaylist") {
    // one of the app's playlists deleted (0.20.0), the page having asked first; never the one on its
    // way into the queue, which has only its row there to be stopped from
    const p = getPlaylists().find((x) => x.id === playlist);
    const run = deviceManager.playlistActivation;
    const why = !p
      ? "nothing to do"
      : run && !run.finished && run.playlistId === p.id
        ? "nothing to do (still loading)"
        : null;
    log(
      `delete playlist ${p ? `${p.name} (${p.items.length} tracks)` : playlist} from ${name}: ${why ?? "playlistDelete"}`,
    );
    if (why || !p) return { refused: "nothing" };
    deviceManager.collections.playlistDelete(p.id);
    return { done: true };
  }
  if (verb === "playPlaylist") {
    // one of the app's playlists, the window's own Play: it replaces the queue, a track at a
    // time; never two at once, never into a sleeping streamer, never an empty one
    const p = getPlaylists().find((x) => x.id === playlist);
    const run = deviceManager.playlistActivation;
    const why = !p
      ? "nothing to do"
      : p.items.length === 0
        ? "nothing to do (empty)"
        : run && !run.finished
          ? `nothing to do (still loading ${run.name})`
          : !streamerOn()
            ? "nothing to do (the streamer isn't on)"
            : null;
    log(`playlist ${p ? p.name : playlist} from ${name}: ${why ?? "playlistActivate"}`);
    if (why || !p) return { refused: "nothing" };
    void deviceManager
      .playlistActivate(p.id)
      .catch((e: unknown) => log(`playlist ${p.name} from ${name} stopped: ${String(e)}`));
    return { done: true };
  }
  if (verb === "playPreset") {
    const items = deviceManager.streamerNow.presets?.presets ?? [];
    const there = id != null && items.some((p) => p.id === id);
    log(`preset ${id} from ${name}: ${there ? "recallPreset" : "nothing to do"}`);
    if (!there || id == null) return { refused: "nothing" };
    // whether it already plays, main works out for every recall
    deviceManager.fire({ type: "recallPreset", presetId: id });
    return { done: true };
  }
  if (verb === "wake") {
    log(`wake from ${name}: ${wakeCanWork() ? "power ON" : "nothing to do"}`);
    if (!wakeCanWork()) return { refused: "nothing" };
    deviceManager.fire({ type: "power", power: "ON" });
    return { done: true };
  }
  if (verb === "resume") {
    const held = resumeHere();
    log(`pick up where it left off from ${name}: ${held ? "resumeHeld" : "nothing to do"}`);
    if (!held) return { refused: "nothing" };
    deviceManager.fire({ type: "resumeHeld" });
    return { done: true };
  }
  const v = deviceManager.streamerNow;
  const duration = v.playState?.metadata?.duration ?? null;
  const can = transportAbilities(v.nowPlaying?.controls, duration);
  // SHUFFLE AND REPEAT (0.18.0), steering with Playback controls as the transport is: each steps
  // from what the streamer has now, the window's way (shuffle on and off; repeat off, all, one),
  // only while what plays offers it
  if (verb === "shuffle" || verb === "repeat") {
    const offered = verb === "shuffle" ? can.canShuffle : can.canRepeat;
    const cmd = !offered
      ? null
      : verb === "shuffle"
        ? ({
            type: "setShuffle",
            mode: v.playState?.mode_shuffle === "all" ? "off" : "all",
          } as const)
        : ({ type: "setRepeat", mode: nextRepeatMode(repeatModeOf(v.playState)) } as const);
    log(`${verb} from ${name}: ${cmd ? `${cmd.type} ${cmd.mode}` : "nothing to do"}`);
    if (!cmd) return { refused: "nothing" };
    deviceManager.fire(cmd);
    return { done: true };
  }
  // a seek (step four) lands inside the track playing now, whatever the page last heard of it;
  // commandForMedia refuses it where the source can't seek
  const to = secs != null && duration != null ? Math.min(secs, duration) : secs;
  const cmd = commandForMedia(verb, v.playState?.state ?? null, can, to);
  const asked = verb === "seek" && to != null ? `seek to ${Math.round(to)}s` : verb;
  log(`${asked} from ${name}: ${cmd ? cmd.type : "nothing to do"}`);
  if (!cmd) return { refused: "nothing" };
  deviceManager.fire(cmd);
  return { done: true };
}
const PORT_RANGE = [1024, 65535] as const;

/** The library's reads (media/pageLibrary). A page's library keeps a rebuilding index's last build, as
 *  its own rule counts it (media/mediaIndex poolsKept, useReadyIndexSig); the window's lets it go. */
const library = pageLibrary(poolsKept);

export const displayServer = new DisplayServer({
  snapshot: () => deviceManager.snapshot(),
  // the Liner Notes screen's reads, answered by the window's own handlers (app/guard); the
  // stations a directory answer hands a screen are noted, the only ones it may play
  read: async (method, args) => {
    if (isLibraryRead(method))
      return (library[method] as (...a: readonly unknown[]) => unknown)(...args);
    const got = await pageRead(method, args);
    if (PAGE_READS_STATIONS.has(method)) noteStations(got);
    return got;
  },
  // THE LISTENING RECORD ONLY TO A SCREEN THE OWNER ALLOWED, and only while he keeps it and shows
  // it (decisions/0018, what the address opens): the library and Liner Notes go to any screen with
  // the address, the plays and the history to one allowed in Settings. No screen is allowed while
  // Playback controls is off, so with that switch off none has it
  listeningFor: (screen) => {
    const s = getSettings();
    return (
      s.listeningRecord &&
      s.showListeningHistory &&
      screenBook.stateOf(screen, s.displayControl) === "allowed"
    );
  },
  lyrics: (q) => fetchLyrics(q, false),
  lyricsAllowed: () => getSettings().lyrics,
  // a picture the app keeps (a chosen picture's copy, a logo's larger copy) read from its folder;
  // the rest fetched
  picture: (url) =>
    isKeptArt(url)
      ? readKeptArt(url)
      : fetchPicture(url, artHostTrust(connectedHost()), {
          maxBytes: MAX_PICTURE_BYTES,
          timeoutMs: pictureTimeMs(url, 8_000),
          logged: false,
        }),
  // a list's row or card: the window's own thumbnail cache, keyed as the window's queue rows key
  // it (by the address), so a picture either drew is on disk for the other, and the streamer's
  // own art server is asked one picture at a time
  thumb: (url, tier) => {
    const host = connectedHost();
    return artThumb(url, tier, url, artHostTrust(host), isDeviceArt(url, host));
  },
  // why a page's picture didn't come, for the server's log line
  pictureWhy: (url) => whyMissing(url),
  // the window's own question, a show: a page never rebuilds an index
  trackInfo: (query) => lookupMediaInfo(connectedHost(), query, "show"),
  analysis: (key) => audioAnalysisGet(key),
  // the covers past the streamer's picture, as the window asks them: a radio song's own, and a
  // passing play's when the streamer won't hand it over (its kept copy, its album's, the archive's)
  radioCover: (artist, song) => wantedRadioCover(artist, song),
  recentCover: (key) => passingCover(key, () => deviceManager.snapshot()),
  // a saved address that couldn't be read matches nothing (the server isn't started under one)
  token: async () => (await displayToken()) ?? "",
  pageDir: join(__dirname, "../renderer"),
  log,
  controlFor,
  steer,
  failed: () => {
    state = {
      port: null,
      error: "Second screen stopped. Turn it off and back on to restart it.",
      addressUnreadable: false,
    };
    void pushStatus();
  },
});

// a settings change reaches every open page as it reaches the windows (the theme, the accent,
// the display font, the Lyrics switch)
alsoHearSettings((settings) => displayServer.push({ kind: "settings", settings }));
// and main's own pushes a page may hear (an artist's picture changed), passed on as it reduces them
alsoHearPushes((msg) => displayServer.push(msg));
// the controls' switch or the display's own turned off: nothing is asked about any more (each
// screen hears "off" with the settings, or is let go, and the route refuses from now)
alsoHearSettings((settings) => {
  if (!settings.displayControl || !settings.displayServer.enabled) screenBook.dropAsks();
});

/** The server's own state; the address is added when asked. */
let state: { port: number | null; error: string | null; addressUnreadable: boolean } = {
  port: null,
  error: null,
  addressUnreadable: false,
};

/** Said on the card when the saved address couldn't be read (data/secrets' unreadable). */
const ADDRESS_UNREADABLE = "Couldn't read the saved address. Click New address to make a new one.";
/** Said on the card when the first address couldn't be saved (a full disk, a refused keychain). */
const ADDRESS_NOT_MADE =
  "Couldn't make an address. Turn Second screen off and back on to try again.";

export async function displayStatus(): Promise<DisplayStatus> {
  if (state.port == null)
    return {
      running: false,
      url: null,
      error: state.error,
      addressUnreadable: state.addressUnreadable,
    };
  // the address on the network that holds the streamer, where one does (servers/lanAddress)
  const ip = lanAddress(connectedHost());
  const token = await displayToken();
  const url = ip && token ? `http://${ip}:${state.port}/?t=${encodeURIComponent(token)}` : null;
  return {
    running: true,
    url,
    error: url ? null : "This computer isn't connected to a network.",
    addressUnreadable: false,
  };
}

/** The address Settings was last told. */
let shownUrl: string | null = null;

async function pushStatus(): Promise<DisplayStatus> {
  const status = await displayStatus();
  shownUrl = status.url;
  broadcastDisplayStatus(status);
  return status;
}

/** A streamer connected: the address is worked out again, and Settings hears it when it differs.
 *  Second screen switched on at launch starts before the app connects, so its first address
 *  can't prefer the streamer's network (servers/lanAddress); this one can, as the agents' server's
 *  does (servers/mcpServer streamerConnected). */
export async function displayStreamerConnected(): Promise<void> {
  if (state.port == null) return;
  const status = await displayStatus().catch(() => null);
  if (!status || status.url === shownUrl) return;
  shownUrl = status.url;
  broadcastDisplayStatus(status);
}

const portOk = (p: number): boolean =>
  Number.isInteger(p) && p >= PORT_RANGE[0] && p <= PORT_RANGE[1];

/** Starts, moves or stops the server to match the settings. */
export async function syncDisplay(s: AppSettings = getSettings()): Promise<DisplayStatus> {
  const want = s.displayServer;
  if (!want.enabled) {
    displayServer.stop();
    state = { port: null, error: null, addressUnreadable: false };
    return pushStatus();
  }
  if (!portOk(want.port)) {
    displayServer.stop();
    state = {
      port: null,
      error: `Choose a port from ${PORT_RANGE[0]} to ${PORT_RANGE[1]}.`,
      addressUnreadable: false,
    };
    return pushStatus();
  }
  if (displayServer.running && displayServer.port === want.port) return pushStatus();
  displayServer.stop();
  // the address read (or minted, the first time) before the server starts: one saved that couldn't
  // be read is kept as it is, and the server waits for New address rather than make one unasked;
  // a first one that couldn't be saved (undefined) is said on the card and in the log
  const token = await displayToken().catch((e: unknown) => {
    deviceManager.log("error", "display", `the address couldn't be made (${errorMessage(e)})`);
    return undefined;
  });
  // the read can wait on the keychain (a system prompt), and the switch or the port may have
  // changed meanwhile: what is wanted now is what counts, never the settings this call began with,
  // so a switch turned off during the read leaves nothing serving
  const now = getSettings().displayServer;
  if (!now.enabled || now.port !== want.port) return syncDisplay(getSettings());
  if (token === undefined) {
    state = { port: null, error: ADDRESS_NOT_MADE, addressUnreadable: false };
    return pushStatus();
  }
  if (token == null) {
    state = { port: null, error: ADDRESS_UNREADABLE, addressUnreadable: true };
    return pushStatus();
  }
  if (displayServer.running && displayServer.port === want.port) return pushStatus();
  try {
    await displayServer.start(want.port);
    state = { port: want.port, error: null, addressUnreadable: false };
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    state = {
      port: null,
      error:
        code === "EADDRINUSE"
          ? `Port ${want.port} is in use by another app. Choose another port.`
          : `Couldn't start: ${(e as Error).message}`,
      addressUnreadable: false,
    };
  }
  return pushStatus();
}

/** A new address: every screen on the old one is let go at once, and its reconnect meets the
 *  "open the address" page; keysSetAside when the saved keys couldn't be read and were set aside
 *  to make it (data/secrets renewSecret). */
export async function newDisplayAddress(): Promise<{
  status: DisplayStatus;
  keysSetAside: boolean;
}> {
  const keysSetAside = await newDisplayToken();
  displayServer.closeScreens();
  // and every approval with it
  screenBook.clear();
  // a later version's screens kept in the file go too: they may be approvals
  if (screensCarried.rows.length > 0) {
    screensCarried = { ...screensCarried, rows: [], notes: [] };
    screensFile.set([]);
  }
  return { status: await syncDisplay(), keysSetAside };
}
