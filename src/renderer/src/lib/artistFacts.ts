import type { ArtistNotes } from "@shared/artistNotes";
import { FACT_SEP } from "@shared/model";

/** The most members named before the rest are counted ("and 4 more"). */
const MEMBERS_SHOWN = 8;

/**
 * THE ARTIST'S FACTS AS WORDS (0.17.0-rc.5), one home for the Artist tab and the artist's page:
 * a group's "Formed 1988 in London" (", disbanded 2003" when it ended) and its members, or a
 * person's "Born 1968 in London" (", died 2016"). A fact that isn't known is left out of the
 * line, and a line with nothing to say is null: never "unknown", never an empty row.
 */
export function artistFactLines(n: ArtistNotes): {
  life: string | null;
  /** The members' line, and its parts: the names shown and the count of the rest ("and 4 more"),
   *  each kept whole when the line wraps. */
  members: string | null;
  named: string[];
  rest: string | null;
} {
  let life: string | null = null;
  if (n.kind === "group") {
    const start =
      n.formed != null
        ? `Formed ${n.formed}${n.formedIn ? ` in ${n.formedIn}` : ""}`
        : n.formedIn
          ? `Formed in ${n.formedIn}`
          : null;
    life =
      n.dissolved != null
        ? start
          ? `${start}, disbanded ${n.dissolved}`
          : `Disbanded ${n.dissolved}`
        : start;
  } else if (n.kind === "person") {
    const start =
      n.born != null
        ? `Born ${n.born}${n.birthplace ? ` in ${n.birthplace}` : ""}`
        : n.birthplace
          ? `Born in ${n.birthplace}`
          : null;
    life = n.died != null ? (start ? `${start}, died ${n.died}` : `Died ${n.died}`) : start;
  }
  const named = n.members.slice(0, MEMBERS_SHOWN);
  const more = n.members.length - named.length;
  const rest = named.length && more > 0 ? `and ${more} more` : null;
  const members = named.length ? [...named, ...(rest ? [rest] : [])].join(FACT_SEP) : null;
  return { life, members, named, rest };
}

/** The artist's website as its link is labeled: its address, as a reader would type it
 *  ("blur.co.uk"), so the link is named by where it goes as Wikipedia's and Bandcamp's are. */
export function siteAddress(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return url
      .replace(/^[a-z]+:\/\//i, "")
      .replace(/^www\./i, "")
      .split(/[/?#]/)[0];
  }
}
