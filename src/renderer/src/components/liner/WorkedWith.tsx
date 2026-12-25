import type { WorkedWith as WorkedWithRow } from "@shared/model";
import { tt } from "@/api";
import { ArtistTies } from "./ArtistTies";
import { linkLine } from "./connectionLine";
import { useHeldAsk } from "./useSettledAsk";

/**
 * CONNECTIONS (0.18.0, Liner Notes step 4; "Worked with" till its cards' line read as a member of
 * the band), under the artist's albums: the other artists in the library who share a person with
 * them (a producer, a player, a writer of the release on both), or whose albums a person on theirs
 * made, each saying who links them, and a sentence under the heading saying what the section is.
 * Read by main from the credits of the library's matched albums, asking nothing; each an artist
 * card (ArtistTies) that holds the screen on that artist.
 */
export function WorkedWith({ name }: { name: string }): React.JSX.Element | null {
  const rows = useHeldAsk<WorkedWithRow[]>("worked-with", name, () => tt.artistWorkedWith(name));
  if (!rows?.length) return null;
  // each an artist card (ArtistTies), the line beside the face saying who links them
  return (
    <ArtistTies
      label="Connections"
      hint={`Artists in your library who share someone with ${name}, such as a producer or a player.`}
      ties={rows.map((r) => ({ name: r.artist, inLibrary: true, line: linkLine(r, name) }))}
      attrs={{ "data-liner-worked-with": rows.length }}
      cardAttr="data-liner-worked-with-artist"
    />
  );
}
