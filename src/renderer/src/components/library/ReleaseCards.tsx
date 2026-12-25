import { useCallback, useRef } from "react";
import type { MediaNode, NewRelease } from "@shared/model";
import { useStore } from "@/store";
import { ContainerCard } from "@/components/library/LibraryCards";
import { missingAlbumNode } from "@/components/liner/missingHold";
import { useColumns } from "@/hooks/useColumns";
import { gridColumnsOf, ListKeysContext, useListKeys } from "@/hooks/useListKeys";
import { releaseHold, releaseNote, type ReleasesList } from "@/lib/newReleases";

/** A release as the Library's album card draws one: its title, its artist, and no year (its line
 *  says the day). */
const cardNode = (r: NewRelease): MediaNode => ({
  ...missingAlbumNode(
    {
      id: r.id,
      title: r.title,
      year: null,
      kind: "studio",
      note: null,
      cover: r.cover,
      copy: null,
    },
    r.artist,
  ),
});

/**
 * NEW RELEASES AS CARDS (0.19.0), for the front page's shelf and the view alike: the Library's own
 * album card with nothing on it to play or do, since the library doesn't have the album (one it has
 * says so), its line the day it came out or will. A click opens it in Liner Notes: its notes, its
 * tracks where MusicBrainz lists them, its artist a tab away. One Tab stop, the arrows across it.
 */
export function ReleaseCards({
  releases,
  rows,
  group,
  label,
  fill = false,
}: {
  releases: readonly NewRelease[];
  /** The rows shown: as many cards as fill them. */
  rows: number;
  /** The list they are, which says out or coming; null where the cards must. */
  group: ReleasesList | null;
  label: string;
  /** The reader's Fill rows; off, each card keeps its own width (the front page's shelves). */
  fill?: boolean;
}): React.JSX.Element {
  const cardSize = useStore((s) => s.settings.presetCardSize);
  const gap = useStore((s) => s.settings.presetGap);
  const openLinerNotes = useStore((s) => s.openLinerNotes);
  const [attach, columns] = useColumns(cardSize, gap);
  const shown = releases.slice(0, columns * rows);
  const gridEl = useRef<HTMLDivElement | null>(null);
  const keys = useListKeys({
    count: shown.length,
    columns: () => gridColumnsOf(gridEl.current),
    onEnter: (i) => {
      const r = shown[i];
      if (r) openLinerNotes(releaseHold(r));
    },
  });
  const keysRef = keys.container.ref;
  const ref = useCallback(
    (node: HTMLDivElement | null) => {
      gridEl.current = node;
      attach(node);
      keysRef(node);
    },
    [attach, keysRef],
  );
  return (
    <div
      {...keys.container}
      ref={ref}
      aria-label={label}
      className="grid"
      style={{ gap, gridTemplateColumns: cardColumns(cardSize, fill), paddingTop: 8 }}
    >
      <ListKeysContext.Provider value={true}>
        {shown.map((r, i) => (
          <ContainerCard
            key={r.id}
            item={keys.item(i)}
            node={cardNode(r)}
            playing={false}
            menuOpen={false}
            note={releaseNote(r, group)}
            onEnter={() => openLinerNotes(releaseHold(r))}
          />
        ))}
      </ListKeysContext.Provider>
    </div>
  );
}

const cardColumns = (size: number, fill: boolean): string =>
  fill ? `repeat(auto-fill, minmax(${size}px, 1fr))` : `repeat(auto-fill, ${size}px)`;

/** The row they will fill while they are asked for the first time, so nothing under it moves when
 *  they come: a card's own shell and lines, empty, as wide as theirs. */
export function ReleaseCardsAsked({ fill = false }: { fill?: boolean }): React.JSX.Element {
  const cardSize = useStore((s) => s.settings.presetCardSize);
  const gap = useStore((s) => s.settings.presetGap);
  const [attach, columns] = useColumns(cardSize, gap);
  return (
    <div
      ref={attach}
      aria-hidden
      data-new-releases-asked
      className="grid motion-safe:animate-pulse"
      style={{ gap, gridTemplateColumns: cardColumns(cardSize, fill), paddingTop: 8 }}
    >
      {Array.from({ length: columns }, (_, i) => (
        <div key={i} className="rounded-2xl p-2 pb-2.5 bg-raised/50 ring-1 ring-edge">
          <div className="aspect-square w-full rounded-lg bg-veil" />
          <div className="pt-1.5 text-[12.5px]">&nbsp;</div>
          <div className="text-[11.5px]">&nbsp;</div>
          <div className="text-[11px]">&nbsp;</div>
        </div>
      ))}
    </div>
  );
}
