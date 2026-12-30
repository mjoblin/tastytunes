import type { DiscogsPressing } from "@shared/model";
import { isRecord } from "@shared/guards";
import { getSecret } from "../data/secrets";
import { devOverride } from "../app/devOverride";
import { askService } from "./askService";
import { releaseTracks, type MbReleaseAnswer } from "./releaseMatch";

/**
 * A PRESSING'S DETAILS FROM DISCOGS (0.18.0): who pressed, mastered and cut the copy's own
 * release, and what is stamped in its run-out groove, for an album whose match names its pressing
 * (pressingKnown). Asked with the reader's own Discogs token (none of ours ships), sent in a
 * header and never in an address. The release is found by MusicBrainz's own link to it, else by
 * a search on its barcode or catalog number that leaves exactly one release of the same country,
 * year, format and catalog number, whose track count agrees. Anything less is no answer, never
 * a guess.
 *
 * Discogs's terms, kept here: nothing it answers is shown or kept more than six hours old, so its
 * answers live in memory, six hours at most; no pictures, marketplace or community figures are
 * read; every request carries the app's own User-Agent; and its rate limit is kept with room to
 * spare (lookups/askService: a look during a pause is no answer, asked again on the next).
 */
export const DISCOGS = devOverride("TASTYTUNES_DISCOGS_URL") ?? "https://api.discogs.com";

/** Discogs's own limit on how old a shown or kept answer may be. */
const KEEP_MS = 6 * 60 * 60 * 1000;

export type DiscogsGot =
  { kind: "ok"; body: unknown } | { kind: "missing" } | { kind: "error"; status?: number };

export type DiscogsAsk = (path: string, token: string) => Promise<DiscogsGot>;

/** One request to Discogs, under its limit (lookups/askService). */
export const askDiscogs: DiscogsAsk = async (path, token) => {
  try {
    const got = await askService<DiscogsGot>(
      "discogs",
      `${DISCOGS}${path}`,
      () => ({
        headers: {
          accept: "application/vnd.discogs.v2.plaintext+json",
          authorization: `Discogs token=${token}`,
        },
        signal: AbortSignal.timeout(10_000),
      }),
      async (res) => {
        if (res.status === 404) return { kind: "missing" };
        if (!res.ok) return { kind: "error", status: res.status };
        return { kind: "ok", body: await res.json() };
      },
    );
    return got ?? { kind: "error", status: 429 };
  } catch {
    return { kind: "error" };
  }
};

/** Whether Discogs takes a token: asked once, as it is saved. */
export async function checkDiscogsToken(
  token: string,
  ask: DiscogsAsk = askDiscogs,
): Promise<"works" | "refused" | "unreachable"> {
  const got = await ask("/oauth/identity", token);
  if (got.kind === "ok") return "works";
  if (got.kind === "error" && (got.status === 401 || got.status === 403)) return "refused";
  return "unreachable";
}

/** MusicBrainz's own link from a release to its Discogs release, when an editor made one. */
export function discogsIdIn(answer: MbReleaseAnswer): string | null {
  const rels = (answer as { relations?: unknown[] }).relations ?? [];
  for (const rel of rels) {
    if (!isRecord(rel) || rel.type !== "discogs" || !isRecord(rel.url)) continue;
    const resource = typeof rel.url.resource === "string" ? rel.url.resource : "";
    const m = /discogs\.com\/(?:[a-z]{2}\/)?release\/(\d+)/i.exec(resource);
    if (m) return m[1];
  }
  return null;
}

/** MusicBrainz's country codes Discogs words its own way ("UK", "Europe"). */
const COUNTRY_WORDS: Record<string, string> = {
  GB: "UK",
  US: "US",
  XE: "Europe",
  XW: "Worldwide",
  CZ: "Czech Republic",
};
const regions = new Intl.DisplayNames(["en"], { type: "region" });

/** A MusicBrainz country code as Discogs names the country; null for none, or a code it can't. */
export function countryWord(code: string | null | undefined): string | null {
  if (!code) return null;
  const c = code.toUpperCase();
  if (COUNTRY_WORDS[c]) return COUNTRY_WORDS[c];
  if (c.startsWith("X")) return null;
  try {
    const name = regions.of(c);
    return name && name !== c ? name : null;
  } catch {
    return null;
  }
}

/** Whether Discogs's country ("UK & Europe") names this one. */
const countryAgrees = (want: string, theirs: unknown): boolean =>
  typeof theirs === "string" &&
  theirs.split(/\s*[&,]\s*/).some((p) => p.toLowerCase() === want.toLowerCase());

/** A medium's MusicBrainz format as Discogs's search names its kind; null when it can't say. */
function formatKind(format: string | null | undefined): string | null {
  const f = format ?? "";
  if (/sacd/i.test(f)) return "SACD";
  if (/\bcd\b/i.test(f)) return "CD";
  if (/vinyl/i.test(f)) return "Vinyl";
  if (/cassette/i.test(f)) return "Cassette";
  return null;
}

const catKey = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** How a release is looked for at Discogs: by its barcode, else its catalog number; null when it
 *  has neither. */
export function searchPathOf(answer: MbReleaseAnswer): string | null {
  const barcode = (answer.barcode ?? "").replace(/\D/g, "");
  if (barcode) return `/database/search?type=release&barcode=${barcode}&per_page=100`;
  const catno = answer["label-info"]?.find((l) => l["catalog-number"])?.["catalog-number"];
  return catno
    ? `/database/search?type=release&catno=${encodeURIComponent(catno)}&per_page=100`
    : null;
}

/** The one search result that is this release: the same country, year, format and catalog
 *  number where MusicBrainz knows them; null unless exactly one is left. */
export function onlyResult(results: unknown, answer: MbReleaseAnswer): string | null {
  if (!Array.isArray(results)) return null;
  const country = countryWord(answer.country);
  const year = answer.date?.slice(0, 4) || null;
  const kinds = new Set(
    (answer.media ?? []).flatMap((m) => {
      const k = formatKind(m.format);
      return k ? [k] : [];
    }),
  );
  const cats = new Set(
    (answer["label-info"] ?? []).flatMap((l) => {
      const k = catKey(l["catalog-number"] ?? "");
      return k ? [k] : [];
    }),
  );
  const left = results.filter(
    (r): r is Record<string, unknown> =>
      isRecord(r) &&
      r.id != null &&
      (!country || countryAgrees(country, r.country)) &&
      (!year || String(r.year ?? "") === year) &&
      (kinds.size === 0 ||
        [...kinds].every((k) => Array.isArray(r.format) && r.format.includes(k))) &&
      (cats.size === 0 || (typeof r.catno === "string" && cats.has(catKey(r.catno)))),
  );
  return left.length === 1 ? String(left[0].id) : null;
}

/** A Discogs release's track counts: an index track (a piece's movements under one heading)
 *  counted once, and counted as its movements, since a disc may give them a track each. */
export function trackCounts(release: Record<string, unknown>): [number, number] {
  let whole = 0;
  let parts = 0;
  for (const t of Array.isArray(release.tracklist) ? release.tracklist : []) {
    if (!isRecord(t)) continue;
    if (t.type_ === "track") {
      whole++;
      parts++;
    } else if (t.type_ === "index") {
      const subs = Array.isArray(t.sub_tracks)
        ? t.sub_tracks.filter((s) => isRecord(s) && s.type_ === "track").length
        : 0;
      whole++;
      parts += subs || 1;
    }
  }
  return [whole, parts];
}

/** A Discogs name without the number it tells namesakes apart by ("Alex James (2)"). */
const plainName = (n: unknown): string =>
  typeof n === "string" ? n.replace(/\s+\(\d+\)$/, "").trim() : "";
const text = (s: unknown): string | null => (typeof s === "string" && s.trim() ? s.trim() : null);

/** The companies that made the record, not those that own, publish or sell it. */
const MAKING =
  /press|manufactur|made by|master|lacquer|cut at|plated|recorded|mixed|engineer|duplicat|glass/i;
/** The people credited with how this pressing sounds. */
const SOUND = /master|lacquer|cut by|transfer|restor/i;
/** What is printed or stamped on it, as Discogs types them. */
const STAMPED = new Set([
  "Matrix / Runout",
  "Mastering SID Code",
  "Mould SID Code",
  "Pressing Plant ID",
  "Barcode",
  "Label Code",
]);
const IDENTIFIERS_MAX = 16;

/** A Discogs release as the Liner Notes screen shows it, its text alone; null for one Discogs
 *  calls entirely incorrect. */
export function pressingOf(body: unknown, readAt = Date.now()): DiscogsPressing | null {
  if (!isRecord(body) || body.id == null) return null;
  if (body.data_quality === "Entirely Incorrect") return null;
  const list = (v: unknown): Record<string, unknown>[] =>
    Array.isArray(v) ? v.filter(isRecord) : [];
  const uri = text(body.uri);
  return {
    url: uri?.startsWith("https://www.discogs.com/")
      ? uri
      : `https://www.discogs.com/release/${String(body.id)}`,
    country: text(body.country),
    released: text(body.released)?.replace(/(-00)+$/, "") ?? null,
    formats: list(body.formats).flatMap((f) => {
      const name = text(f.name);
      if (!name) return [];
      const qty = Number(f.qty);
      const words = [
        qty > 1 ? `${qty} × ${name}` : name,
        ...(Array.isArray(f.descriptions) ? (f.descriptions as unknown[]).map(text) : []),
        text(f.text),
      ].filter((w): w is string => !!w);
      return [words.join(", ")];
    }),
    companies: list(body.companies).flatMap((c) => {
      const role = text(c.entity_type_name);
      const name = plainName(c.name);
      return role && name && MAKING.test(role) ? [{ role, name }] : [];
    }),
    credits: list(body.extraartists).flatMap((a) => {
      const role = text(a.role);
      const name = plainName(a.anv) || plainName(a.name);
      return role && name && SOUND.test(role) ? [{ role, name, tracks: text(a.tracks) }] : [];
    }),
    identifiers: list(body.identifiers)
      .flatMap((i) => {
        const type = text(i.type);
        const value = text(i.value);
        return type && value && STAMPED.has(type)
          ? [{ type, value, description: text(i.description) }]
          : [];
      })
      .slice(0, IDENTIFIERS_MAX),
    notes: text(body.notes),
    readAt,
  };
}

const kept = new Map<string, { at: number; pressing: DiscogsPressing | null }>();

/** Forgets every answer read more than six hours ago (Discogs's terms: nothing kept longer than
 *  serving needs), each look sweeping the rest. */
function forgetOld(now: number): void {
  for (const [id, k] of kept) if (now - k.at >= KEEP_MS) kept.delete(id);
}

/** Forgets every answer (a token removed, or a test). */
export function forgetDiscogs(): void {
  kept.clear();
}

/**
 * The pressing a matched release is at Discogs: by MusicBrainz's link, else the one search result
 * that is it, whose track count agrees. null when Discogs has none that is surely it; undefined
 * when it couldn't be asked (nothing kept, asked again on the next look).
 */
export async function discogsPressingOf(
  answer: MbReleaseAnswer,
  token: string,
  ask: DiscogsAsk = askDiscogs,
): Promise<DiscogsPressing | null | undefined> {
  forgetOld(Date.now());
  const was = kept.get(answer.id);
  if (was) return was.pressing;
  const keep = (pressing: DiscogsPressing | null): DiscogsPressing | null => {
    kept.set(answer.id, { at: pressing?.readAt ?? Date.now(), pressing });
    return pressing;
  };
  let id = discogsIdIn(answer);
  const linked = id != null;
  if (!id) {
    const path = searchPathOf(answer);
    if (!path) return keep(null);
    const found = await ask(path, token);
    if (found.kind === "error") return undefined;
    id =
      found.kind === "ok" && isRecord(found.body) ? onlyResult(found.body.results, answer) : null;
    if (!id) return keep(null);
  }
  const got = await ask(`/releases/${id}`, token);
  if (got.kind === "error") return undefined;
  if (got.kind === "missing" || !isRecord(got.body)) return keep(null);
  // a search's one result is this release only when its track list is as long as the match's
  const want = releaseTracks(answer).length;
  if (!linked && want > 0 && !trackCounts(got.body).includes(want)) return keep(null);
  return keep(pressingOf(got.body));
}

/** A matched release's pressing at Discogs with the saved token: null with none saved. */
export async function discogsPressingFor(answer: MbReleaseAnswer): Promise<DiscogsPressing | null> {
  const token = await getSecret("discogsToken");
  if (!token) return null;
  return (await discogsPressingOf(answer, token)) ?? null;
}
