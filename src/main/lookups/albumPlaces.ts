import { nameKey } from "@shared/keys";
import type { AlbumPlaces } from "@shared/model";
import { audioMedia, copyTracksOf, type MbReleaseAnswer } from "./releaseMatch";

/**
 * WHERE IT WAS MADE (0.18.0, the Album and Track tabs): the studios and rooms a matched release and
 * its recordings were made at, as MusicBrainz links them ("recorded at", "mixed at", "mastered
 * at" and the rest), read from the release's kept answer (asked with its places since its read 2),
 * asking nothing. One entry a role a place a stretch of dates, the tracks made there; the
 * release's own links are on every track. Recorded first, then mixed, then mastered, then the
 * rest, each in date order.
 */

interface PlaceRel {
  type?: string;
  "target-type"?: string;
  begin?: string | null;
  end?: string | null;
  place?: { name?: string; area?: { name?: string } | null } | null;
}

const ROLE_ORDER = ["recorded at", "mixed at", "mastered at"];

export function placesOf(
  answer: MbReleaseAnswer,
  /** The disc the copy is, when its match names one: only where that disc was made. */
  medium?: number | null,
): AlbumPlaces | null {
  const tracks = copyTracksOf(answer, medium);
  if (tracks.length === 0) return null;
  const all = tracks.map((_, i) => i);
  const found = new Map<string, AlbumPlaces["places"][number] & { type: string }>();
  const add = (rel: PlaceRel, on: number[]): void => {
    const name = rel.place?.name?.trim();
    const type = nameKey(rel.type);
    if (rel["target-type"] !== "place" || !name || !type) return;
    const begin = rel.begin?.trim() || null;
    const end = rel.end?.trim() || null;
    const key = [type, name, begin, end].join("|");
    let entry = found.get(key);
    if (!entry)
      found.set(
        key,
        (entry = {
          type,
          role: type.charAt(0).toUpperCase() + type.slice(1),
          place: name,
          area: rel.place?.area?.name?.trim() || null,
          begin,
          end,
          on: [],
        }),
      );
    for (const t of on) if (!entry.on.includes(t)) entry.on.push(t);
  };
  for (const rel of (answer as { relations?: PlaceRel[] }).relations ?? []) add(rel, all);
  tracks.forEach((t, i) => {
    for (const rel of (t.recording?.relations ?? []) as PlaceRel[]) add(rel, [i]);
  });
  if (found.size === 0) return null;
  const rank = (type: string): number => {
    const at = ROLE_ORDER.indexOf(type);
    return at < 0 ? ROLE_ORDER.length : at;
  };
  const places = [...found.values()]
    .sort(
      (a, b) =>
        rank(a.type) - rank(b.type) ||
        (a.begin ?? "9999").localeCompare(b.begin ?? "9999") ||
        a.place.localeCompare(b.place),
    )
    .map(({ type: _type, ...p }) => ({ ...p, on: p.on.sort((x, y) => x - y) }));
  const media = medium == null ? audioMedia(answer) : [];
  return {
    tracks: tracks.length,
    ...(media.length > 1 ? { discs: media.map((m) => m.tracks?.length ?? 0) } : {}),
    places,
  };
}
