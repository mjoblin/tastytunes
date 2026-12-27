import { useMemo } from "react";
import { albumCoreKey } from "@shared/songNotes";
import { useStore } from "@/store";
import { useAlbumPools } from "@/hooks/useIndexPools";
import { ArtistLogoMark } from "@/components/media/ArtistAbout";
import { NameLink } from "@/components/media/NameLine";
import { cx } from "@/lib/format";
import { LINER_LEAF, LINER_TITLE } from "./titles";
import { ArtistPortrait } from "./ArtistPortrait";
import { Covers } from "./ArtistRun";
import { albumsUnder, asListed } from "./heldAlbums";
import { playingAlbum } from "./playingAlbum";
import type { NowOn } from "./useLinerSubject";

/**
 * AN ARTIST HELD (0.18.0, Liner Notes step 3), the left leaf: their name, and their albums in the
 * library as sleeves, oldest first; a sleeve holds the screen on that album. An album is theirs by
 * its album artist, in every ready index (a copy on two servers is two sleeves, as it is two
 * copies). What they made that the library lacks is step 4's. On the Artist tab under the
 * discography, the albums it doesn't already show, another copy of one it lights left off too
 * ("Also in your library"), or every one when MusicBrainz lists none, each drawn as the discography
 * draws its own, at one size (Covers; larger here until 0.20.0), the one playing in gold; its own head only when nothing else is known of them.
 */
export function ArtistShelf({
  name,
  head = true,
  exclude,
  excludeTitles,
  label = "In your library",
  now,
}: {
  name: string;
  /** Their mark and name above the sleeves (the Artist tab's own head, with nothing else known). */
  head?: boolean;
  /** Copies already shown (the discography's, by server and id): only the rest are sleeves here. */
  exclude?: ReadonlySet<string>;
  /** Albums already shown by title (albumCoreKey): their other copies aren't sleeves here either. */
  excludeTitles?: ReadonlySet<string>;
  label?: string;
  /** What plays, where one of these may be it. */
  now?: NowOn;
}): React.JSX.Element | null {
  const pools = useAlbumPools();
  const setLinerHold = useStore((s) => s.setLinerHold);
  const albums = useMemo(
    () =>
      albumsUnder(name, pools).filter(
        (a) =>
          !exclude?.has(`${a.serverUdn ?? ""}|${a.id}`) &&
          !excludeTitles?.has(albumCoreKey(a.title)),
      ),
    [pools, name, exclude, excludeTitles],
  );
  if (!head && albums.length === 0) return null;
  const playing = now ? (playingAlbum(albums.map(asListed), now, name)?.id ?? null) : null;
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
        <section
          // under the discography these stood in it while the rest was asked for: no easing in
          className={cx(head && "liner-arrives", "flex flex-col gap-3")}
          data-liner-shelf={albums.length}
        >
          <div className="microlabel text-dim">{label}</div>
          <Covers
            albums={albums.map(asListed)}
            playing={playing}
            shelved
            eased={head}
            onOpen={(a) => {
              const album = albums.find((x) => asListed(x).id === a.id);
              if (album) setLinerHold({ album });
            }}
          />
        </section>
      )}
    </>
  );
}
