import type { AppearsOnAlbum } from "@shared/model";
import { tt } from "@/api";
import { useAlbumPools } from "@/hooks/useIndexPools";
import { useAlbumOpen } from "./AlbumCard";
import { Covers } from "./ArtistRun";
import { playingAlbum } from "./playingAlbum";
import type { NowOn } from "./useLinerSubject";
import { useHeldAsk } from "./useSettledAsk";

/**
 * APPEARS ON (0.20.0, the Artist tab), under their own albums: the library's albums by others with
 * songs of theirs, as the Library's page for them has them (main/media/appearsOn), each with whose it
 * is and how many of its tracks are theirs. Nothing for an artist on none.
 */
export function AppearsOn({
  name,
  now,
}: {
  name: string;
  /** What plays, where one of these may be it. */
  now?: NowOn;
}): React.JSX.Element | null {
  const openAlbum = useAlbumOpen(name);
  // asked again when a library changes, which is when the answer can
  const pools = useAlbumPools();
  const built = (pools ?? []).map((p) => `${p.udn}:${p.albums.length}`).join("|");
  const albums = useHeldAsk<AppearsOnAlbum[]>("appears-on", `${name}\u0000${built}`, () =>
    tt.artistAppearsOn(name),
  );
  if (!albums?.length) return null;
  const by = new Map(albums.map((a) => [a.id, a]));
  return (
    <section
      className="liner-arrives flex flex-col gap-3 pt-2"
      data-liner-appears-on={albums.length}
    >
      <div className="microlabel text-dim">Appears on</div>
      <Covers
        albums={albums}
        playing={now ? (playingAlbum(albums, now, name)?.id ?? null) : null}
        shelved
        lines={(a) => {
          const { by: whose = null, tracks = 0 } = by.get(a.id) ?? {};
          return [whose ?? "", `${tracks} ${tracks === 1 ? "track" : "tracks"}`].filter(Boolean);
        }}
        onOpen={openAlbum}
      />
    </section>
  );
}
