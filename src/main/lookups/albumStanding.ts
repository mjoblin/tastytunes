import { mbIdIn } from "@shared/mbid";
import { nameKey } from "@shared/keys";
import { yearOf } from "@shared/dates";
import { albumCoreKey } from "@shared/songNotes";
import type {
  AlbumCopy,
  AlbumInfo,
  AlbumRating,
  AlbumSeries,
  AlbumTie,
  MediaIndexPools,
  RelatedAlbum,
} from "@shared/model";
import type { MbCredit } from "./leadCredit";
import type { MbRelation } from "./mb";
import { copyOf, libraryCopies } from "./artistAlbums";
import { matchedGroupOf } from "./releaseAnswers";
import { CAA } from "./servicePause";

/**
 * WHERE AN ALBUM STANDS (0.20.0): the lists and awards it is on, the albums tied to it, and what
 * MusicBrainz's readers rate it, all read from the release group's own lookup, which the notes ask
 * for anyway (lookups/albumInfo), so none of it costs a request. The series are kept as they are
 * linked; which of them are worth saying, and how, is shared/albumLists'.
 */

/** What a release group's lookup is asked for, to say all of this. */
export const STANDING_INC = "ratings+series-rels+release-group-rels+artist-credits";

/** Kept at most: a much-loved album is on some forty lists, and has as many tributes. */
const SERIES_KEPT = 80;
const RELATED_KEPT = 40;

/** A release group's relation to a series or to another release group, as its lookup links it. */
export interface MbStandingRelation extends MbRelation {
  direction?: string;
  series?: { name?: string; disambiguation?: string };
  "attribute-values"?: { number?: string };
  release_group?: {
    id?: string;
    title?: string;
    "first-release-date"?: string;
    "artist-credit"?: Array<MbCredit & { artist?: { id?: string; name?: string } }>;
  };
}

/** The parts of a release group's lookup this reads. */
export interface MbStanding {
  relations?: MbStandingRelation[];
  rating?: { value?: number | null; "votes-count"?: number };
}

/** The series an album is linked to, each with the number it is linked under. */
function seriesOf(rels: readonly MbStandingRelation[]): AlbumSeries[] {
  return rels
    .flatMap((r) =>
      r.series?.name
        ? [
            {
              name: r.series.name,
              note: r.series.disambiguation || null,
              number: r["attribute-values"]?.number?.trim() || null,
            },
          ]
        : [],
    )
    .slice(0, SERIES_KEPT);
}

/** How an album is tied to the one it is linked from, by MusicBrainz's words for the link and which
 *  way it runs: "backward" is the other album's link to this one. A single is said elsewhere
 *  (AlbumSingles), and any other link is left out. */
const TIES: Record<string, Partial<Record<string, AlbumTie>>> = {
  cover: { backward: "cover", forward: "original" },
  remix: { backward: "remix", forward: "original" },
  "live performance": { backward: "live", forward: "original" },
  "included in": { forward: "collection", backward: "within" },
};

/** The albums tied to an album, each once, by how it is tied and then by date. */
function relatedOf(rels: readonly MbStandingRelation[]): RelatedAlbum[] {
  const seen = new Set<string>();
  const out: RelatedAlbum[] = [];
  for (const r of rels) {
    const g = r.release_group;
    const how = Object.hasOwn(TIES, r.type ?? "")
      ? TIES[r.type ?? ""][r.direction ?? ""]
      : undefined;
    if (!how || !g?.id || !g.title || seen.has(g.id)) continue;
    seen.add(g.id);
    const credit = g["artist-credit"] ?? [];
    out.push({
      id: g.id,
      title: g.title,
      year: yearOf(g["first-release-date"]),
      artist:
        credit.map((a) => `${a.name ?? a.artist?.name ?? ""}${a.joinphrase ?? ""}`).join("") ||
        null,
      artistId: credit.length === 1 ? (credit[0].artist?.id ?? null) : null,
      how,
    });
  }
  return out
    .sort(
      (a, b) => ORDER.indexOf(a.how) - ORDER.indexOf(b.how) || (a.year ?? 9999) - (b.year ?? 9999),
    )
    .slice(0, RELATED_KEPT);
}
const ORDER: readonly AlbumTie[] = ["original", "within", "live", "remix", "cover", "collection"];

function ratingOf(rating: MbStanding["rating"]): AlbumRating | null {
  const votes = rating?.["votes-count"] ?? 0;
  return votes > 0 && rating?.value != null ? { stars: rating.value, votes } : null;
}

/** All three, from a release group's lookup. */
export function standingOf(body: MbStanding): Pick<AlbumInfo, "series" | "related" | "rating"> {
  const rels = body.relations ?? [];
  return { series: seriesOf(rels), related: relatedOf(rels), rating: ratingOf(body.rating) };
}

/**
 * The albums tied to an album as the window draws them: the library's copy of each, by the release
 * group it is matched to or else by its artist and title, and the cover to show, its copy's or (with
 * Missing album art on) the Cover Art Archive's.
 */
export function relatedWithCopies(
  info: AlbumInfo,
  pools: readonly MediaIndexPools[],
  covers: boolean,
  groupOf: (copy: AlbumCopy) => string | null = matchedGroupOf,
): AlbumInfo {
  if (!info.related?.length) return info;
  const own = mbIdIn(info.musicbrainzUrl, "release-group");
  // the library is read through once, for these artists' albums alone
  const whose = new Set(info.related.flatMap((r) => (r.artist ? [nameKey(r.artist)] : [])));
  const theirs = pools.map((p) => ({
    ...p,
    albums: p.albums.filter((a) => whose.has(nameKey(a.artist))),
  }));
  const related = info.related
    .filter((r) => r.id !== own)
    .map((r) => {
      const held = r.artist ? libraryCopies(r.artist, theirs, groupOf) : null;
      const album = held?.byGroup.get(r.id) ?? held?.byTitle.get(albumCoreKey(r.title))?.[0];
      const copy = album ? copyOf(album) : null;
      return {
        ...r,
        copy,
        cover: copy
          ? copy.artUrl
          : covers
            ? `${CAA}/release-group/${encodeURIComponent(r.id)}/front-250`
            : null,
      };
    });
  return { ...info, related };
}
