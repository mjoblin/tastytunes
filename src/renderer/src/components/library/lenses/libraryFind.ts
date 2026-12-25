import type { MediaNode } from "@shared/model";
import { nameKey, queryWords, matchesWords, foldFields } from "@shared/keys";
import { trackNames } from "@/lib/linerHold";
import type { LensArtist, LensIndex } from "./useLensIndex";

/**
 * AN ARTIST, AN ALBUM OR A TRACK OF THE LIBRARY, BY WHAT IS TYPED (0.18.0; tracks 0.19.0): the Liner
 * Notes screen's own find (components/liner/LinerFind) and the command palette's Liner Notes
 * results, one home. The Library's own matching (shared/keys), the closest first: a name that starts
 * with what is typed, then one with a word that does, then any other match, each by name (an album
 * by its title before one found by its artist alone). An album named once however many copies the
 * library holds (the first with a picture), and so a track, once an album it is on; artists with an
 * album or a track.
 */

export interface LibraryFound {
  artists: LensArtist[];
  albums: MediaNode[];
  tracks: MediaNode[];
}

/** How close a name is to what is typed: 0 it starts with it, 1 a word of it does, 2 otherwise. */
function closeness(name: string, q: string): number {
  const n = nameKey(name);
  if (n.startsWith(q)) return 0;
  return n.split(/[\s\-–—/&,.()]+/).some((w) => w.startsWith(q)) ? 1 : 2;
}

/** The most names kept in order: one collator, since a common letter can match every track of a
 *  library and localeCompare makes its own each time. */
const byName = new Intl.Collator();

/** What a track is matched by, folded once a node: a library's tracks are gone through at every
 *  letter typed. */
const folded = new WeakMap<MediaNode, { title: string; artist: string; both: string }>();
function foldedOf(t: MediaNode): { title: string; artist: string; both: string } {
  let f = folded.get(t);
  if (!f)
    folded.set(
      t,
      (f = {
        title: foldFields([t.title]),
        artist: foldFields([t.artist]),
        both: foldFields([t.title, t.artist]),
      }),
    );
  return f;
}

/** Each named once (`key`), the first with a picture kept, `max` of them. */
function onceEach(nodes: MediaNode[], key: (n: MediaNode) => string, max: number): MediaNode[] {
  const seen = new Map<string, number>();
  const kept: MediaNode[] = [];
  for (const n of nodes) {
    const k = key(n);
    const at = seen.get(k);
    if (at != null) {
      if (!kept[at].artUrl && n.artUrl) kept[at] = n;
      continue;
    }
    if (kept.length === max) continue;
    seen.set(k, kept.length);
    kept.push(n);
  }
  return kept;
}

export function findInLibrary(
  index: Pick<LensIndex, "artists" | "albums" | "tracks">,
  typed: string,
  max = 5,
): LibraryFound {
  const q = nameKey(typed.trim());
  if (!q) return { artists: [], albums: [], tracks: [] };
  const words = queryWords(typed);
  const artists = index.artists
    .filter((a) => matchesWords(words, [a.name]))
    .map((a) => ({ a, c: closeness(a.name, q) }))
    .sort((x, y) => x.c - y.c || byName.compare(x.a.name, y.a.name))
    .slice(0, max)
    .map((x) => x.a);
  const albums = onceEach(
    index.albums
      .filter((a) => matchesWords(words, [a.title, a.artist]))
      // an album whose own title matches before one found by its artist alone
      .map((a) => ({
        a,
        c: matchesWords(words, [a.title])
          ? closeness(a.title, q)
          : 3 + closeness(a.artist ?? "", q),
      }))
      .sort((x, y) => x.c - y.c || byName.compare(x.a.title, y.a.title))
      .map((x) => x.a),
    (a) => `${nameKey(a.title)}|${nameKey(a.artist)}`,
    max,
  );
  // A TRACK BY ITS TITLE, OR ITS TITLE AND ITS ARTIST TOGETHER ("alone cure"), never by its artist
  // alone: an artist typed names the artist, not whichever of their songs sorts first. One with no
  // artist has no notes to open
  const tracks = onceEach(
    index.tracks
      .flatMap((t) => {
        if (!t.artist?.trim()) return [];
        const f = foldedOf(t);
        if (matchesWords(words, [t.title], f.title)) return [{ t, c: closeness(t.title, q) }];
        return matchesWords(words, [t.title, t.artist], f.both) &&
          !matchesWords(words, [t.artist], f.artist)
          ? [{ t, c: 3 }]
          : [];
      })
      .sort(
        (x, y) =>
          x.c - y.c ||
          byName.compare(x.t.title, y.t.title) ||
          byName.compare(x.t.artist ?? "", y.t.artist ?? "") ||
          byName.compare(x.t.album ?? "", y.t.album ?? ""),
      )
      .map((x) => x.t),
    trackNames,
    max,
  );
  return { artists, albums, tracks };
}
