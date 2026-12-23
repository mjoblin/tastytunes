import { nameKey } from "@shared/keys";
import type { AlbumCreditGrid } from "@shared/model";
import { copyTracksOf, type MbReleaseAnswer } from "./releaseMatch";
import { creditRole } from "./trackInfo";

/**
 * WHO PLAYED ON WHICH TRACK (0.18.0, the Album tab; the classic liner notes' credits page): a
 * matched release's credits as a grid, its tracks across and its people down, read from the
 * release's kept answer (its recordings' players and producers, their songs' writers, and the
 * release's own credits, which are on every track), asking nothing. One row a person a kind of
 * credit (playing, writing, production), most tracks first. A band credited as the album's artist
 * is not a row (its members are); a solo artist's own credits are (their singing, playing and
 * writing on their own record). Nothing when no recording names anyone: a grid of album-wide
 * credits alone says no more than the album's notes. A copy that is one disc of a set has that
 * disc's grid: its own tracks across, and only who is on them.
 */

interface Rel {
  type?: string;
  attributes?: string[];
  artist?: { id?: string; name?: string };
  work?: { relations?: Rel[] };
}

const KIND_ORDER = { performers: 0, writing: 1, production: 2 } as const;

/** The groups credited as the release's own artist, by MusicBrainz id (and by name for one
 *  without an id). */
function creditedGroups(answer: MbReleaseAnswer): { ids: Set<string>; names: Set<string> } {
  const credit =
    (
      answer as {
        "artist-credit"?: Array<{ artist?: { id?: string; name?: string; type?: string } }>;
      }
    )["artist-credit"] ?? [];
  const groups = credit.flatMap((c) => (c.artist?.type === "Group" ? [c.artist] : []));
  return {
    ids: new Set(groups.flatMap((g) => (g.id ? [g.id] : []))),
    names: new Set(groups.flatMap((g) => (g.id ? [] : [nameKey(g.name)]))),
  };
}

export function creditGrid(
  answer: MbReleaseAnswer,
  /** The disc the copy is, when its match names one. */
  medium?: number | null,
): AlbumCreditGrid | null {
  const tracks = copyTracksOf(answer, medium);
  if (tracks.length === 0) return null;
  const band = creditedGroups(answer);
  type Row = AlbumCreditGrid["people"][number] & { key: string };
  const rows = new Map<string, Row>();
  let byRecording = false;
  const add = (rel: Rel, at: number[]): boolean => {
    const name = rel.artist?.name;
    const id = rel.artist?.id;
    if (!name || (id ? band.ids.has(id) : band.names.has(nameKey(name)))) return false;
    const credit = creditRole(rel);
    if (!credit) return false;
    const key = `${rel.artist?.id ?? nameKey(name)}|${credit.kind}`;
    let row = rows.get(key);
    if (!row)
      rows.set(key, (row = { key, name, id: id ?? null, kind: credit.kind, roles: [], on: [] }));
    if (!row.roles.includes(credit.role)) row.roles.push(credit.role);
    for (const t of at) {
      let cell = row.on.find((c) => c.track === t);
      if (!cell) row.on.push((cell = { track: t, roles: [] }));
      if (!cell.roles.includes(credit.role)) cell.roles.push(credit.role);
    }
    return true;
  };
  tracks.forEach((t, i) => {
    for (const rel of (t.recording?.relations ?? []) as Rel[]) {
      if (rel.artist && add(rel, [i])) byRecording = true;
      for (const w of rel.work?.relations ?? []) if (w.artist && add(w, [i])) byRecording = true;
    }
  });
  if (!byRecording) return null;
  const every = tracks.map((_, i) => i);
  for (const rel of ((answer as { relations?: Rel[] }).relations ?? []).filter((r) => r.artist))
    add(rel, every);
  const people = [...rows.values()]
    .map(({ key: _key, ...row }) => ({ ...row, on: row.on.sort((a, b) => a.track - b.track) }))
    .sort(
      (a, b) =>
        KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
        b.on.length - a.on.length ||
        a.name.localeCompare(b.name),
    );
  return {
    tracks: tracks.map((t, i) => ({ number: t.number ?? String(i + 1), title: t.title ?? "" })),
    people,
  };
}
