import type { AlbumInfo } from "@shared/model";
import { nameKey } from "@shared/keys";
import { albumNeighbors } from "@shared/albumNotes";
import { albumCoreKey } from "@shared/songNotes";
import { useIndexPools } from "@/hooks/useIndexPools";
import { openAlbumNode } from "@/lib/mediaActions";

/**
 * THE ALBUMS BEFORE AND AFTER (0.17.0-rc.5): the album's neighbors in the artist's run, as
 * Wikidata has them, under the Album tab's summary in the credits' manner. One in the library
 * opens there (the Albums view, as an album's name does); one that isn't is plain text. A
 * neighbor Wikidata doesn't know is left out, and with neither, nothing.
 */
export function AlbumNeighbors({
  info,
  artist,
}: {
  info: AlbumInfo;
  artist: string | null;
}): React.JSX.Element | null {
  const { before, after } = albumNeighbors(info);
  const pools = useIndexPools(!!(before || after));
  if (!before && !after) return null;
  const inLibrary = (title: string) => {
    const want = albumCoreKey(title);
    const by = artist ? nameKey(artist) : null;
    for (const p of pools ?? [])
      for (const a of p.albums)
        if (albumCoreKey(a.title) === want && (by == null || nameKey(a.artist ?? "") === by))
          return a;
    return null;
  };
  const row = (label: string, title: string, which: string) => {
    const album = inLibrary(title);
    return (
      <div className="text-[13px]" data-album-neighbor={which}>
        <span className="text-faint">{label}</span>{" "}
        {album ? (
          <button
            onClick={() => openAlbumNode(album)}
            className="text-dim hover:text-ink hover:underline underline-offset-2 transition-colors text-left"
            data-album-neighbor-open
          >
            {title}
          </button>
        ) : (
          <span className="text-dim">{title}</span>
        )}
      </div>
    );
  };
  return (
    <div className="space-y-1" data-album-neighbors>
      {before && row("Previous album", before, "before")}
      {after && row("Next album", after, "after")}
    </div>
  );
}
