import { useState } from "react";
import { Disc3 } from "lucide-react";
import type { AlbumInfo, ArtistAlbum } from "@shared/model";
import { albumCoreKey } from "@shared/songNotes";
import { cx } from "@/lib/format";
import { FACT_SEP } from "@/lib/mediaFacts";
import { artSrc } from "@/lib/artSrc";
import { ArtImage } from "@/components/media/ArtImage";
import { useAlbumKinds, useArtistAlbums } from "./ArtistRun";
import { useAlbumOpen } from "./AlbumCard";
import type { LinerSubject } from "./useLinerSubject";

/**
 * WHERE THE ALBUM SITS IN THE ARTIST'S RUN (0.18.0, the Album tab; it replaced the albums before
 * and after it): the artist's albums as the Artist tab's shelf lists them, oldest first and of the
 * kinds chosen there (this album's own kind always), as a row of small covers, this one larger
 * with the accent line under it. The pointer over another makes that one larger and names it, and
 * leaving the row returns to this one. A click opens another as the shelf's do (useAlbumOpen: one
 * in the library or not, its page held). Nothing until the albums are in, and nothing
 * when this album isn't among them (an EP, a single).
 */
export function AlbumRun({
  subject,
  info,
  copy,
}: {
  subject: LinerSubject;
  /** The album's notes: its release group (their MusicBrainz link) finds it in the run; null for an
   *  album the library doesn't have and no one has written about (its held group finds it). */
  info: AlbumInfo | null;
  /** The library's copy shown, which the run may name as its own. */
  copy: { serverUdn: string | null; id: string } | null;
}): React.JSX.Element | null {
  const albums = useArtistAlbums(subject, subject.artist);
  const { shown } = useAlbumKinds(albums);
  // a cover opens its album's page (useAlbumOpen), in the library or not
  const openAlbum = useAlbumOpen(subject.artist, subject.artistId ?? null);
  const [over, setOver] = useState<string | null>(null);
  // a compilation's artist is everyone on it: no run of theirs to place it in
  if (subject.compilation || !albums?.length) return null;
  const here = thisOne(albums, info, copy, subject.group ?? null);
  if (!here) return null;
  const list = albums.filter((a) => a.id === here.id || shown.includes(a.kind));
  if (list.length < 2) return null;
  const focus = list.find((a) => a.id === over) ?? here;
  const at = list.indexOf(here) + 1;
  const noun = list.every((a) => a.kind === "studio") ? "studio albums" : "albums";
  const words =
    focus === here
      ? [focus.title, focus.year, `${ordinal(at)} of ${list.length} ${noun}`]
      : [focus.title, focus.year, focus.copy ? "In your library" : "Not found in your library"];
  return (
    <section className="liner-arrives flex flex-col gap-2 pt-3" data-liner-album-run={list.length}>
      {/* the same albums the Artist tab heads Discography, this one marked among them */}
      <div className="microlabel text-dim">Discography</div>
      <ol
        className="flex items-end gap-1.5 h-[64px]"
        onPointerLeave={(e) => e.pointerType === "mouse" && setOver(null)}
      >
        {list.map((a) => {
          const big = a === focus;
          const mine = a === here;
          return (
            <li
              key={a.id}
              className={cx(
                "flex flex-col gap-[3px] min-w-0 motion-safe:transition-[max-width,flex-grow] duration-200 ease-out",
                big ? "max-w-[56px] grow-[1.7]" : "max-w-[34px] grow",
              )}
              data-liner-album-run-album={a.title}
              data-this={mine || undefined}
            >
              <button
                type="button"
                // a mouse's alone: a touch that grew a cover and changed the words was taken by
                // an iPad's Safari as a hover, and the tap that opens it needed a second touch
                onPointerEnter={(e) => e.pointerType === "mouse" && setOver(a.id)}
                onFocus={() => setOver(a.id)}
                onBlur={() => setOver(null)}
                onClick={() => (mine ? undefined : openAlbum(a))}
                aria-label={`${a.title}${a.year ? `, ${a.year}` : ""}${mine ? ", this album" : a.copy ? ", in your library" : ", not in your library"}`}
                className={cx(
                  "relative block aspect-square w-full rounded-[4px] overflow-hidden ring-1 ring-edge2 bg-raised page-lift-small",
                  mine ? "cursor-default" : "cursor-pointer",
                )}
              >
                <ArtImage
                  src={artSrc(a.cover, 64)}
                  lazy
                  standIn
                  className={cx(
                    "w-full h-full object-cover transition-[opacity,filter]",
                    !a.copy && !mine && (big ? "grayscale opacity-70" : "grayscale opacity-[0.38]"),
                  )}
                  fallback={
                    <span className="w-full h-full grid place-items-center">
                      <Disc3 size={14} strokeWidth={1} className="text-faint" />
                    </span>
                  }
                />
              </button>
              <span className={cx("h-[2px] rounded-full", mine && "bg-accent")} aria-hidden />
            </li>
          );
        })}
      </ol>
      <div className="text-[12px] text-dim truncate" data-liner-album-run-words>
        {words.filter((w) => w != null && w !== "").join(FACT_SEP)}
      </div>
    </section>
  );
}

/** This album in the run: by its release group, else the library copy the run names, else its
 *  title as the run spells it: the one album of that title, or of several the one of its year, and
 *  none when neither tells (the first of Weezer's "Weezer" was marked whichever was playing). The
 *  Artist tab asks it too (WrittenNotes TheArtist), with no notes of the album, by the copy, the
 *  title and the year the screen has. */
export function thisOne(
  albums: readonly ArtistAlbum[],
  info: AlbumInfo | null,
  copy: { serverUdn: string | null; id: string } | null,
  /** The release group of an album held that the library doesn't have. */
  held: string | null,
  title: string | null = info?.title ?? null,
  year: string | null = info?.year ?? null,
): ArtistAlbum | null {
  const titled = title ? albums.filter((a) => albumCoreKey(a.title) === albumCoreKey(title)) : [];
  const dated = titled.filter((a) => year != null && String(a.year) === year.slice(0, 4));
  const group =
    held ?? /release-group\/([0-9a-f-]{36})/.exec(info?.musicbrainzUrl ?? "")?.[1] ?? null;
  return (
    (group ? albums.find((a) => a.id === group) : undefined) ??
    (copy
      ? albums.find((a) => a.copy?.id === copy.id && a.copy.serverUdn === copy.serverUdn)
      : undefined) ??
    (titled.length === 1 ? titled[0] : dated.length === 1 ? dated[0] : null)
  );
}

/** 1st, 2nd, 3rd, 4th, 11th, 21st. */
function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const end = teen ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${end}`;
}
