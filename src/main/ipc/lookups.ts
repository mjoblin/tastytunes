import { soundsLike } from "../lookups/soundsLike";
import { genresOfCopy, keptGenres, libraryGenres } from "../lookups/groupGenres";
import { trackSound } from "../lookups/audioAnalysis";
import { followersOf, peopleOf, picturesByMbid } from "../lookups/influences";
import { similarArtistsOf } from "../lookups/similarArtists";
import { newReleases, releasesOfArtist } from "../lookups/newReleases";
import { streamingPlacesFor } from "../lookups/streamingLinks";
import type { StreamingSubject } from "@shared/streaming";
import { topSongsOf, withSongCopies } from "../lookups/topSongs";
import { listeningRecord } from "../data/listeningRecord";
import { app, BrowserWindow } from "electron";
import { IPC } from "@shared/ipc";
import type {
  AlbumReleasePick,
  AlbumNotesRef,
  AlbumReleaseRef,
  ArtistChoice,
  ArtistInfo,
  ChosenPicture,
  EmbeddedArtQuery,
  LyricsQuery,
  MediaIndexPools,
  TrackInfoQuery,
  WdRef,
} from "@shared/model";
import {
  libraryArtist,
  NOTES_UNANSWERED,
  RELEASES_BY,
  RELEASES_SPANS,
  TIES_SHOWN,
  type NewReleases,
  type NotesUnanswered,
  type ReleasesBy,
} from "@shared/model";
import { connectedHost, deviceManager } from "../app/runtime";
import { getSettings, newMcpToken, updateSettings } from "../data/persist";
import { encryptsHere, getSecret, hasSecret, secretHint, setSecret } from "../data/secrets";
import { fetchAlbumInfo, fetchAlbumInfoOfGroup } from "../lookups/albumInfo";
import { relatedWithCopies } from "../lookups/albumStanding";
import { artHostTrust, artTrustFor, fetchArtDataUrl } from "../lookups/artFetch";
import {
  choiceKeys,
  isArtistChoice,
  pickPictureFile,
  resolveChoice,
  setChoice,
  takeChoiceBack,
} from "../data/artistChoices";
import {
  creditArtist,
  fetchArtistImages,
  fetchArtistInfo,
  fetchArtistInfoForCredit,
  knownArtistId,
  knownArtistImage,
} from "../lookups/artistInfo";
import {
  checkFanartKey,
  fanartKeySaved,
  fetchFanartExtras,
  fetchFanartPhotos,
  mbidOf,
} from "../lookups/fanart";
import { checkDiscogsToken, forgetDiscogs } from "../lookups/discogs";
import { anyWaiting, letAllGo } from "../lookups/lbWaiting";
import { fetchArtistLogo, forgetArtistLogo } from "../lookups/artistLogo";
import { readKeptArt } from "../lookups/keptArt";
import { isKeptArt } from "@shared/artUrl";
import { keepChoiceCopy } from "../lookups/choiceCopies";
import { fetchCommonsPhotos, fetchWikimediaSizes, wikimediaFile } from "../lookups/commons";
import { artThumbsStats, clearArtThumbs } from "../lookups/artThumbs";
import { coverArtAnswer, coverArtHeld } from "../lookups/coverArt";
import { clearLookupCaches, lookupCacheStats } from "../lookups/diskCache";
import { fetchDiscTracks } from "../lookups/discTracks";
import { embeddedArtFor } from "../lookups/embeddedArt";
import { fetchLyrics } from "../lookups/lyrics";
import { radioByTags, radioSearch, radioTop } from "../lookups/radioBrowser";
import { scrobbler } from "../lookups/scrobbler";
import { fetchTrackInfo } from "../lookups/trackInfo";
import { copyOfRef, matchedGroupOfRef, releaseChooser } from "../lookups/releaseChoices";
import {
  albumSingles,
  artistAlbums,
  keptRows,
  libraryArtistIs,
  libraryKinds,
  singlesQuery,
} from "../lookups/artistAlbums";
import { albumsOfPeople, workedWith } from "../lookups/creditIndex";
import { recordingLineage, withLineCopies } from "../lookups/lineage";
import { songCovers } from "../lookups/covers";
import { memberBands } from "../lookups/memberBands";
import { pictureCredit } from "../lookups/pictureCredit";
import { artistIndex } from "../media/artistIndex";
import * as mediaIndex from "../media/mediaIndex";
import { albumArtElsewhere } from "../media/albumArtElsewhere";
import { setRadioCoverReport, wantedRadioCover } from "../lookups/radioCover";
import { artistByAlbums } from "../lookups/libraryArtist";
import { libraryById } from "../lookups/libraryById";
import { relatedTies } from "../lookups/relatedTies";
import { appearsOn } from "../media/appearsOn";
import { setNotesReport } from "../lookups/lookupReport";
import { demoHost } from "../servers/demoStreamer";
import { handle } from "../app/guard";
import { nameKey } from "@shared/keys";
import { syncDisplay } from "../app/display";
import {
  broadcastArtistPicture,
  broadcastLbEmailNeeded,
  broadcastSettings,
} from "../app/broadcast";
import { reopenHint, type LinerHintId } from "@shared/linerHints";
import { isMbid, mbIdIn } from "@shared/mbid";

/** Internet lookups, each behind its own switch: lyrics, ListenBrainz, artist, album, disc and track context, cover art, radio directories, embedded and fetched pictures, and the lookup caches. (Split out of index.ts's registerIpc in the 0.11.0 sweep.) */

/** The images a window may choose for an artist: the article's, fanart.tv's and Commons'. A
 *  choice of anything else is refused (setArtistChoice). */
async function offeredImages(name: string): Promise<string[]> {
  return [
    ...(await fetchArtistImages(name)),
    ...(await fetchFanartPhotos(name)),
    ...(await fetchCommonsPhotos(name)).map((o) => o.url),
  ];
}

/** An artist's MusicBrainz id as an asker sends it, or null. */
const idOf = (v: unknown): string | null => (isMbid(v) ? v : null);

/** An artist by their MusicBrainz id where the asker has it (a name in credits or a lineup, never a
 *  namesake), else by the credit as written. */
const artistFor = (name: string, mbid: string | null): Promise<ArtistInfo | null | undefined> =>
  mbid ? fetchArtistInfo(name, false, "urgent", mbid) : fetchArtistInfoForCredit(name, false);

/** Their MusicBrainz id: the asker's where it has it, else their notes' match; null without one. */
const artistIdFor = async (name: string, mbid: unknown): Promise<string | null> =>
  idOf(mbid) ?? mbIdIn((await artistFor(name, null))?.musicbrainzUrl, "artist");

export function registerLookupsIpc(): void {
  // each radio cover lookup's outcome in the app's log, so a slow or missing cover says why
  setRadioCoverReport((text) => deviceManager.log("info", "covers", text));
  setNotesReport((text) => deviceManager.log("info", "notes", text));
  // the rows' and cards' artist pictures: never a lookup (MusicBrainz answers one request a
  // second), only what is known; a photo only with the artist lookups on
  handle(IPC.artistPictures, (_e, names: unknown) => {
    const want = Array.isArray(names)
      ? names.filter((n): n is string => typeof n === "string")
      : [];
    const out: Record<string, string | null> = {};
    if (want.length === 0) return out;
    const photos = getSettings().artistInfo;
    const pools = mediaIndex.pools();
    const artists = artistIndex(pools);
    // the picture chosen for them, else the server's real picture, else the photo, else a cover
    // (a server picture that is an album's cover counts as a cover)
    for (const n of want) {
      const e = artists.get(nameKey(n));
      out[n] =
        chosenPicture(n, pools, photos) ??
        e?.own ??
        (photos ? knownArtistImage(n) : null) ??
        e?.cover ??
        null;
    }
    return out;
  });
  // THE CHOSEN PICTURES (0.13.0 round 7; data/artistChoices), every one in one answer: a window
  // holds them (lib/artistPictures), so the artist page draws its choice first and an artist's
  // menu anywhere knows whether to offer the reset; the chooser offers the article's images,
  // the artist's covers and a file. A picture from the web is drawn only with the artist lookups
  // on ("off = no requests, ever") until its copy is kept (0.14.0), so with them off the usual
  // picture shows and the choice waits; a copy, a cover or a file shows either way.
  handle(IPC.artistChoices, () => {
    const photos = getSettings().artistInfo;
    const pools = mediaIndex.pools();
    const artists = artistIndex(pools);
    const out: Record<string, ChosenPicture> = {};
    for (const k of choiceKeys()) {
      // a choice made before its copy was kept gets one, in the background (lookups/choiceCopies)
      void keepChoiceCopy(k, { pools, photos, streamer: connectedHost() });
      const c = chosen(k, pools, photos);
      // a reset brings back the server's own picture first, then the photo (artistPictures)
      if (c) out[k] = { ...c, photoAfter: photos && !artists.get(k)?.own && !!knownArtistImage(k) };
    }
    return out;
  });
  // the article's images with their sizes (0.14.0: each picture's size under it), and the
  // artist's Commons photos the article doesn't show (the same photo is offered once)
  handle(IPC.artistImages, async (_e, name: unknown) => {
    if (typeof name !== "string" || !name.trim() || !getSettings().artistInfo) return [];
    const urls = await fetchArtistImages(name);
    const sizes = await fetchWikimediaSizes(urls);
    return urls.map((url) => {
      const s = sizes.get(wikimediaFile(url));
      return {
        url,
        thumb: null,
        width: s?.width ?? null,
        height: s?.height ?? null,
        page: s?.page ?? null,
      };
    });
  });
  handle(IPC.artistCommons, async (_e, name: unknown) => {
    if (typeof name !== "string" || !name.trim() || !getSettings().artistInfo) return [];
    const shown = new Set((await fetchArtistImages(name)).map(wikimediaFile));
    return (await fetchCommonsPhotos(name)).filter((o) => !shown.has(wikimediaFile(o.url)));
  });
  handle(IPC.pickArtistPictureFile, (e) =>
    pickPictureFile(BrowserWindow.fromWebContents(e.sender)),
  );
  /** An artist's choice changed, said to every window and screen. */
  const drawChoice = (name: string): void => {
    broadcastArtistPicture(name);
    // the copy it draws from, kept in the background: the address draws until it is there, and
    // every window and screen hears again once it is (its address changes)
    void keepChoiceCopy(name, {
      pools: mediaIndex.pools(),
      photos: getSettings().artistInfo,
      streamer: connectedHost(),
    }).then((kept) => {
      if (kept) broadcastArtistPicture(name);
    });
  };
  // a window chooses what the app offered: one of the article's images, an album's cover (found
  // again by its album later: resolveChoice), or a file the app copied in; false when it was not
  // one of those
  handle(IPC.setArtistChoice, async (_e, name: unknown, choice: unknown) => {
    if (typeof name !== "string" || !name.trim() || name.length > 500) return false;
    if (choice === null) {
      setChoice(name, null);
      drawChoice(name);
      return true;
    }
    if (!isArtistChoice(choice)) return false;
    if (choice.kind === "image") {
      if (!getSettings().artistInfo) return false;
      if (!(await offeredImages(name)).includes(choice.url)) return false;
    }
    setChoice(name, choice);
    drawChoice(name);
    return true;
  });
  handle(IPC.takeArtistChoiceBack, (_e, name: unknown) => {
    if (typeof name !== "string" || !takeChoiceBack(name)) return false;
    drawChoice(name);
    return true;
  });
  // the artist page's facts line: the lens's counts, from the ready indexes
  handle(IPC.artistFacts, (_e, name: unknown) => {
    if (typeof name !== "string") return null;
    const e = artistIndex(mediaIndex.pools()).get(nameKey(name));
    return e ? { albums: e.albums, tracks: e.tracks } : null;
  });
  // Belt-and-braces gate: the renderer only asks while the setting is on, but
  // "off = no requests, ever" should hold even if a stale renderer asks.
  handle(IPC.fetchLyrics, (_e, q: LyricsQuery, force?: boolean) =>
    getSettings().lyrics ? fetchLyrics(q, !!force) : null,
  );
  handle(IPC.lbValidate, () => scrobbler.validateToken());
  handle(IPC.lbEmailNeeded, () => scrobbler.emailNeeded());
  scrobbler.onEmailNeeded(broadcastLbEmailNeeded);
  // THE SECRETS STORE (0.13.0 round 10): a window learns only whether a token is saved and how it
  // ends; the MCP token itself goes to a window only for a Copy the person pressed
  handle(IPC.secretsStatus, async () => ({
    encrypted: await encryptsHere(),
    lbToken: await secretHint("lbToken"),
    mcpToken: await secretHint("mcpToken"),
    fanartKey: await secretHint("fanartKey"),
    discogsToken: await secretHint("discogsToken"),
  }));
  // whether the two Liner Notes keys are saved, and nothing else of them: a second screen asks
  // it too (shared/pageReads), for the hints that ask for one
  handle(IPC.keysSaved, () => ({
    fanartKey: hasSecret("fanartKey"),
    discogsToken: hasSecret("discogsToken"),
  }));
  // a personal fanart.tv key (0.13.0 round 11): checked with fanart.tv before it is kept; a key
  // it refuses is not kept, one it could not be asked about is (checked again in use)
  handle(IPC.setFanartKey, async (_e, key: unknown) => {
    if (key === null) {
      await setSecret("fanartKey", null);
      // its Liner Notes hint back, if it was put away (shared/linerHints)
      reopenLinerHint("fanart");
      return "removed";
    }
    if (typeof key !== "string" || !key.trim()) return "refused";
    const verdict = await checkFanartKey(key.trim());
    if (verdict !== "refused") await setSecret("fanartKey", key.trim());
    return verdict;
  });
  // a personal Discogs token (0.18.0), the same way: checked with Discogs before it is kept; its
  // answers are forgotten with it
  handle(IPC.setDiscogsToken, async (_e, token: unknown) => {
    forgetDiscogs();
    if (token === null) {
      await setSecret("discogsToken", null);
      reopenLinerHint("discogs");
      return "removed";
    }
    if (typeof token !== "string" || !token.trim()) return "refused";
    const verdict = await checkDiscogsToken(token.trim());
    if (verdict !== "refused") await setSecret("discogsToken", token.trim());
    return verdict;
  });
  handle(IPC.artistFanart, (_e, name: unknown) =>
    typeof name === "string" && name.trim() && getSettings().artistInfo
      ? fetchFanartPhotos(name)
      : [],
  );
  // the logo above the name: asked only from a page someone has open, never the background pass
  handle(IPC.artistLogo, async (_e, name: unknown, mbid?: unknown) => {
    if (typeof name !== "string" || !name.trim() || !getSettings().artistInfo) return null;
    const id = idOf(mbid);
    const info = await artistFor(name, id);
    // an artist by their id keeps their logo apart from the name's
    return info
      ? fetchArtistLogo(id ? `${name} ${id}` : name, info, artHostTrust(connectedHost()))
      : null;
  });
  // a ListenBrainz token checked with ListenBrainz before it is kept, as a fanart.tv key is
  handle(IPC.setLbToken, async (_e, token: unknown) => {
    if (token === null) {
      await setSecret("lbToken", null);
      letAllGo();
      scrobbler.forgetEmailNeeded();
      return { verdict: "removed", userName: null };
    }
    if (typeof token !== "string" || !token.trim()) return { verdict: "refused", userName: null };
    const got = await scrobbler.validateToken(token.trim());
    if (got && !got.valid) return { verdict: "refused", userName: null };
    // what still waits to be sent is the last account's: another's never gets it
    const last = got && anyWaiting() ? await scrobbler.validateToken() : null;
    if (last?.valid && last.userName !== got?.userName) letAllGo();
    await setSecret("lbToken", token.trim());
    // another account's, perhaps: its first listen says
    scrobbler.forgetEmailNeeded();
    return got
      ? { verdict: "works", userName: got.userName }
      : { verdict: "unreachable", userName: null };
  });
  handle(IPC.mcpTokenReveal, async () => (await getSecret("mcpToken")) ?? "");
  handle(IPC.mcpTokenNew, async () => {
    const keysSetAside = await newMcpToken();
    // the second screen's address is in the same file: whether it was set aside or read again by
    // this New token, its card hears the file as it now stands (a sync with nothing new does nothing)
    void syncDisplay();
    return { keysSetAside };
  });
  handle(IPC.fetchArtistInfo, (_e, artist: string, force?: boolean, mbid?: unknown) => {
    // Refresh details asks for everything again, the logo with it
    if (force && typeof artist === "string") forgetArtistLogo(artist);
    if (!getSettings().artistInfo) return null;
    const id = idOf(mbid);
    return told(
      id
        ? fetchArtistInfo(artist, !!force, "urgent", id)
        : fetchArtistInfoForCredit(artist, !!force),
    );
  });
  // a matched copy's album is read by its release group (lookups/albumInfo fetchAlbumInfoOfGroup),
  // and so is one the library doesn't have, by the group its page holds; the rest by their names:
  // the ref says which copy, or which group, the asker shows
  handle(
    IPC.fetchAlbumInfo,
    (_e, artist: string, album: string, force?: boolean, ref?: AlbumNotesRef) => {
      if (!getSettings().artistInfo) return null;
      const held = isRecord(ref) && "group" in ref ? idOf(ref.group) : null;
      const group = held ?? (isReleaseRef(ref) ? matchedGroupOfRef(ref) : null);
      return told(
        (group
          ? fetchAlbumInfoOfGroup(group, !!force)
          : fetchAlbumInfo(artist, album, !!force, true)
        ).then(
          (info) =>
            info && relatedWithCopies(info, mediaIndex.pools(), getSettings().albumArtLookup),
        ),
      );
    },
  );
  // a disc's track names ride the same switch as the other MusicBrainz lookups: off, the
  // Queue screen's disc view names tracks by number. The demo streamer's disc is fictional,
  // so while the demo is the streamer it answers for its own release
  handle(
    IPC.fetchDiscTracks,
    (_e, releaseId: string, count: number | null, secs: number | null) => {
      if (!getSettings().artistInfo) return null;
      const demo = demoHost();
      const conn = deviceManager.connectionNow;
      const fromDemo = demo != null && conn.phase === "connected" && conn.host === demo;
      return fetchDiscTracks(releaseId, count, secs, fromDemo ? `http://${demo}` : undefined);
    },
  );
  handle(IPC.fetchTrackInfo, (_e, query: TrackInfoQuery, force?: boolean) =>
    getSettings().artistInfo &&
    typeof query?.artist === "string" &&
    typeof query?.title === "string"
      ? told(fetchTrackInfo(query, !!force, connectedHost()))
      : null,
  );
  // CHOOSING AN ALBUM COPY'S RELEASE (0.18.0, Liner Notes step 1, lookups/releaseChoices): a
  // ref and a pick from the window are checked for shape here; with Liner notes off nothing is
  // asked and nothing kept
  const chooser = releaseChooser(() => {
    const host = connectedHost();
    return host && host !== demoHost() ? host : null;
  });
  handle(IPC.albumRelease, (_e, ref: AlbumReleaseRef) =>
    getSettings().artistInfo && isReleaseRef(ref) ? chooser.state(ref) : null,
  );
  handle(IPC.albumReleaseChoices, (_e, ref: AlbumReleaseRef, fresh?: boolean) =>
    getSettings().artistInfo && isReleaseRef(ref) ? chooser.choices(ref, fresh === true) : null,
  );
  handle(IPC.albumRecord, (_e, ref: AlbumReleaseRef) =>
    getSettings().artistInfo && isReleaseRef(ref)
      ? chooser.record(ref, getSettings().albumArtLookup)
      : null,
  );
  handle(IPC.albumPlaces, (_e, ref: AlbumReleaseRef) =>
    getSettings().artistInfo && isReleaseRef(ref) ? chooser.places(ref) : null,
  );
  // THE SINGLES FROM AN ALBUM (0.18.0, lookups/artistAlbums): the copy's album artist's singles,
  // asked once an artist and kept, matched to its tracks; a compilation asks nothing
  handle(IPC.albumSingles, async (_e, ref: AlbumReleaseRef) => {
    if (!getSettings().artistInfo || !isReleaseRef(ref)) return null;
    const c = copyOfRef(ref, mediaIndex.pools());
    const artist = c?.album.artist?.trim();
    const query = c ? singlesQuery(c) : null;
    if (!c || !artist || !query) return null;
    return told(albumSingles(artist, query, { artistUrl: linkByName }));
  });
  handle(IPC.albumVersions, (_e, ref: AlbumReleaseRef) =>
    getSettings().artistInfo && isReleaseRef(ref) ? chooser.versions(ref) : null,
  );
  // AN ALBUM THE LIBRARY DOESN'T HAVE (0.18.0, Liner Notes): its versions and tracks by its
  // MusicBrainz release group, asked when its page is opened; nothing with Liner notes off
  handle(IPC.albumOfGroup, (_e, group: unknown) =>
    getSettings().artistInfo && isMbid(group)
      ? told(chooser.ofGroup(group, getSettings().albumArtLookup))
      : null,
  );
  // OPEN IN A STREAMING SERVICE (0.20.0, lookups/streamingLinks): its links asked when the menu is
  // opened, by the country this computer is set to; with Liner notes off, the searches alone
  handle(IPC.streamingPlaces, (_e, subject: StreamingSubject) =>
    streamingPlacesFor(subject, app.getLocaleCountryCode() || null, getSettings().artistInfo),
  );
  // INFLUENCES AND FOLLOWERS (0.18.0, lookups/influences): their entry's influences, and who names
  // them, asked once an artist and kept, each marked when the library has them
  handle(IPC.artistInfluences, async (_e, name: unknown, mbid?: unknown) => {
    if (typeof name !== "string" || !name.trim() || !getSettings().artistInfo) return null;
    const info = await artistFor(name, idOf(mbid));
    const qid = info?.wikidata;
    if (!qid) return null;
    const followers = (await followersOf(qid)) ?? [];
    // each list the library's first, the ones it shows given their MusicBrainz id and a picture
    // (one query of Wikidata for both lists), then each one's place in the library settled by
    // that id where it has one (relatedTies)
    const named = (refs: readonly WdRef[]) =>
      refs.flatMap((r) =>
        r.name ? [{ name: r.name, qid: r.id, mbid: null as string | null }] : [],
      );
    const influences = ties(named(info.wikidataFacts?.influences ?? []));
    const following = ties(named(followers));
    const shown = [...influences.slice(0, TIES_SHOWN), ...following.slice(0, TIES_SHOWN)];
    const who = await peopleOf(shown.map((t) => t.qid));
    const dressed = (list: typeof influences) =>
      ties(list.map((t) => (who.has(t.qid) ? { ...t, ...who.get(t.qid) } : t)));
    return { influences: dressed(influences), followers: dressed(following) };
  });
  // WHO A SHARED CREDIT'S ARTIST IS (0.18.0-rc.4, lookups/artistInfo creditArtist): the Artist
  // tab's artist for a track several names are credited on; nothing asked with Liner notes off
  handle(IPC.creditArtist, async (_e, credit: unknown, album?: unknown) => {
    if (typeof credit !== "string" || !credit.trim() || !getSettings().artistInfo) return null;
    return (await creditArtist(credit, typeof album === "string" ? album : null)) ?? null;
  });
  // WHO THEIR LISTENERS ALSO PLAY (0.18.0, lookups/similarArtists): ListenBrainz by the artist's
  // MusicBrainz id (the asker's where it has it, else their notes' match), the library's first,
  // the shown ones given a picture from Wikidata, one query for them all
  handle(IPC.similarArtists, async (_e, name: unknown, mbid?: unknown) => {
    if (typeof name !== "string" || !name.trim() || !getSettings().artistInfo) return null;
    const id = await artistIdFor(name, mbid);
    if (!id) return null;
    const similar = await similarArtistsOf(id);
    if (!similar) return null;
    return pictured(similar);
  });
  // THEIR MOST-PLAYED SONGS (0.20.0, lookups/topSongs): ListenBrainz's count of everyone's plays, by
  // the artist's MusicBrainz id and with the listener's token; nothing is asked without one saved
  handle(IPC.artistTopSongs, async (_e, name: unknown, mbid?: unknown) => {
    if (typeof name !== "string" || !name.trim() || !getSettings().artistInfo) return null;
    const token = hasSecret("lbToken") ? await getSecret("lbToken") : null;
    const id = token ? await artistIdFor(name, mbid) : null;
    if (!id || !token) return null;
    const songs = await topSongsOf(id, token);
    return songs && withSongCopies(songs, name, mediaIndex.pools());
  });
  // THEIR OWN NEW RELEASES (0.20.0, lookups/newReleases): read from the Library's lists, so nothing
  // is asked about them; behind the same switch
  handle(IPC.artistReleases, async (_e, name: unknown, mbid?: unknown) => {
    const s = getSettings();
    if (typeof name !== "string" || !name.trim() || !s.artistInfo || !s.newReleases) return null;
    const theirs = await releasesOfArtist(name, await artistIdFor(name, mbid), {
      pools: () => mediaIndex.pools(),
      nameOf: libraryById(mediaIndex.pools()),
      covers: s.albumArtLookup,
    });
    return theirs ?? null;
  });
  // NEW RELEASES (0.19.0, lookups/newReleases): the Library's, each choice of artists; and the
  // popular ones by a name of their own, the one a second screen not yet allowed may ask
  handle(IPC.newReleases, (_e, by: unknown, span?: unknown) =>
    askReleases(RELEASES_BY.find((b) => b === by) ?? null, span),
  );
  handle(IPC.popularReleases, (_e, span?: unknown) => askReleases("popular", span));
  // THE BANDS AROUND THEM (0.19.0, lookups/memberBands): the others a band's members are or were
  // in, or a person's own, by the memberships MusicBrainz lists
  handle(IPC.memberBands, async (_e, name: unknown, mbid?: unknown) => {
    if (typeof name !== "string" || !name.trim() || !getSettings().artistInfo) return null;
    const info = await artistFor(name, idOf(mbid));
    if (info === undefined) return NOTES_UNANSWERED;
    const id = idOf(mbid) ?? mbIdIn(info?.musicbrainzUrl, "artist");
    const facts = info?.musicbrainzFacts;
    if (!id || !facts?.kind) return null;
    const found = await memberBands(id, facts);
    if (!found) return NOTES_UNANSWERED;
    // every one with its picture: one member's bands can all be past the first a section shows
    const bands = await pictured(found.bands, found.bands.length);
    return { kind: facts.kind, bands, ...(found.incomplete && { incomplete: true }) };
  });
  // SOUNDS LIKE, IN YOUR LIBRARY (0.18.0, lookups/soundsLike): the analysis store's summaries and
  // the albums' kept genres (lookups/groupGenres), asking nothing as it is read
  handle(IPC.soundsLike, (_e, ref: AlbumReleaseRef) => {
    if (!isReleaseRef(ref)) return null;
    const c = copyOfRef(ref, mediaIndex.pools());
    const kept = keptGenres();
    return c
      ? soundsLike(c.key, mediaIndex.pools(), trackSound, (copy) => genresOfCopy(copy, kept))
      : null;
  });
  // THE LIBRARY'S GENRES (0.20.0, lookups/groupGenres): the same kept genres, for the Library's
  // Genre picker and the genres in Liner Notes
  handle(IPC.libraryGenres, () =>
    getSettings().artistInfo ? libraryGenres(mediaIndex.pools()) : {},
  );
  handle(IPC.albumCredits, (_e, ref: AlbumReleaseRef) =>
    getSettings().artistInfo && isReleaseRef(ref) ? chooser.credits(ref) : null,
  );
  handle(IPC.discogsPressing, (_e, ref: AlbumReleaseRef) =>
    getSettings().artistInfo && isReleaseRef(ref) ? chooser.pressing(ref) : null,
  );
  // AN ARTIST'S ALBUMS (0.18.0, Liner Notes step 4, lookups/artistAlbums): asked by the artist's
  // own MusicBrainz id, from their notes' answer, when someone looks; nothing with Liner notes off
  handle(IPC.artistAlbums, async (_e, name: unknown, mbid?: unknown) => {
    if (typeof name !== "string" || !name.trim() || !getSettings().artistInfo) return null;
    const id = idOf(mbid);
    return told(
      artistAlbums(name, {
        // by their id where the asker has it, never the name's best match
        artistUrl: id ? () => Promise.resolve(`https://musicbrainz.org/artist/${id}`) : linkByName,
        pools: () => mediaIndex.pools(),
        covers: getSettings().albumArtLookup,
      }),
    );
  });
  // WHETHER THE LIBRARY'S ARTIST OF A NAME IS A PERSON HELD BY ID (0.18.0-rc.4, lookups/artistAlbums
  // libraryArtistIs): a namesake's library albums, connections and plays are not shown under them
  handle(IPC.libraryArtistIs, async (_e, name: unknown, mbid: unknown) => {
    const id = idOf(mbid);
    if (typeof name !== "string" || !name.trim() || !id || !getSettings().artistInfo) return null;
    // the library's own matched albums say so first, asking no one: their albums show at once
    if (artistByAlbums(libraryName(name) ?? name)?.id === id) return "theirs";
    return libraryArtistIs(name, id, { pools: () => mediaIndex.pools() });
  });
  // WHAT KIND THEIR ALBUMS ARE (0.20.0, the Library's artist page, lookups/artistAlbums
  // libraryKinds): from what is kept, asking nothing
  handle(IPC.albumKinds, (_e, name: unknown, copies: unknown) => {
    if (typeof name !== "string" || !Array.isArray(copies) || !getSettings().artistInfo) return {};
    const keys = new Set(copies.filter((k): k is string => typeof k === "string"));
    const id = knownArtistId(name);
    return libraryKinds(keys, mediaIndex.pools(), id ? keptRows(id) : []);
  });
  // WHO ELSE THEY'VE WORKED WITH (0.18.0, Liner Notes step 4, lookups/creditIndex): read from the
  // library's matched albums' kept answers, asking nothing
  handle(IPC.artistWorkedWith, (_e, name: unknown) =>
    typeof name === "string" && name.trim() && getSettings().artistInfo
      ? workedWith(name, mediaIndex.pools())
      : null,
  );
  // WHAT OF THEIRS IS ON OTHERS' ALBUMS (0.20.0, media/appearsOn): the library's own, asking nothing
  handle(IPC.artistAppearsOn, (_e, name: unknown) =>
    typeof name === "string" && name.trim() ? appearsOn(name, mediaIndex.pools()) : [],
  );
  handle(IPC.albumsOfPeople, (_e, people: unknown) =>
    Array.isArray(people) && getSettings().artistInfo
      ? albumsOfPeople(
          people
            .flatMap((p: unknown) => {
              const { name, id } = (p ?? {}) as { name?: unknown; id?: unknown };
              return typeof name === "string"
                ? [{ name, id: typeof id === "string" ? id : null }]
                : [];
            })
            .slice(0, 40),
          mediaIndex.pools(),
        )
      : null,
  );
  // A RECORDING'S LINEAGE (0.18.0, Liner Notes step 4, lookups/lineage): one request by its id
  handle(IPC.trackLineage, async (_e, recording: unknown) => {
    if (typeof recording !== "string" || !getSettings().artistInfo) return null;
    const lines = await recordingLineage(recording);
    return lines && withLineCopies(lines, mediaIndex.pools());
  });
  // WHO COVERED A SONG (0.19.0, lookups/covers): by the recording showing, its song's others
  handle(IPC.songCovers, async (_e, recording: unknown) => {
    if (typeof recording !== "string" || !getSettings().artistInfo) return null;
    const covers = await songCovers(recording);
    return covers && pictured(covers);
  });
  // A PICTURE'S CREDIT (0.18.0, Liner Notes step 5, lookups/pictureCredit): for a photo the
  // Gallery shows large
  handle(IPC.pictureCredit, (_e, url: unknown) =>
    typeof url === "string" && getSettings().artistInfo ? pictureCredit(url) : null,
  );
  // WHAT A FANART.TV KEY ADDS (0.18.0, step 6): an artist's backdrop, and a copy's disc art by its
  // matched release group, from the artist's answer the photos and logos come in
  handle(IPC.artistBackdrop, async (_e, name: unknown, id?: unknown) => {
    if (typeof name !== "string" || !name.trim() || !getSettings().artistInfo) return null;
    if (!(await fanartKeySaved())) return null;
    const mbid = idOf(id) ?? mbidOf((await fetchArtistInfoForCredit(name, false))?.musicbrainzUrl);
    return mbid ? ((await fetchFanartExtras(mbid))?.backdrops[0] ?? null) : null;
  });
  handle(IPC.albumDiscArt, async (_e, ref: AlbumReleaseRef) => {
    if (!getSettings().artistInfo || !isReleaseRef(ref) || !(await fanartKeySaved())) return null;
    const c = copyOfRef(ref, mediaIndex.pools());
    const group = matchedGroupOfRef(ref);
    const artist = c?.album.artist?.trim();
    if (!group || !artist) return null;
    const mbid = mbidOf((await fetchArtistInfoForCredit(artist, false))?.musicbrainzUrl);
    return mbid ? ((await fetchFanartExtras(mbid))?.discs[group]?.[0] ?? null) : null;
  });
  handle(IPC.chooseAlbumRelease, (_e, ref: AlbumReleaseRef, pick: AlbumReleasePick) => {
    if (!getSettings().artistInfo)
      return {
        ok: false,
        why: "Turn on Liner notes in Settings › Connections to choose a release.",
      };
    if (!isReleaseRef(ref) || !isReleasePick(pick))
      return { ok: false, why: "Couldn't keep the choice." };
    return chooser.pick(ref, pick);
  });
  // an album's cover when its own is missing or failed: the same album in another library first
  // (never on the streamer's own address, re-minted on every wake; no request leaves the
  // network), then the Cover Art Archive with the lookups on
  const albumArt = (
    artist: unknown,
    album: unknown,
    failed: unknown,
    archive: (artist: string, album: string) => ReturnType<typeof coverArtAnswer>,
  ): ReturnType<typeof coverArtAnswer> => {
    if (typeof artist !== "string" || typeof album !== "string") return Promise.resolve(null);
    const elsewhere = albumArtElsewhere(
      mediaIndex.pools(),
      artist,
      album,
      connectedHost(),
      typeof failed === "string" ? failed : null,
    );
    if (elsewhere) return Promise.resolve(elsewhere);
    return getSettings().albumArtLookup ? archive(artist, album) : Promise.resolve(null);
  };
  handle(IPC.albumArt, (_e, artist, album, failed) =>
    albumArt(artist, album, failed, coverArtAnswer),
  );
  // the same without asking the archive, for a grid that has its covers looked up in turn: one in
  // another library, or looked up before, never waits behind one that isn't
  handle(IPC.albumArtHeld, (_e, artist, album, failed) =>
    albumArt(artist, album, failed, (a, b) => Promise.resolve(coverArtHeld(a, b))),
  );
  // a radio song's own cover: asked only with the lookups on (the Missing album art switch) and
  // covers on radio wanted (Song covers on radio); either off, the station's logo stays
  handle(IPC.radioCover, (_e, artist: string, song: string) =>
    typeof artist === "string" && typeof song === "string" ? wantedRadioCover(artist, song) : null,
  );
  handle(IPC.lookupCacheStats, () => lookupCacheStats());
  handle(IPC.clearLookupCaches, () => clearLookupCaches());
  handle(IPC.artThumbsStats, () => artThumbsStats());
  handle(IPC.clearArtThumbs, () => clearArtThumbs());
  handle(IPC.radioSearch, (_e, query: string) => radioSearch(query));
  handle(IPC.radioTop, () => radioTop());
  handle(IPC.radioByTags, (_e, tags: string[]) => radioByTags(tags));
  handle(IPC.embeddedArt, (_e, query: EmbeddedArtQuery) => embeddedArtFor(connectedHost(), query));
  handle(IPC.fetchArt, async (_e, url: string) => {
    // a picture the app keeps (a logo's larger copy, for the Gallery) from its folder, never the web
    if (typeof url === "string" && isKeptArt(url)) {
      const got = await readKeptArt(url);
      return got ? { dataUrl: `data:${got.type};base64,${got.bytes.toString("base64")}` } : null;
    }
    // a private address only for the streamer or a media server the app knows, waiting for the
    // server listing in flight (lookups/artFetch artTrustFor)
    try {
      return await fetchArtDataUrl(url, await artTrustFor(url, connectedHost));
    } catch {
      return null;
    }
  });
}

/** An artist's chosen picture as resolveChoice finds it, a picture from the web only with the
 *  lookups on or its copy kept (drawn from the copy, it asks nothing); null with no choice (or
 *  one waiting for the lookups). */
function chosen(
  name: string,
  pools: MediaIndexPools[],
  photos: boolean,
): { kind: ArtistChoice["kind"]; url: string; offered: string } | null {
  const c = resolveChoice(name, pools);
  return c && (c.kind !== "image" || photos || c.url !== c.offered) ? c : null;
}

const chosenPicture = (name: string, pools: MediaIndexPools[], photos: boolean): string | null =>
  chosen(name, pools, photos)?.url ?? null;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A chooser ref from the window: a library album by its server and id, or the playing track. */
function isReleaseRef(v: unknown): v is AlbumReleaseRef {
  if (!isRecord(v)) return false;
  if (isRecord(v.album))
    return (
      typeof v.album.serverUdn === "string" &&
      typeof v.album.id === "string" &&
      [v.album.title, v.album.artist, v.album.year].every((x) => x == null || typeof x === "string")
    );
  if (isRecord(v.playing))
    return (
      typeof v.playing.artist === "string" &&
      typeof v.playing.title === "string" &&
      (v.playing.album === null || typeof v.playing.album === "string") &&
      (v.playing.duration === null || typeof v.playing.duration === "number") &&
      (v.playing.facts === undefined || isRecord(v.playing.facts))
    );
  return false;
}

/** A pick from the window: a release's id or link, none, or matching again. */
function isReleasePick(v: unknown): v is AlbumReleasePick {
  return (
    isRecord(v) &&
    ((typeof v.release === "string" && v.release.length <= 200) ||
      v.none === true ||
      v.again === true)
  );
}

/** A key or token removed brings back its Liner Notes hint, if it was put away (shared/linerHints). */
function reopenLinerHint(id: LinerHintId): void {
  const hidden = getSettings().linerHintsHidden;
  if (!hidden?.includes(id)) return;
  broadcastSettings(updateSettings({ linerHintsHidden: reopenHint(hidden, id) }));
}

/** The new releases by the artists asked for, null with their switch off. The plays are read only
 *  while the listening record is kept and shown, as every surface that reads it. */
function askReleases(
  by: ReleasesBy | null,
  span: unknown,
): Promise<NewReleases | NotesUnanswered | null> | null {
  const s = getSettings();
  if (!s.newReleases) return null;
  return told(
    newReleases(by, {
      events: async () =>
        s.listeningRecord && s.showListeningHistory ? (await listeningRecord.readAll()).events : [],
      pools: () => mediaIndex.pools(),
      knownId: (name) => knownArtistId(libraryName(name) ?? name),
      nameOf: libraryById(mediaIndex.pools()),
      covers: s.albumArtLookup,
      span: RELEASES_SPANS.find((x) => x === span),
    }),
  );
}

/** The library's own name for an artist another service names, null with nothing of theirs in it
 *  (the related artists' marks, and what is known by that name). */
const libraryName = (name: string): string | null =>
  libraryArtist(mediaIndex.pools(), name)?.name ?? null;

/** Related artists against the library as it stands, by name and by MusicBrainz id. */
const ties = <T extends { name: string; mbid?: string | null }>(list: readonly T[]) =>
  relatedTies(list, libraryName, libraryById(mediaIndex.pools()));

/** Related artists known by their MusicBrainz ids, as the cards show them: the library's first, the
 *  ones a section opens to given a picture (Wikidata asked fifty at a time). */
async function pictured<T extends { name: string; mbid: string }>(
  list: readonly T[],
  shown = TIES_SHOWN,
): Promise<Array<T & { inLibrary: boolean; image?: string | null }>> {
  const ordered = ties(list);
  const pictures = await picturesByMbid(ordered.slice(0, shown).map((t) => t.mbid));
  return ordered.map((t) => (pictures.has(t.mbid) ? { ...t, image: pictures.get(t.mbid) } : t));
}

/** The MusicBrainz link of the artist a credit names, from their notes: null for one it doesn't
 *  know, undefined when it didn't answer. */
async function linkByName(name: string): Promise<string | null | undefined> {
  const info = await fetchArtistInfoForCredit(name, false);
  return info === undefined ? undefined : (info?.musicbrainzUrl ?? null);
}

/** A lookup's answer as the window and a second screen are told it: a search MusicBrainz
 *  never answered (undefined among main's lookups) said as such, never as nothing on record, so
 *  the view can say so and ask again (renderer components/notes/useNotes). */
const told = <T>(asked: Promise<T | null | undefined>): Promise<T | NotesUnanswered | null> =>
  asked.then((v) => (v === undefined ? NOTES_UNANSWERED : v));
