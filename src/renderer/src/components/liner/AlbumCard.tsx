import { useState } from "react";
import type { AlbumKind, ArtistAlbum } from "@shared/model";
import { useStore } from "@/store";
import { albumNodeOf } from "@/lib/mediaRef";
import { artSrc } from "@/lib/artSrc";
import { PopoverCard } from "@/components/chrome/Overlay";
import { ArtImage } from "@/components/media/ArtImage";
import { NotesLinkChips } from "@/components/notes/NotesText";
import { CloseButton } from "@/components/controls/CloseButton";

/** One album of a kind, as an album's card names it (this one, the band chart's AlbumPeek);
 *  "other" names none. */
export const KIND_ONE: Record<AlbumKind, string | null> = {
  studio: "Studio album",
  live: "Live album",
  compilation: "Compilation",
  demo: "Demo",
  other: null,
};

/** The card's cover, and its width. */
const COVER = 164;

/**
 * ONE WAY TO OPEN AN ALBUM OF THE ARTIST'S (0.18.0; the shelf, the run on the Album tab and the
 * band chart's covers alike): a click shows the album. One in the library holds the screen on it,
 * its Album tab carrying its links; one that isn't opens its card in place, its cover, year, kind
 * and that it isn't in your library, with its MusicBrainz page a link on the card, rather than a
 * click on a cover leaving the app for one and not for another.
 */
export function useAlbumOpen(): {
  open(album: ArtistAlbum, e: React.MouseEvent<HTMLElement>): void;
  card: React.ReactNode;
} {
  const setLinerHold = useStore((s) => s.setLinerHold);
  const [shown, setShown] = useState<{ album: ArtistAlbum; at: { x: number; y: number } } | null>(
    null,
  );
  const open = (album: ArtistAlbum, e: React.MouseEvent<HTMLElement>): void => {
    if (album.copy) {
      setLinerHold({ album: albumNodeOf(album.copy) });
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    setShown({ album, at: { x: r.left, y: r.bottom + 6 } });
  };
  const card = shown && (
    <AlbumCard album={shown.album} at={shown.at} onClose={() => setShown(null)} />
  );
  return { open, card };
}

function AlbumCard({
  album,
  at,
  onClose,
}: {
  album: ArtistAlbum;
  at: { x: number; y: number };
  onClose(): void;
}): React.JSX.Element {
  const facts = [album.year, KIND_ONE[album.kind]].filter((p) => p != null).join(" · ");
  return (
    <PopoverCard
      at={at}
      width="w-[188px]"
      onClose={onClose}
      className="p-3 flex flex-col gap-2.5"
      data-liner-album-card={album.title}
    >
      <span className="-mt-1 -mr-1 flex items-center justify-between gap-2">
        <span className="text-[11.5px] text-faint">Not in your library</span>
        <CloseButton label={`Close ${album.title}`} onClick={onClose} pageSize="sm" />
      </span>
      <span
        className="block overflow-hidden rounded-[5px] bg-panel ring-1 ring-edge2"
        style={{ width: COVER, height: COVER }}
      >
        <ArtImage
          src={artSrc(album.cover, COVER)}
          className="h-full w-full object-cover"
          fallback={<span className="block h-full w-full bg-panel" />}
        />
      </span>
      <span className="flex flex-col gap-0.5">
        <span className="text-[13px] font-semibold leading-snug text-ink">
          {album.note ? `${album.title} (${album.note})` : album.title}
        </span>
        {facts && <span className="text-[11.5px] text-dim">{facts}</span>}
      </span>
      <span className="flex flex-wrap gap-1.5">
        <NotesLinkChips
          links={{ musicbrainz: `https://musicbrainz.org/release-group/${album.id}` }}
        />
      </span>
    </PopoverCard>
  );
}
