import { join } from "node:path";
import { app } from "electron";
import { genreReader, type GenreReader } from "@shared/genreReader";
import type { LibraryGenres } from "@shared/genres";
import { isRecord } from "@shared/guards";
import type { AlbumCopy, MediaIndexPools } from "@shared/model";
import type { MatchCopy } from "../data/albumMatches";
import { jsonFileStore } from "../data/jsonStore";
import { getSettings } from "../data/persist";
import { genresOf } from "./albumInfo";
import { MB, mbFetch, type Fetched } from "./mb";
import { matchedGroupOf } from "./releaseAnswers";

/**
 * AN ALBUM'S GENRES, FOR EVERY ALBUM (0.18.0, for Sounds like, in your library): MusicBrainz's
 * curated genres of the release group each library album is matched to ("pop rock", "heavy metal",
 * never the free tags), else its first artist's, asked once each on the MusicBrainz gate's
 * background lane by a quiet pass after the match pass (lookups/albumMatchPass), and kept in one
 * small file beside the settings. An album's own tags were too coarse to tell two albums' music
 * apart (a pop-rock record and a heavy-metal one both "Rock"); the measured sound alone found
 * albums mastered alike. Everything that says a library album's genres reads them too, beside its
 * files' own tags (0.20.0, libraryGenres and shared/genres).
 */

/** What is kept: each release group's genres and its first artist; each artist's genres. An
 *  empty list is an answer (none curated), absent is not yet asked. */
export interface KeptGenres {
  groups: Record<string, { genres: string[]; artist: string | null }>;
  artists: Record<string, string[]>;
}

const strings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");

const file = jsonFileStore<KeptGenres>({
  pathOf: () => join(app.getPath("userData"), "album-genres.json"),
  scope: "album genres",
  load: (parsed, setAside) => {
    const out: KeptGenres = { groups: {}, artists: {} };
    if (!isRecord(parsed)) return out;
    if (isRecord(parsed.groups))
      for (const [id, g] of Object.entries(parsed.groups)) {
        if (isRecord(g) && strings(g.genres) && (g.artist === null || typeof g.artist === "string"))
          out.groups[id] = { genres: g.genres, artist: g.artist };
        else setAside.push(`group ${id}`);
      }
    if (isRecord(parsed.artists))
      for (const [id, a] of Object.entries(parsed.artists)) {
        if (strings(a)) out.artists[id] = a;
        else setAside.push(`artist ${id}`);
      }
    return out;
  },
});

export const keptGenres = (): KeptGenres => file.get();

/** A release group's genres as kept: its own, else its artist's; [] when neither has any, null
 *  while either is still to be asked. */
export function genresOfGroup(group: string, kept: KeptGenres = keptGenres()): string[] | null {
  const g = kept.groups[group];
  if (!g) return null;
  if (g.genres.length > 0) return g.genres;
  if (!g.artist) return [];
  return kept.artists[g.artist] ?? null;
}

/** A library copy's genres as kept: those of the release group it is matched to; null with no match,
 *  or while they are still to be asked. */
export function genresOfCopy(copy: MatchCopy, kept: KeptGenres = keptGenres()): string[] | null {
  const group = matchedGroupOf(copy);
  return group ? genresOfGroup(group, kept) : null;
}

/** Every album's that has any, by its copy's key. */
export function libraryGenres(
  pools: ReadonlyArray<Pick<MediaIndexPools, "albums">>,
  genresOf: (copy: AlbumCopy) => string[] | null = (copy) => genresOfCopy(copy),
): LibraryGenres {
  const out: Record<string, string[]> = {};
  for (const { albums } of pools)
    for (const { copy } of albums) {
      const genres = copy ? genresOf(copy) : null;
      if (copy && genres?.length) out[copy.key] = genres;
    }
  return out;
}

/** What is known of these libraries' albums now: nothing with Liner notes off. */
export const libraryGenresNow = (
  pools: ReadonlyArray<Pick<MediaIndexPools, "albums">>,
): LibraryGenres => (getSettings().artistInfo ? libraryGenres(pools) : {});

/** Their genres by the one rule (shared/genres), for what main answers itself: Info, the agents'
 *  tools, the exports. */
export const genresIn = (
  pools: ReadonlyArray<Pick<MediaIndexPools, "udn" | "albums">>,
): GenreReader => genreReader(pools, libraryGenresNow(pools));

/**
 * What one release group's asks add to the kept genres: its own genres and its first artist (one
 * request), and that artist's genres when the group has none and they aren't kept (a second).
 * null when MusicBrainz didn't answer, so a later pass asks again.
 */
export async function askGroupGenres(
  group: string,
  kept: KeptGenres,
  ask: (url: string) => Promise<Fetched>,
): Promise<KeptGenres | null> {
  const got = await ask(
    `${MB}/ws/2/release-group/${encodeURIComponent(group)}?inc=genres+artist-credits&fmt=json`,
  );
  if (got.kind === "error") return null;
  const body = got.kind === "ok" && isRecord(got.body) ? got.body : {};
  const own = genresOf(body);
  const credit = (body as { "artist-credit"?: Array<{ artist?: { id?: unknown } }> })[
    "artist-credit"
  ];
  const artist = typeof credit?.[0]?.artist?.id === "string" ? credit[0].artist.id : null;
  const add: KeptGenres = { groups: { [group]: { genres: own, artist } }, artists: {} };
  if (own.length === 0 && artist && kept.artists[artist] === undefined) {
    const a = await ask(`${MB}/ws/2/artist/${encodeURIComponent(artist)}?inc=genres&fmt=json`);
    if (a.kind === "error") return null;
    add.artists[artist] = a.kind === "ok" && isRecord(a.body) ? genresOf(a.body) : [];
  }
  return add;
}

/** The kept genres with `add` written in. */
export function keepGenres(add: KeptGenres): void {
  const was = file.get();
  file.set({
    groups: { ...was.groups, ...add.groups },
    artists: { ...was.artists, ...add.artists },
  });
}

/** What a genres pass leans on, so a test can stand in for the network, the store and the clock. */
export interface GenrePassDeps {
  /** The release groups the library's albums are matched to, in the order to ask them. */
  groups(): string[];
  kept(): KeptGenres;
  keep(add: KeptGenres): void;
  /** Liner notes is on (checked before every group). */
  on(): boolean;
  ask(url: string): Promise<Fetched>;
  sleep(ms: number): Promise<void>;
}

/** The pause between groups, after the gate's own pace. */
const GAP_MS = Number(process.env["TASTYTUNES_GENRE_PASS_GAP_MS"] ?? 1_500);
/** Unanswered groups in a row that end the pass (the next asks again). */
const UNANSWERED_MAX = 5;

/** One pass over the groups not yet asked; how many it asked, and how many went unanswered. */
export async function runGenrePass(
  deps: GenrePassDeps,
): Promise<{ asked: number; unanswered: number }> {
  let asked = 0;
  let unanswered = 0;
  let inRow = 0;
  for (const group of deps.groups()) {
    if (!deps.on()) break;
    if (deps.kept().groups[group]) continue;
    const add = await askGroupGenres(group, deps.kept(), deps.ask).catch(() => null);
    if (!add) {
      unanswered++;
      if (++inRow >= UNANSWERED_MAX) break;
    } else {
      inRow = 0;
      asked++;
      deps.keep(add);
    }
    await deps.sleep(GAP_MS);
  }
  return { asked, unanswered };
}

/** The pass as the app runs it: the background lane, the kept file. */
export const genrePassDeps = (
  groups: () => string[],
  on: () => boolean,
  sleep: (ms: number) => Promise<void>,
): GenrePassDeps => ({
  groups,
  kept: keptGenres,
  keep: keepGenres,
  on,
  ask: (url) => mbFetch(url, "background"),
  sleep,
});
