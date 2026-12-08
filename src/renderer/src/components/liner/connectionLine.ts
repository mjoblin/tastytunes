import type { WorkedWith } from "@shared/model";

/** Who links two artists on a Connections card (components/liner/WorkedWith), as a line: "Through
 *  Stephen Street, producer" for a person on both artists' records (their role on the card
 *  artist's), "On Blur's albums" for a person on this artist's albums who has records of their
 *  own; two people at most. */
export function linkLine(row: WorkedWith, artist: string): string {
  const shown = row.people.slice(0, 2);
  const through = shown.flatMap((p) => (p.role ? [`${p.name}, ${p.role.toLowerCase()}`] : []));
  return [
    shown.some((p) => !p.role) ? `On ${ownerOf(artist)} albums` : null,
    through.length ? `Through ${through.join(", and ")}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** A name as an owner: "Blur's", "The Smiths'". */
export const ownerOf = (name: string): string => (/s$/i.test(name) ? `${name}'` : `${name}'s`);
