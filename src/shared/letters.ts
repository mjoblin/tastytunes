import { searchFold } from "./keys";
import { nameSortKey } from "./model";

/** What an A-Z rail files a name under: its first letter, its accent off (Ólafur Arnalds under O,
 *  where the list has it), or # for anything else. */
const railLetter = (name: string): string => {
  const up = searchFold(/^.\p{M}*/su.exec(name)?.[0])[0]?.toUpperCase() ?? "#";
  return up >= "A" && up <= "Z" ? up : "#";
};

/** A name's letter on an A-Z rail ("The Cure" files under C; anything not a letter under #). */
export const letterOf = (name: string): string => railLetter(nameSortKey(name));

/** A title's: its own first letter, as titles are ordered ("The Wall" under T). */
export const titleLetterOf = (title: string): string => railLetter(title.trim());

/** Each letter's first item, by its place in a list in that order: what the A-Z rail jumps to. */
export function letterStartsOf(
  names: readonly string[],
  letter: (name: string) => string = letterOf,
): ReadonlyMap<string, number> {
  const starts = new Map<string, number>();
  names.forEach((name, i) => {
    const l = letter(name);
    if (!starts.has(l)) starts.set(l, i);
  });
  return starts;
}
