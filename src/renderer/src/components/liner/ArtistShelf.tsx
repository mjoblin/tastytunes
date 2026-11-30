import { useMemo } from "react";
import { Disc3 } from "lucide-react";
import { nameKey } from "@shared/keys";
import type { MediaNode } from "@shared/model";
import { useStore } from "@/store";
import { artSrc } from "@/lib/artSrc";
import { useIndexPools } from "@/hooks/useIndexPools";
import { ArtImage } from "@/components/media/ArtImage";
import { ArtistLogoMark } from "@/components/media/ArtistAbout";

/**
 * AN ARTIST HELD (0.18.0, Liner Notes step 3), the left leaf: their name, and their albums in the
 * library as sleeves, oldest first; a sleeve holds the screen on that album. An album is theirs by
 * its album artist, in every ready index (a copy on two servers is two sleeves, as it is two
 * copies). What they made that the library lacks is step 4's.
 */
export function ArtistShelf({ name }: { name: string }): React.JSX.Element {
  const pools = useIndexPools(true);
  const setLinerHold = useStore((s) => s.setLinerHold);
  const albums = useMemo(() => {
    const want = nameKey(name);
    const out: MediaNode[] = [];
    for (const p of pools ?? [])
      for (const a of p.albums) if (nameKey(a.artist) === want) out.push(a);
    const year = (a: MediaNode): number => Number(a.year?.slice(0, 4)) || 9999;
    return out.sort((a, b) => year(a) - year(b) || a.title.localeCompare(b.title));
  }, [pools, name]);
  return (
    <>
      <div className="flex flex-col gap-2 pt-1">
        <ArtistLogoMark name={name} height={34} maxWidth={250} />
        <div className="font-display font-bold text-[30px] leading-[1.08] tracking-tight">
          {name}
        </div>
      </div>
      {albums.length > 0 && (
        <section className="flex flex-col gap-3" data-liner-shelf={albums.length}>
          <div className="microlabel text-dim">In your library</div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-x-3 gap-y-4">
            {albums.map((a) => (
              <button
                key={`${a.serverUdn ?? ""}|${a.id}`}
                type="button"
                onClick={() => setLinerHold({ album: a })}
                className="group flex flex-col gap-1.5 text-left min-w-0"
                data-liner-sleeve-of={a.title}
              >
                <div className="aspect-square w-full rounded-lg overflow-hidden ring-1 ring-edge2 bg-raised shadow-[0_8px_22px_rgb(0_0_0/0.32)] group-hover:ring-accent/60 transition-shadow">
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
