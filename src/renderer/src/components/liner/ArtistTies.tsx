import { useState } from "react";
import { UserRound } from "lucide-react";
import { TIES_SHOWN, type ArtistTie } from "@shared/model";
import { useStore } from "@/store";
import { cx } from "@/lib/format";
import { artSrc } from "@/lib/artSrc";
import { useArtistPicture } from "@/lib/artistPictures";
import { ArtImage } from "@/components/media/ArtImage";

/** A related artist as a card shows them: the line says how they're related, where it can. */
export type TieCard = ArtistTie & { line?: string };

/**
 * THE ARTISTS AROUND AN ARTIST (0.18.0, Liner Notes' Artist tab): who influenced them, who they
 * influenced, who they've worked with, each drawn as an artist, a small card with their face and
 * their name (and a line saying how, where there is one), in a row that scrolls sideways as the
 * discography's covers do. The order is the answer's (the library's first); those the library
 * lacks are dimmed and grey, as the discography shows albums it lacks. TIES_SHOWN, then "+N"
 * opens the rest in place. A touch holds the screen on them, by their MusicBrainz id where known.
 */
export function ArtistTies({
  label,
  ties,
  attrs,
  cardAttr,
}: {
  label: string;
  ties: readonly TieCard[];
  /** The section's own data attributes (a test's handle). */
  attrs?: Record<`data-${string}`, string | number>;
  /** The data attribute each card carries, its value the artist's name. */
  cardAttr: `data-${string}`;
}): React.JSX.Element | null {
  const setLinerHold = useStore((s) => s.setLinerHold);
  const [all, setAll] = useState(false);
  if (ties.length === 0) return null;
  const shown = all ? ties : ties.slice(0, TIES_SHOWN);
  const more = ties.length - shown.length;
  // a line under the name wants a wider card, its face cropped from the top
  const wide = ties.some((t) => t.line);
  return (
    <section className="liner-arrives flex flex-col gap-2.5 pt-2" {...attrs}>
      <div className="microlabel text-dim">{label}</div>
      <div className="flex gap-3 overflow-x-auto -mx-1 px-1 pb-1.5 [scrollbar-width:thin]">
        {shown.map((t) => (
          <button
            key={t.name}
            type="button"
            onClick={() =>
              setLinerHold(t.mbid ? { artist: t.name, mbid: t.mbid } : { artist: t.name })
            }
            aria-label={`${t.name}${t.inLibrary ? ", in your library" : ""}`}
            {...{ [cardAttr]: t.name }}
            className={cx(
              "group flex shrink-0 flex-col items-start gap-1.5 text-left motion-safe:active:scale-95 transition-transform",
              wide ? "w-[120px]" : "w-[76px]",
            )}
          >
            <TieFace name={t.name} image={t.image ?? null} inLibrary={t.inLibrary} wide={wide} />
            <span
              className={cx(
                "w-full text-[12px] leading-tight line-clamp-2 transition-colors",
                t.inLibrary
                  ? "text-ink group-hover:text-accent"
                  : "text-faint group-hover:text-ink",
              )}
            >
              {t.name}
            </span>
            {t.line && (
              <span className="w-full text-[10.5px] leading-snug text-faint line-clamp-2">
                {t.line}
              </span>
            )}
          </button>
        ))}
        {more > 0 && (
          <button
            type="button"
            onClick={() => setAll(true)}
            aria-label={`${more} more`}
            className="h-[76px] w-14 shrink-0 rounded-[6px] ring-1 ring-edge2 text-[12px] text-faint hover:text-ink hover:ring-accent/50 transition-colors tabular-nums"
          >
            +{more}
          </button>
        )}
      </div>
    </section>
  );
}

/** A related artist's face: the app's own photo of them where it has one (lib/artistPictures,
 *  asking nothing), else the picture their answer brought, else the artist icon; dimmed and grey
 *  for one the library lacks. */
function TieFace({
  name,
  image,
  inLibrary,
  wide,
}: {
  name: string;
  image: string | null;
  inLibrary: boolean;
  wide: boolean;
}): React.JSX.Element {
  const own = useArtistPicture(name);
  return (
    <span
      className={cx(
        "relative block h-[76px] overflow-hidden rounded-[6px] ring-1 ring-edge2 bg-raised shadow-[0_6px_16px_rgb(0_0_0/0.28)] page-lift-small transition-[opacity,filter,box-shadow]",
        wide ? "w-[120px]" : "w-[76px]",
        inLibrary
          ? "group-hover:ring-accent/60"
          : "grayscale opacity-[0.45] group-hover:opacity-70",
      )}
    >
      <ArtImage
        src={artSrc(own ?? image, wide ? 120 : 76)}
        lazy
        standIn
        portraitTop
        className="h-full w-full object-cover"
        fallback={
          <span className="grid h-full w-full place-items-center">
            <UserRound size={22} strokeWidth={1.5} className="text-faint" />
          </span>
        }
      />
    </span>
  );
}
