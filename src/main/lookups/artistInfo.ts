// Artist context: MusicBrainz search -> URL relations -> Wikipedia summary
// (shared plumbing in mb.ts, including the 1 rps MusicBrainz gate). Results
// cache per artist name in a bounded disk-persisted LRU (diskCache.ts),
// including DEFINITIVE misses ("MB answered: no such artist" / "no Wikipedia
// linked"); transient failures anywhere in the chain (unreachable, timeout,
// 5xx) return the best partial answer for the moment but are never cached, so
// the next request retries. `force` bypasses the cache read for a
// user-driven refresh.
import { creditNames, creditParts } from "@shared/credits";
import { type ArtistInfo, type BandMember, type MbArtistFacts } from "@shared/model";
import { DiskCache } from "./diskCache";
import { withEntryLink } from "./entryLink";
import {
  MB,
  WIKI,
  getJson,
  mbFetch,
  MIN_MATCH_SCORE,
  wikidataEntity,
  wikidataIdIn,
  wikipediaFromRels,
  type Fetched,
  type MbRelation,
  articleTitleOf,
  decoded,
} from "./mb";
import { byJoining, withBandLineup } from "./bandLineup";
import { bestOther, isNamed, knownAs, namesAnother, type MbArtistHit } from "./artistMatch";
import { factsOfEntry, factsUnfilled, lookedAt, withFacts } from "./wikidata";
import { readArtistFacts } from "./wikidataFacts";
import { nameKey } from "@shared/keys";
import type { CreditArtist } from "@shared/model";
import { mbIdIn } from "@shared/mbid";
import { albumIsLeads } from "./albumInfo";
import { artistByAlbums } from "./libraryArtist";
import { missStands, standingIn } from "./missLife";

// a library's worth of artists keeps its photos: every artist in the libraries is looked up
// ahead since 0.13.0 (artistPrefetch), so the cap is a large library's artists rather than a
// user's 518 (0.11.0); an entry is small, a summary paragraph and three addresses
const CACHE_MAX = 10_000;

const cache = new DiskCache<ArtistInfo>("artist", CACHE_MAX);

/**
 * EACH SAVED ANSWER'S MATCH CHECKED ONCE (0.18.0). The name matching changed (lookups/artistMatch),
 * and answers saved under the earlier rules hold some wrong matches ("God" saved as Lamb of God)
 * and some nobodies who are somebody. Rather than discard them (decision 0013: an answer, its photo
 * above all, changes only when asked), each saved answer has its match asked again once, a look at
 * once and the background pass in its own time: the same artist keeps their answer as it is, words
 * and photo; another artist, or someone where nobody was saved, is looked up afresh. An answer
 * checked, or saved under this rule, is marked here by the rule's number; a later change of rule
 * raises MATCH_RULE to check again, never to discard.
 */
const MATCH_RULE = 1;
const matchChecked = new DiskCache<number>("artistMatchChecked", CACHE_MAX);

/** MusicBrainz's artist answer, the parts read: its type, life-span and begin-area, and its
 *  relations (the url ones, and with artist-rels its members). */
interface MbArtistAnswer {
  id?: string;
  /** Their name as MusicBrainz writes it. */
  name?: string;
  type?: string;
  "life-span"?: { begin?: string | null; end?: string | null; ended?: boolean };
  "begin-area"?: { name?: string } | null;
  relations?: Array<
    MbRelation & {
      direction?: string;
      ended?: boolean;
      begin?: string | null;
      end?: string | null;
      attributes?: string[];
      artist?: { id?: string; name?: string };
      /** The name the relation credits the member under (a band's answer: its member's). */
      "target-credit"?: string;
    }
  >;
}

/** A supporting musician's relation, any kind ("instrumental supporting musician", "vocal ...",
 *  or plain). */
const SUPPORTING = /^(instrumental |vocal )?supporting musician$/;

/** The attributes of a membership that aren't instruments: whether they were there from the
 *  start, and whether they were an additional member. */
const NOT_ROLES = new Set(["original", "additional", "founder"]);

/**
 * A GROUP'S LINEUP OVER THE YEARS (0.18.0, the Liner Notes band chart): its "member of band"
 * relations pointing back at it, one stint each. MusicBrainz answers a relation per instrument
 * (Rivers Cuomo's lead vocals, guitar and keyboard are three), so relations of one person with
 * the same dates are one stint with every instrument; a person who left and came back has two.
 * Each stint keeps the name the band credited them under where it isn't their own (Ghost's
 * singer is six stints, Papa Emeritus to Papa Emeritus IV and Cardinal Copia: the chart gives such
 * a person a row a name). Its supporting musicians pointing back at it are touring stints, drawn
 * as additional members are: MusicBrainz enters a touring player either way (Weezer's as
 * additional members, Iron Maiden's keyboardist and the Beatles' 1964 stand-in drummer as
 * supporting musicians), and the chart had shown the one and left out the other. The band first by
 * when they joined (undated last), additional members and touring players after.
 */
export function lineupOf(body: MbArtistAnswer): BandMember[] {
  const stints = new Map<string, BandMember>();
  for (const r of body.relations ?? []) {
    const supporting = SUPPORTING.test(r.type ?? "");
    if ((r.type !== "member of band" && !supporting) || r.direction !== "backward") continue;
    if (!r.artist?.name) continue;
    const attrs = (r.attributes ?? []).map((a) => a.trim()).filter(Boolean);
    const additional = supporting || attrs.includes("additional");
    const begin = r.begin?.trim() || null;
    const end = r.end?.trim() || null;
    const key = [r.artist.id ?? r.artist.name, begin, end, additional, supporting].join("|");
    const roles = attrs.filter((a) => !NOT_ROLES.has(a));
    const credited = r["target-credit"]?.trim();
    const credit = credited && credited !== r.artist.name ? credited : null;
    const was = stints.get(key);
    if (was) {
      for (const role of roles) if (!was.roles.includes(role)) was.roles.push(role);
      was.ended ||= r.ended === true || end != null;
      was.credit ??= credit;
    } else
      stints.set(key, {
        name: r.artist.name,
        id: r.artist.id ?? null,
        begin,
        end,
        ended: r.ended === true || end != null,
        roles,
        additional,
        credit,
        supporting,
      });
  }
  return [...stints.values()].sort(byJoining);
}

const GROUP_TYPES = new Set(["group", "orchestra", "choir"]);

/** What an artist answer says, as the facts line's second source (0.17.0-rc.5). */
export function mbArtistFacts(body: MbArtistAnswer): MbArtistFacts {
  const type = body.type?.toLowerCase() ?? "";
  const kind = GROUP_TYPES.has(type) ? "group" : type === "person" ? "person" : null;
  const rels = body.relations ?? [];
  // a link of a kind: a current one, never an archived copy of an old site
  const link = (t: string): string | null =>
    rels
      .filter((r) => r.type === t && !r.ended)
      .map((r) => r.url?.resource ?? "")
      .find((u) => /^https?:\/\//i.test(u) && !/^https?:\/\/web\.archive\.org\//i.test(u)) ?? null;
  // a group's members are its "member of band" relations pointing back at it
  const membership = rels.filter(
    (r) => r.type === "member of band" && r.direction === "backward" && r.artist?.name,
  );
  const current = membership.filter((r) => !r.ended);
  const members = [
    ...new Set((current.length ? current : membership).map((r) => r.artist?.name as string)),
  ];
  const text = (v: string | null | undefined): string | null => v?.trim() || null;
  return {
    kind,
    begin: text(body["life-span"]?.begin),
    end: text(body["life-span"]?.end),
    ended: body["life-span"]?.ended === true,
    beginArea: text(body["begin-area"]?.name),
    members: kind === "group" ? members : [],
    lineup: kind === "group" ? lineupOf(body) : [],
    website: link("official homepage"),
    bandcamp: link("bandcamp"),
  };
}

/** The lookups under way, by artist and lane: the Artist tab, the singles, the listing and the
 *  influences can each need one artist at once, and the gate shares only MusicBrainz's half of the
 *  chain; a second ask joins the first instead of running Wikidata's and Wikipedia's again. A
 *  refresh (force) runs its own. */
const asking = new Map<string, Promise<ArtistInfo | null | undefined>>();

/**
 * An artist looked up because someone asked (the panel's tab, an opened row, an agent) takes the
 * gate's urgent lane; the photos fetched ahead of time (artistPrefetch, 0.13.0) take the
 * background one (0.18.0), behind anything a person is waiting on and the covers on screen.
 * Null is no such artist, an answer and kept; undefined is a search MusicBrainz never answered,
 * and an answer with a request unanswered is marked incomplete, neither of them kept.
 * Someone looking has a band's lineup with what MusicBrainz leaves out (lookups/bandLineup),
 * filled as the answer is handed out, never in what is kept.
 */
export function fetchArtistInfo(
  artist: string,
  force = false,
  lane: "urgent" | "background" = "urgent",
  /** BY THEIR MUSICBRAINZ ID (0.18.0, a name in Liner Notes' credits or lineup): that artist, never
   *  the best match for the name (a namesake), kept apart from the name's own answer. */
  mbid: string | null = null,
): Promise<ArtistInfo | null | undefined> {
  const dressed = async (a: ArtistInfo | null | undefined, anew: boolean) =>
    a && lane === "urgent" ? withBandLineup(a, anew) : a;
  if (force) return lookUpArtist(artist, true, lane, mbid).then((a) => dressed(a, true));
  const at = `${mbid ? `mbid:${mbid}` : nameKey(artist)}|${lane}`;
  const going = asking.get(at);
  if (going) return going;
  const p = lookUpArtist(artist, false, lane, mbid)
    .then((a) => dressed(a, false))
    .finally(() => {
      if (asking.get(at) === p) asking.delete(at);
    });
  asking.set(at, p);
  return p;
}

async function lookUpArtist(
  artist: string,
  force: boolean,
  lane: "urgent" | "background",
  mbid: string | null = null,
): Promise<ArtistInfo | null | undefined> {
  const urgent = lane === "urgent";
  // a refresh asks past the gate's last minute too, which would hand back what is being refreshed
  const ask = (url: string): Promise<Fetched> => mbFetch(url, lane, force);
  // an artist by their id is kept under it, apart from whoever the name finds
  const key = mbid ? `mbid:${mbid}` : nameKey(artist);
  if (!key) return null;
  // Refresh details asks the article's images again too, the next time the chooser opens
  if (force) mediaStale.add(key);
  // an answer cached before photos were read (0.11.0) is asked again, once; if that ask cannot
  // finish, the answer already held (its summary and links) is what the page shows, never none
  // (the 0.11.0-rc.1 shots: The Cure's page came up bare beside a cached summary). One saved
  // before the facts were read (0.17.0-rc.5) is topped up for them alone, by the id it holds,
  // when someone looks (toppedUp). The background pass never reaches a held answer (it skips
  // the artists it knows), so it asks nothing more.
  let stale: ArtistInfo | null = null;
  // THE ALBUMS SAY WHO (0.20.0, lookups/libraryArtist): where the library's albums under the name are
  // matched to one artist's releases, that is who it means, with no search; a saved answer of another
  // artist's gives way to theirs, on whichever look or pass comes first after an album says so
  const byAlbums = mbid ? null : matchByAlbums(artist);
  // a match the check below has asked already, which the lookup then takes as its own
  let asked: Matched | null = null;
  // the saved answer the albums disagree with (null a saved nobody); undefined for none
  let doubted: ArtistInfo | null | undefined;
  if (!force && urgent && cache.get(key) === null && !missStands(cache.missAt(key))) {
    // nobody by the name when it was last asked, and that miss has had its life (lookups/missLife):
    // someone looking has it asked again
    doubted = null;
  } else if (!force && cache.has(key)) {
    const hit = cache.get(key) ?? null;
    if (byAlbums && !isHeldAs(hit, byAlbums)) {
      asked = byAlbums;
      doubted = hit;
    } else if (byAlbums) matchChecked.set(key, MATCH_RULE);
    else if (!mbid && matchChecked.get(key) !== MATCH_RULE) {
      // someone looking waits for the check a moment at most (CHECK_WAIT_MS): a slow or refusing
      // MusicBrainz shows the saved answer as before, the check finishing behind it and kept if it
      // agrees, else asked again on the next look
      const checking = checkedMatch(artist, hit, ask);
      const verdict = urgent
        ? await Promise.race([checking, waited(CHECK_WAIT_MS)])
        : await checking;
      if (verdict === "late")
        void checking.then((v) => {
          if (v === "same") matchChecked.set(key, MATCH_RULE);
        });
      else if (verdict === "same") matchChecked.set(key, MATCH_RULE);
      else if (verdict !== "unsure") {
        // another artist, or someone where nobody was: looked up afresh, the held words not kept
        asked = verdict;
        letGoOf(artist);
      }
      // unsure (a search that failed): the answer stays as it is, checked on a later ask
    }
    if (!asked) {
      if (hit == null) return null;
      if (hit.image !== undefined) {
        if (!urgent) return hit;
        return artistBehind(hit)
          ? toppedUp(key, hit, ask)
          : lookedAt(cache, key, hit, readArtistFacts);
      }
      stale = hit;
    }
  }

  let result: ArtistInfo | null = null;
  // Only a conclusion built purely from real answers goes into the cache.
  let definitive = true;

  // by their id, no search: the artist named, whatever else carries the name
  const found: Matched | "failed" = mbid
    ? { match: { id: mbid, name: artist, score: 100 }, byAlias: false, settled: true }
    : (asked ?? byAlbums ?? (await matchOf(artist, ask)));
  if (found === "failed") {
    // couldn't even search: nothing new to show or remember (what was held, if anything)
    return stale ?? undefined;
  }
  // an alias search that couldn't be asked: whatever is settled on below is for now only
  if (!found.settled) definitive = false;
  const { match, byAlias } = found;

  if (match) {
    const musicbrainzUrl = `https://musicbrainz.org/artist/${match.id}`;
    result = {
      name: byAlias ? artist : match.name,
      summary: null,
      wikipediaUrl: null,
      musicbrainzUrl,
      image: null,
      wikidata: null,
      wikidataFacts: null,
      musicbrainzFacts: null,
    };

    // the same one request brings the artist's facts and, with artist-rels, a group's members
    const lookupGot = await ask(`${MB}/ws/2/artist/${match.id}?inc=url-rels+artist-rels&fmt=json`);
    if (lookupGot.kind !== "ok") {
      definitive = false; // summary state unknown — show the partial, retry later
    } else {
      const body = lookupGot.body as MbArtistAnswer;
      // one artist under two ids (MusicBrainz joins entries, and answers the old id with the one it
      // went into): the saved answer was theirs all along, and stays, words and photo
      // (decisions/0013), under the id the albums have
      if (doubted && body.id && body.id === mbIdIn(doubted.musicbrainzUrl, "artist")) {
        const kept = { ...doubted, musicbrainzUrl };
        cache.set(key, kept);
        matchChecked.set(key, MATCH_RULE);
        return kept;
      }
      if (doubted !== undefined) letGoOf(artist);
      // BY THEIR ID, THEIR NAME IS MUSICBRAINZ'S (0.18.0): the asker's name stood in for the search,
      // and kept under the id it titled the person with a credit's own spelling (or any words a
      // second screen sent) for every later visit
      if (mbid && body.name) result.name = body.name;
      result.musicbrainzFacts = mbArtistFacts(body);
      const own: MbRelation[] = body.relations ?? [];
      // asked for someone looking alone: the background pass leaves it to the first look
      const links = urgent ? await withEntryLink(own, "artist", match.id) : null;
      if (links?.settled) result.entryAsked = true;
      const wiki = await wikipediaFromRels(links?.rels ?? own, { readEntity: urgent });
      result.summary = wiki.summary;
      result.wikipediaUrl = wiki.wikipediaUrl;
      result.image = wiki.image;
      result.wikidata = wiki.wikidata;
      result.wikidataFacts = factsOfEntry(wiki.wikidata, wiki.entity, readArtistFacts);
      if (!wiki.definitive) definitive = false;
    }
  }
  // no match / low score with an OK search: an answer, cache the null (a held answer keeps its
  // words, marked as asked so it is not asked again)
  let answer =
    result ??
    (stale
      ? {
          ...stale,
          image: stale.image ?? null,
          wikidata: stale.wikidata ?? null,
          entryAsked: true,
          wikidataFacts: stale.wikidataFacts ?? null,
          musicbrainzFacts: stale.musicbrainzFacts ?? null,
        }
      : null);
  // someone looking sees the facts' names (asked for once, then kept with the answer)
  if (urgent && answer) answer = await withFacts(answer, readArtistFacts);
  if (definitive) {
    cache.set(key, answer);
    // made under this rule: its match needs no check
    if (!mbid) matchChecked.set(key, MATCH_RULE);
  }
  // an ask that could not finish without a summary keeps the held answer
  if (!definitive && stale && !result?.summary) return stale;
  if (definitive) return answer;
  // nobody by a search that wasn't all answered is no answer; what came of one that was in part is
  return answer ? { ...answer, incomplete: true } : undefined;
}

/** A name's match as asked (matchOf): the hit, whether it is known by the name through an alias
 *  (the asker's spelling kept for it), and whether every search it needed was answered. */
interface Matched {
  match: MbArtistHit | null;
  byAlias: boolean;
  settled: boolean;
}

/**
 * WHICH ARTIST THE NAME MEANS, ASKED (lookups/artistMatch): the first hit known by the name, named so
 * or by an alias, in MusicBrainz's order (a page of 25: a name that is a common word, "Girls", has
 * the artist so named a dozen places down); else the first known by it in a second search, of
 * aliases (an artist filed under a newer name); else the best-scored hit that isn't another act
 * named for them, a person's fuller name standing. "failed" when the name search wasn't answered.
 */
async function matchOf(
  artist: string,
  ask: (url: string) => Promise<Fetched>,
): Promise<Matched | "failed"> {
  const quoted = encodeURIComponent(JSON.stringify(artist));
  const got = await ask(`${MB}/ws/2/artist?query=artist:${quoted}&fmt=json&limit=25`);
  if (got.kind !== "ok") return "failed";
  const hits = (got.body as { artists?: MbArtistHit[] }).artists ?? [];
  let match = knownAs(hits, artist);
  let settled = true;
  if (!match) {
    const aliasGot = await ask(`${MB}/ws/2/artist?query=alias:${quoted}&fmt=json&limit=5`);
    if (aliasGot.kind === "ok")
      match = knownAs((aliasGot.body as { artists?: MbArtistHit[] }).artists ?? [], artist);
    else settled = false;
    match ??= bestOther(hits, artist, MIN_MATCH_SCORE);
  }
  const byAlias = match != null && !isNamed(match, artist) && knownAs([match], artist) != null;
  return { match, byAlias, settled };
}

/**
 * A saved answer's match checked (MATCH_RULE): "same" when the name still means the artist held
 * (or nobody still, where nobody was saved; or nobody now, where the one held isn't another act
 * named for them, kept rather than lost); the new match when it means another artist, or someone
 * where nobody was; "unsure" when a search wasn't answered, the answer left as it is.
 */
async function checkedMatch(
  artist: string,
  held: ArtistInfo | null,
  ask: (url: string) => Promise<Fetched>,
): Promise<"same" | "unsure" | Matched> {
  const found = await matchOf(artist, ask);
  if (found === "failed" || !found.settled) return "unsure";
  if (held == null) return found.match == null ? "same" : found;
  if (found.match == null)
    return namesAnother(held.name, artist, held.musicbrainzFacts?.kind === "person")
      ? found
      : "same";
  return found.match.id === mbIdIn(held.musicbrainzUrl, "artist") ? "same" : found;
}

/** Who the library's albums say the name is (lookups/libraryArtist), as a match; null when they don't
 *  say. */
function matchByAlbums(artist: string): Matched | null {
  const who = artistByAlbums(artist);
  if (!who) return null;
  const match: MbArtistHit = { ...who, score: 100 };
  // an artist filed under another name since keeps the name asked for, as by an alias
  return { match, byAlias: !isNamed(match, artist), settled: true };
}

/** Whether a saved answer is the matched artist's. */
const isHeldAs = (held: ArtistInfo | null, found: Matched): boolean =>
  held != null && mbIdIn(held.musicbrainzUrl, "artist") === found.match?.id;

/** What else was saved under a name that turned out to be another artist's: the logo's verdict, and
 *  the photos offered from Commons. */
function letGoOf(artist: string): void {
  void import("./artistLogo").then((m) => m.forgetArtistLogo(artist));
  void import("./commons").then((m) => m.forgetCommonsPhotos(artist));
}

/** Whether a saved answer's match is still to be checked: never since the rule (MATCH_RULE), or the
 *  library's albums under the name are now another artist's. The background pass checks these as it
 *  goes, as well as asking the artists it doesn't know. */
export function artistMatchUnchecked(artist: string): boolean {
  const key = nameKey(artist);
  if (!key || !cache.has(key)) return false;
  const byAlbums = matchByAlbums(artist);
  return byAlbums
    ? !isHeldAs(cache.get(key) ?? null, byAlbums)
    : matchChecked.get(key) !== MATCH_RULE;
}

/** Whether a held answer is behind what a look now shows (0.17.0-rc.5): saved before MusicBrainz's
 *  facts, the Wikidata entry (one MusicBrainz doesn't link too, lookups/entryLink) or the lineup were
 *  read. The one test the lookup and the export
 *  share. */
export function artistBehind(a: ArtistInfo): boolean {
  return (
    a.wikidata === undefined ||
    (a.wikidata === null && !a.entryAsked) ||
    a.musicbrainzFacts === undefined ||
    // the lineup (0.18.0) is read from the same answer: one saved before it is asked again once
    (a.musicbrainzFacts !== null && a.musicbrainzFacts.lineup === undefined) ||
    // and its members' credited names and its touring players (0.18.0-rc.2) with it
    (a.musicbrainzFacts?.lineup?.some(
      (m) => m.credit === undefined || m.supporting === undefined,
    ) ??
      false) ||
    // and the influences (0.18.0) from the same entry
    (a.wikidataFacts != null && a.wikidataFacts.influences === undefined)
  );
}

/** Whether a held answer needs a look before it is a whole record (0.17.0-rc.5): it is behind, or
 *  its facts aren't read or named yet. The export asks again for one with fill, and says the gap
 *  without. */
export function artistNeedsLook(a: ArtistInfo): boolean {
  return artistBehind(a) || factsUnfilled(a.wikidata, a.wikidataFacts);
}

/**
 * A HELD ANSWER TOPPED UP (0.17.0-rc.5): asked again by the MusicBrainz id it holds, for what is
 * new alone: one MusicBrainz request (its facts, its members, its Wikidata link), then the entry
 * and the names. The name, summary, article and photo held are kept as they are (decision 0013: a
 * photo changes only when asked; Refresh details asks for everything), the same artist by
 * construction, and Wikipedia is asked only for an article an entry found now has, where there were
 * no words. A request that fails keeps the held answer as it was
 * (asked again on the next look); an id MusicBrainz no longer knows marks the new facts as none.
 */
async function toppedUp(
  key: string,
  held: ArtistInfo,
  ask: (url: string) => Promise<Fetched>,
): Promise<ArtistInfo> {
  const mbid = mbIdIn(held.musicbrainzUrl, "artist");
  let next: ArtistInfo;
  // an article that didn't answer is asked for again on the next look
  let whole = true;
  const got = mbid
    ? await ask(`${MB}/ws/2/artist/${mbid}?inc=url-rels+artist-rels&fmt=json`)
    : ({ kind: "missing" } as const);
  if (got.kind === "error") return held;
  if (got.kind === "missing") {
    next = {
      ...held,
      wikidata: null,
      entryAsked: true,
      wikidataFacts: null,
      musicbrainzFacts: null,
    };
  } else {
    const body = got.body as MbArtistAnswer;
    const links = await withEntryLink(body.relations ?? [], "artist", mbid);
    const qid = wikidataIdIn(links.rels);
    const wiki = held.summary ? null : await wikipediaFromRels(links.rels, { readEntity: true });
    whole = wiki?.definitive ?? true;
    const entity = wiki ? wiki.entity : qid ? await wikidataEntity(qid) : null;
    next = {
      ...held,
      ...(wiki?.summary && { summary: wiki.summary, wikipediaUrl: wiki.wikipediaUrl }),
      entryAsked: links.settled,
      musicbrainzFacts: mbArtistFacts(body),
      wikidata: qid,
      wikidataFacts: factsOfEntry(qid, entity, readArtistFacts),
    };
  }
  next = await withFacts(next, readArtistFacts);
  if (whole) cache.set(key, next);
  return next;
}

/** An artist's MusicBrainz id as already known for a name, without asking anyone: the related
 *  artists check a library name is the same artist by it. */
export function knownArtistId(artist: string): string | null {
  const key = nameKey(artist);
  if (!key || !cache.has(key)) return null;
  return mbIdIn(cache.get(key)?.musicbrainzUrl, "artist");
}

/** Every name's MusicBrainz id as already known, by the name's key (shared/keys nameKey), asking and
 *  marking nothing as read: who the library's artists are by id (lookups/libraryById). */
export const knownArtistIds = (): Array<[name: string, id: string]> =>
  cache.snapshot().flatMap(([key, info]): Array<[string, string]> => {
    const id = key.startsWith("mbid:") ? null : mbIdIn(info.musicbrainzUrl, "artist");
    return id ? [[key, id]] : [];
  });

/** An artist's photo as already known, without asking anyone: the rows and cards read this
 *  (a lookup per row would be minutes of MusicBrainz at its one request a second). */
export function knownArtistImage(artist: string): string | null {
  const key = nameKey(artist);
  if (!key || !cache.has(key)) return null;
  return cache.get(key)?.image ?? null;
}

/** A credit that names a featured guest ("A feat. B", "A ft. B", "A featuring B"). */
const FEATURED = /\s(?:feat\.?|ft\.?|featuring)\s/i;

/**
 * AN ARTIST BY A CREDIT, as a track or a service writes it (0.16.0): the whole credit first, then,
 * for a credit naming a featured guest, its lead name, so "Dusk Parade feat. June Vale" finds Dusk
 * Parade. Liner notes' Artist tab and an agent's get_artist_info both ask it; before, the tab asked
 * the whole credit alone and found no one for a featured credit. The lead name is asked only after
 * the whole credit is a settled miss (the service answered and knows no such artist), and only for
 * a featured credit: a band named "A and B" or "A & B" is one artist, and a request that failed
 * once is no answer, so neither ever shows A in its place.
 */
export async function fetchArtistInfoForCredit(
  credit: string,
  force = false,
): Promise<ArtistInfo | null | undefined> {
  const whole = await fetchArtistInfo(credit, force);
  if (whole || !FEATURED.test(credit) || !knowsArtist(credit)) return whole;
  const lead = creditNames(credit)[0];
  return lead && nameKey(lead) !== nameKey(credit) ? fetchArtistInfo(lead, force) : null;
}

/**
 * WHO A SHARED CREDIT'S ARTIST IS (0.18.0-rc.4), for Liner Notes' Artist tab: AirPlay and the
 * services send a track's artist as a credit of several names ("ISOxo & Brutalismus 3000",
 * "ISOxo, PYRO, ss3bby & Dj Rennessy") and never the album's artist, and the tab asked about the
 * whole credit as one artist and found no one. The whole credit first: an artist MusicBrainz knows
 * by it (a band named "A & B") is the credit, and null says so. A settled miss, then: a featured
 * credit is its lead's, as fetchArtistInfoForCredit reads it; any other is the lead's only when the
 * playing album is theirs on MusicBrainz (albumIsLeads), so a name joined by chance never stands in.
 * Null for a credit of one name or none of these; undefined when MusicBrainz didn't answer.
 */
export async function creditArtist(
  credit: string,
  album: string | null,
): Promise<CreditArtist | null | undefined> {
  const names = creditParts(credit);
  if (names.length < 2) return null;
  if (await fetchArtistInfo(credit, false)) return null;
  if (!knowsArtist(credit)) return undefined;
  const [artist, ...alongside] = names;
  if (FEATURED.test(credit)) return { artist, alongside };
  if (!album?.trim()) return null;
  const theirs = await albumIsLeads(artist, album);
  if (theirs === undefined) return undefined;
  return theirs ? { artist, alongside } : null;
}

/** Whether another artist fits without the cache dropping one: the photos fetched ahead stop at
 *  nine in ten of the cap, so a library larger than it never churns its own photos. */
export function artistCacheHasRoom(): boolean {
  return cache.stats().entries < CACHE_MAX * 0.9;
}

/** The cache's answer for a credit without asking anyone, as fetchArtistInfoForCredit would
 *  find it: the whole credit's, then for a featured credit that is a settled miss, its lead
 *  name's. Null is a settled none, undefined nothing known (an export without fill reads only
 *  this: an answer from before photos is read as it is, never asked again). */
export function cachedArtistInfoForCredit(credit: string): ArtistInfo | null | undefined {
  const held = (name: string): ArtistInfo | null | undefined => standingIn(cache, nameKey(name));
  const whole = held(credit);
  if (whole || !FEATURED.test(credit) || !knowsArtist(credit)) return whole;
  const lead = creditNames(credit)[0];
  const theirs = lead && nameKey(lead) !== nameKey(credit) ? held(lead) : null;
  return theirs === null ? whole : theirs;
}

/** Whether the artist has been asked about and answered (a photo or a settled none). */
export function knowsArtist(artist: string): boolean {
  return cache.has(nameKey(artist));
}

// THE ARTICLE'S OTHER IMAGES (0.13.0 round 7, the picture chooser): the images in the artist's
// Wikipedia article (its media list, no key needed), as Wikimedia thumbnails, the
// lead picture first. Cached per article, settled answers only, like the summary.
const mediaCache = new DiskCache<string[]>("artistMedia", 1000);
/** Artists whose details were refreshed: their article's images are asked again, once. */
const mediaStale = new Set<string>();
/** At most this many images offered (an article with a gallery can hold dozens). */
const MEDIA_MAX = 24;

interface MediaItem {
  type?: string;
  title?: string;
  showInGallery?: boolean;
  srcset?: Array<{ src?: string; scale?: string }>;
}

/** Asks in flight, by artist: the chooser's tabs and a choice's check ask together (0.14.0, the
 *  Commons tab leaves out the article's photos), and ask the article once. */
const imagesAsked = new Map<string, Promise<string[]>>();

/** The images an artist's article offers, the lead picture first; empty with no article. */
export function fetchArtistImages(artist: string): Promise<string[]> {
  const key = nameKey(artist);
  const asked = imagesAsked.get(key);
  if (asked) return asked;
  const ask = articleImages(artist).finally(() => imagesAsked.delete(key));
  imagesAsked.set(key, ask);
  return ask;
}

async function articleImages(artist: string): Promise<string[]> {
  const info = await fetchArtistInfo(artist);
  const title = articleTitleOf(info?.wikipediaUrl);
  const lead = info?.image ?? null;
  if (!title) return lead ? [lead] : [];
  const stale = mediaStale.delete(nameKey(artist));
  let images = !stale && mediaCache.has(title) ? (mediaCache.get(title) ?? []) : null;
  if (images == null) {
    const got = await getJson(
      "wikipedia",
      `${WIKI}/api/rest_v1/page/media-list/${encodeURIComponent(title)}`,
    );
    if (got.kind === "error") return lead ? [lead] : [];
    const items = got.kind === "ok" ? ((got.body as { items?: MediaItem[] }).items ?? []) : [];
    images = items
      .filter(
        (it) =>
          it.type === "image" && it.showInGallery !== false && !/\.svg$/i.test(it.title ?? ""),
      )
      .map((it) => it.srcset?.find((s) => s.scale === "1x")?.src ?? it.srcset?.[0]?.src ?? "")
      .filter(Boolean)
      .map((src) => (src.startsWith("//") ? `https:${src}` : src))
      .filter((src) => /^https?:\/\//.test(src))
      .slice(0, MEDIA_MAX);
    mediaCache.set(title, images);
  }
  // the lead first, and once: the media list names the same file at another size (and another
  // query: Wikipedia tags its links by where they were handed out)
  const file = (u: string): string =>
    decoded(u.split(/[?#]/)[0].split("/").pop() ?? "").replace(/^\d+px-/, "");
  return lead ? [lead, ...images.filter((u) => file(u) !== file(lead))] : images;
}

/** The longest a look waits for a saved answer's check before showing the answer. */
const CHECK_WAIT_MS = 2_000;

/** "late" after `ms`: the check's ceiling. */
const waited = (ms: number): Promise<"late"> =>
  new Promise((resolve) => setTimeout(() => resolve("late"), ms));
