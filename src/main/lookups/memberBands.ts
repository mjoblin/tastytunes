import type { BandMember, MbArtistFacts } from "@shared/model";
import { isRecord } from "@shared/guards";
import { isMbid, mbidOf } from "@shared/mbid";
import { DiskCache } from "./diskCache";
import { bestKnownFirst } from "./listenbrainz";
import { MB, mbFetch, type Fetched } from "./mb";

/**
 * THE OTHER BANDS OF A BAND'S MEMBERS (0.19.0, Liner Notes' Artist tab), and a person's own: from
 * MusicBrainz's membership links, one request a member when someone looks, kept 30 days a person. A
 * band's members are those its lineup lists (never a touring player), the current ones asked first;
 * each band once with every member who links it, the best known first (ListenBrainz).
 */
export interface BandOfMembers {
  name: string;
  mbid: string;
  /** The members who are or were in it; empty for a person's own bands. */
  members: string[];
}

const STAND_MS = 30 * 24 * 60 * 60 * 1000;
/** The most members asked about: MusicBrainz takes one request a second, and an orchestra lists
 *  hundreds. */
export const MEMBERS_ASKED = 10;

interface PersonBand {
  name: string;
  mbid: string;
}
const cache = new DiskCache<{ rows: PersonBand[]; at: number }>("memberBands", 5000);
/** One ask at a time per person. */
const asking = new Map<string, Promise<PersonBand[] | null>>();

/** The bands a person's answer says they are or were a member of, each once, never one they were an
 *  additional member of (Dave Grohl's Tenacious D), as a lineup sets those apart (artistInfo). */
export function bandsIn(body: unknown): PersonBand[] {
  const links =
    isRecord(body) && Array.isArray(body.relations) ? (body.relations as unknown[]) : [];
  const out = new Map<string, PersonBand>();
  for (const l of links) {
    if (!isRecord(l) || l.type !== "member of band" || l.direction !== "forward") continue;
    if (Array.isArray(l.attributes) && l.attributes.includes("additional")) continue;
    const mbid = isRecord(l.artist) ? mbidOf(l.artist.id) : null;
    const name = isRecord(l.artist) ? String(l.artist.name ?? "").trim() : "";
    if (mbid && name && !out.has(mbid)) out.set(mbid, { name, mbid });
  }
  return [...out.values()];
}

/** The members to ask about, each once: the current ones first, then by when they joined, never an
 *  additional or touring player, nor one MusicBrainz gives no id. */
export function membersToAsk(lineup: readonly BandMember[]): Array<{ id: string; name: string }> {
  const band = lineup.filter((m) => !m.additional && !m.supporting && m.id);
  const now = new Set(band.filter((m) => !m.ended).map((m) => m.id));
  const seen = new Set<string>();
  return [...band.filter((m) => now.has(m.id)), ...band.filter((m) => !now.has(m.id))]
    .flatMap((m) => {
      if (!m.id || seen.has(m.id)) return [];
      seen.add(m.id);
      return [{ id: m.id, name: m.name }];
    })
    .slice(0, MEMBERS_ASKED);
}

function bandsOf(
  person: string,
  ask: (url: string, urgent: boolean) => Promise<Fetched>,
): Promise<PersonBand[] | null> {
  const kept = cache.get(person);
  if (kept && Date.now() - kept.at < STAND_MS) return Promise.resolve(kept.rows);
  const pending = asking.get(person);
  if (pending) return pending;
  const p = ask(`${MB}/ws/2/artist/${person}?inc=artist-rels&fmt=json`, true)
    .then((got) => {
      if (got.kind === "error") return kept?.rows ?? null;
      const rows = got.kind === "ok" ? bandsIn(got.body) : [];
      cache.set(person, { rows, at: Date.now() });
      return rows;
    })
    .finally(() => asking.delete(person));
  asking.set(person, p);
  return p;
}

/** The bands around an artist, and whether MusicBrainz left some of the members unanswered. */
export interface BandsAround {
  bands: BandOfMembers[];
  incomplete: boolean;
}

/** The bands around an artist, by their MusicBrainz id and what it says of them: a person's own, or
 *  the others a band's members are or were in. Undefined when no one asked about was answered for.
 *  A member who wasn't is left out and the answer marked incomplete, so the section asks again:
 *  told as whole, a band read as though its best known member had never played in another. */
export async function memberBands(
  id: string,
  facts: Pick<MbArtistFacts, "kind" | "lineup"> | null | undefined,
  ask: (url: string, urgent: boolean) => Promise<Fetched> = mbFetch,
  ordered: (list: BandOfMembers[]) => Promise<BandOfMembers[]> = bestKnownFirst,
): Promise<BandsAround | undefined> {
  if (!isMbid(id) || !facts?.kind) return { bands: [], incomplete: false };
  if (facts.kind === "person") {
    const own = await bandsOf(id, ask);
    return own
      ? { bands: await ordered(own.map((b) => ({ ...b, members: [] }))), incomplete: false }
      : undefined;
  }
  const members = membersToAsk(facts.lineup ?? []);
  const bands = new Map<string, BandOfMembers>();
  let answered = 0;
  // one at a time, so anything else someone asks for goes between them
  for (const m of members) {
    const theirs = await bandsOf(m.id, ask);
    if (!theirs) continue;
    answered++;
    for (const b of theirs) {
      if (b.mbid === id) continue;
      const was = bands.get(b.mbid);
      if (was) was.members.push(m.name);
      else bands.set(b.mbid, { ...b, members: [m.name] });
    }
  }
  if (members.length > 0 && answered === 0) return undefined;
  return { bands: await ordered([...bands.values()]), incomplete: answered < members.length };
}
