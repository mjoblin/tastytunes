import { FACT_SEP, type WorkedWith } from "@shared/model";
import { plainKey } from "@shared/keys";

/** Who links two artists on a Connections card (components/liner/WorkedWith), as a line: "On
 *  Blur's albums" for a person on this artist's albums who has records of their own, read from
 *  all the people (main lists those last, after everyone shared), then "Through Stephen Street,
 *  producer" for a person on both artists' records (their role on the card artist's), never the
 *  card's artist themself (a member credited on their own records too); two links at most. */
export function linkLine(row: WorkedWith, artist: string): string {
  const own = row.people.some((p) => !p.role);
  const through = row.people
    .flatMap((p) =>
      p.role && plainKey(p.name) !== plainKey(row.artist)
        ? [`${p.name}, ${p.role.toLowerCase()}`]
        : [],
    )
    .slice(0, own ? 1 : 2);
  return [
    own ? `On ${ownerOf(artist)} albums` : null,
    through.length ? `Through ${through.join(", and ")}` : null,
  ]
    .filter(Boolean)
    .join(FACT_SEP);
}

/** A name as an owner: "Blur's", "The Smiths'". */
export const ownerOf = (name: string): string => (/s$/i.test(name) ? `${name}'` : `${name}'s`);
