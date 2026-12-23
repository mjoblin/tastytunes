import { useMemo } from "react";
import { Disc3 } from "lucide-react";
import { nameKey } from "@shared/keys";
import { albumCoreKey } from "@shared/songNotes";
import type { MediaNode } from "@shared/model";
import { useStore } from "@/store";
import { artSrc } from "@/lib/artSrc";
import { useIndexPools } from "@/hooks/useIndexPools";
import { ArtImage } from "@/components/media/ArtImage";
import { ArtistLogoMark } from "@/components/media/ArtistAbout";
import { NameLink } from "@/components/media/NameLine";
import { cx } from "@/lib/format";
import { LINER_LEAF, LINER_TITLE } from "./titles";
import { ArtistPortrait } from "./ArtistPortrait";

/**
 * AN ARTIST HELD (0.18.0, Liner Notes step 3), the left leaf: their name, and their albums in the
 * library as sleeves, oldest first; a sleeve holds the screen on that album. An album is theirs by
 * its album artist, in every ready index (a copy on two servers is two sleeves, as it is two
 * copies). What they made that the library lacks is step 4's. On the Artist tab under the
 * discography, the albums it doesn't already show, another copy of one it lights left off too
 * ("Also in your library"), or every one when
 * MusicBrainz lists none; its own head only when nothing else is known of them.
 */
export function ArtistShelf({
  name,
  head = true,
  exclude,
  excludeTitles,
  label = "In your library",
}: {
  name: string;
  /** Their mark and name above the sleeves (the Artist tab's own head, with nothing else known). */
  head?: boolean;
  /** Copies already shown (the discography's, by server and id): only the rest are sleeves here. */
  exclude?: ReadonlySet<string>;
  /** Albums already shown by title (albumCoreKey): their other copies aren't sleeves here either. */
  excludeTitles?: ReadonlySet<string>;
  label?: string;
}): React.JSX.Element | null {
  const pools = useIndexPools(true);
  const setLinerHold = useStore((s) => s.setLinerHold);
  const albums = useMemo(() => {
    const want = nameKey(name);
    const out: MediaNode[] = [];
    for (const p of pools ?? [])
      for (const a of p.albums)
        if (
          nameKey(a.artist) === want &&
          !exclude?.has(`${a.serverUdn ?? ""}|${a.id}`) &&
          !excludeTitles?.has(albumCoreKey(a.title))
        )
          out.push(a);
    const year = (a: MediaNode): number => Number(a.year?.slice(0, 4)) || 9999;
    return out.sort((a, b) => year(a) - year(b) || a.title.localeCompare(b.title));
  }, [pools, name, exclude, excludeTitles]);
  if (!head && albums.length === 0) return null;
  return (
    <>
      {head && (
        // their logo at the tab's top right, beside the name, as the Artist tab's notes have it
        <div className={cx(LINER_LEAF, "pt-1")}>
          <ArtistPortrait name={name} />
          <div className="flex items-start gap-4 min-w-0">
            <div className={cx(LINER_TITLE, "flex-1 min-w-0")}>
              {/* names navigate (decision 0012): the artist's to their page in the Library */}
              <NameLink
                kind="artist"
                name={name}
                className="text-left hover:underline decoration-1 decoration-accent/50 underline-offset-[6px]"
                data-liner-name="artist"
              />
            </div>
            <ArtistLogoMark name={name} height={36} maxWidth={220} className="shrink-0 mt-1" />
          </div>
        </div>
      )}
      {albums.length > 0 && (
        <section className="liner-arrives flex flex-col gap-3" data-liner-shelf={albums.length}>
          <div className="microlabel text-dim">{label}</div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-x-3 gap-y-4">
            {albums.map((a) => (
              <button
                key={`${a.serverUdn ?? ""}|${a.id}`}
                type="button"
                onClick={() => setLinerHold({ album: a })}
                className="group flex flex-col gap-1.5 text-left min-w-0"
                data-liner-sleeve-of={a.title}
              >
                <div className="aspect-square w-full rounded-lg overflow-hidden ring-1 ring-edge2 bg-raised shadow-[0_8px_22px_rgb(0_0_0/0.32)] page-lift-card group-hover:ring-accent/60 transition-shadow">
                  <ArtImage
                    src={artSrc(a.artUrl, 160)}
                    lazy
                    className="w-full h-full object-cover"
                    fallback={
                      <div className="w-full h-full grid place-items-center">
                        <Disc3 size={30} strokeWidth={1} className="text-faint" />
                      </div>
                    }
                  />
                </div>
                <div className="text-[12.5px] leading-snug text-ink truncate">{a.title}</div>
                {a.year && (
                  <div className="text-[11.5px] text-faint -mt-1 tabular-nums">
                    {a.year.slice(0, 4)}
                  </div>
                )}
              </button>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
