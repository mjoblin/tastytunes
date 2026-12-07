/**
 * THE RELATED ARTISTS' ROW (0.18.0, components/liner/ArtistTies): how many cards one row holds by
 * its width, and which cards show. Until the row has been measured, every card shows and nothing
 * offers more (a section first drawn empty, then given artists, had shown no cards and "Show N
 * more"); measured and closed, the one row; opened, all of them.
 */
export function cardsPerRow(width: number, card: number, gap: number): number {
  return Math.max(1, Math.floor((width + gap) / (card + gap)));
}

export function tiesShown<T>(
  all: readonly T[],
  perRow: number | null,
  open: boolean,
): { shown: readonly T[]; beyondRow: number } {
  if (perRow == null) return { shown: all, beyondRow: 0 };
  const beyondRow = Math.max(0, all.length - perRow);
  return { shown: open ? all : all.slice(0, perRow), beyondRow };
}
