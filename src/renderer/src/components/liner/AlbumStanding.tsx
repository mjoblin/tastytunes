import { useState } from "react";
import { Star } from "lucide-react";
import type { AlbumInfo, AlbumTie, RelatedAlbum } from "@shared/model";
import { albumHonors, albumRating, starsText } from "@shared/albumLists";
import { useStore } from "@/store";
import { artSrc } from "@/lib/artSrc";
import { cx } from "@/lib/format";
import { ArtImage } from "@/components/media/ArtImage";
import { albumHold } from "./AlbumCard";
import { PlainSleeve } from "./ArtistRun";
import { InLibrary } from "./LibraryMark";
import { MoreLine } from "./MoreLine";

/**
 * WHERE THE ALBUM STANDS (0.20.0, the Album tab): what people rate it, the lists and awards it is
 * on, and the albums tied to it, all from the one answer its notes are (main/lookups/albumStanding),
 * so none of it asks for anything of its own. Each shows nothing until there is something to say.
 */

/** Its rating by MusicBrainz's users, at the foot of the cover's column: stars filled to the tenth,
 *  and under them whose they are, so it doesn't read as your own; once enough gave one, and never with
 *  Settings › Connections › Album ratings off. */
export function AlbumStars({ info }: { info: AlbumInfo | null }): React.JSX.Element | null {
  const wanted = useStore((s) => s.settings.albumRatings);
  const rating = wanted && info ? albumRating(info) : null;
  if (!rating) return null;
  const said = starsText(rating.stars);
  const row = (className: string): React.JSX.Element => (
    <span className={`flex ${className}`}>
      {[0, 1, 2, 3, 4].map((i) => (
        <Star key={i} size={STAR_PX} strokeWidth={1.5} className="shrink-0 fill-current" />
      ))}
    </span>
  );
  return (
    <div
      className="liner-arrive flex flex-col gap-1 pt-1 text-[12.5px] text-dim"
      role="img"
      aria-label={`Rated ${said} out of 5 by ${rating.votes} people on MusicBrainz`}
      data-liner-rating={said}
    >
      <span aria-hidden className="flex items-center gap-2">
        <span className="relative inline-block">
          {row("text-ink/20")}
          <span
            className="absolute inset-y-0 left-0 overflow-hidden"
            style={{ width: `${(Number(said) / 5) * 100}%` }}
          >
            {row("text-ink")}
          </span>
        </span>
        <span className="text-ink tabular-nums">{said}</span>
      </span>
      <span aria-hidden className="text-faint">{`${rating.votes} ratings on MusicBrainz`}</span>
    </div>
  );
}
const STAR_PX = 14;

/** The lists and awards it is on (shared/albumLists), the first few until asked for all, laid out
 *  as its versions are: which list and whose, and its place on it at the end of the line. */
export function ListsAndAwards({ info }: { info: AlbumInfo | null }): React.JSX.Element | null {
  const [all, setAll] = useState(false);
  const honors = info ? albumHonors(info) : [];
  if (honors.length === 0) return null;
  const more = honors.length > HONORS + 1;
  const shown = all || !more ? honors : honors.slice(0, HONORS);
  return (
    <section className="liner-arrives flex flex-col gap-2 pt-2" data-liner-honors={honors.length}>
      <div className="microlabel text-dim">Lists and awards</div>
      <ul className="flex flex-col divide-y divide-edge">
        {shown.map((h) => (
          <li
            key={`${h.title}|${h.by}`}
            className="flex items-baseline gap-3 py-2.5 leading-snug"
            data-liner-honor={h.title}
          >
            <span className="flex-1 min-w-0 flex flex-col">
              <span className="text-[13px] text-ink">{h.title}</span>
              {h.by && <span className="text-[11.5px] text-faint">{h.by}</span>}
            </span>
            {h.standing && (
              // a win in gold, so it stands out among the places and the nominations
              <span
                className={cx(
                  "badge shrink-0 whitespace-nowrap",
                  h.standing === "Won" && "badge-gold",
                )}
                data-liner-honor-standing
              >
                {h.standing}
              </span>
            )}
          </li>
        ))}
      </ul>
      {more && (
        <MoreLine
          open={all}
          onToggle={() => setAll((a) => !a)}
          more={`Show all ${honors.length}`}
          less="Show fewer"
          data-liner-honors-all={all || undefined}
        />
      )}
    </section>
  );
}
/** Lists and awards shown before "Show all". */
const HONORS = 6;

/** How an album is tied to this one, under its artist's name. */
const TIE: Record<AlbumTie, string> = {
  cover: "Cover version",
  remix: "Remix",
  live: "Live version",
  collection: "Box set",
  original: "The original",
  within: "In this set",
};

/** The albums tied to it: covers of the whole album, remixes, live performances of it, the sets it
 *  is in; each opens its own page, the library's copy where there is one. */
export function RelatedAlbums({ info }: { info: AlbumInfo | null }): React.JSX.Element | null {
  const [all, setAll] = useState(false);
  const setLinerHold = useStore((s) => s.setLinerHold);
  const albums = info?.related ?? [];
  if (albums.length === 0) return null;
  const more = albums.length > RELATED + 2;
  const shown = all || !more ? albums : albums.slice(0, RELATED);
  const open = (a: RelatedAlbum): void =>
    setLinerHold(
      albumHold({ ...a, cover: a.cover ?? null, copy: a.copy ?? null }, a.artist, a.artistId),
    );
  return (
    <section className="liner-arrives flex flex-col gap-3 pt-2" data-liner-related={albums.length}>
      <div className="microlabel text-dim">Related albums</div>
      <ol className="grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-x-3.5 gap-y-5">
        {shown.map((a) => (
          <li
            key={a.id}
            className="flex flex-col gap-1.5 min-w-0"
            data-liner-related-album={a.title}
            data-owned={a.copy != null || undefined}
          >
            <button
              type="button"
              onClick={() => open(a)}
              aria-label={`${a.title}${a.artist ? ` by ${a.artist}` : ""}, ${a.copy ? "in your library" : "not in your library"}`}
              className="group block w-full rounded-[6px] motion-safe:active:scale-95 transition-transform"
            >
              <span className="block aspect-square w-full rounded-[6px] overflow-hidden bg-raised ring-1 ring-edge2 shadow-[0_6px_16px_rgb(0_0_0/0.28)] page-lift-small transition-shadow group-hover:ring-accent/60">
                <ArtImage
                  src={artSrc(a.cover ?? null, 92)}
                  lazy
                  standIn
                  className="w-full h-full object-cover"
                  fallback={<PlainSleeve title={a.title} />}
                />
              </span>
            </button>
            <div className="flex flex-col min-w-0 leading-snug">
              <span className="text-[12px] text-ink line-clamp-2">{a.title}</span>
              {a.artist && <span className="text-[11px] text-dim truncate">{a.artist}</span>}
              <span className="text-[11px] text-faint">
                {[TIE[a.how], a.year].filter(Boolean).join(", ")}
              </span>
              {a.copy && <InLibrary />}
            </div>
          </li>
        ))}
      </ol>
      {more && (
        <MoreLine
          open={all}
          onToggle={() => setAll((x) => !x)}
          more={`Show all ${albums.length}`}
          less="Show fewer"
          data-liner-related-all={all || undefined}
        />
      )}
    </section>
  );
}
/** Related albums shown before "Show all". */
const RELATED = 12;
