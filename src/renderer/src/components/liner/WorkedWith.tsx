import { useEffect, useState } from "react";
import type { WorkedWith as WorkedWithRow } from "@shared/model";
import { tt } from "@/api";
import { answeredOrHad, recall } from "@/lib/rememberedAnswers";
import { ArtistTies } from "./ArtistTies";

/**
 * WHO ELSE THEY'VE WORKED WITH (0.18.0, Liner Notes step 4), under the artist's albums: the other
 * artists in the library who share a person with them (a producer, a player, a writer on both),
 * or whose albums a person on theirs made, each saying who links them. Read by main from the
 * credits of the library's matched albums, asking nothing; each an artist card (ArtistTies) that
 * holds the screen on that artist.
 */
export function WorkedWith({ name }: { name: string }): React.JSX.Element | null {
  const rows = useWorkedWith(name);
  if (!rows?.length) return null;
  // each an artist card (ArtistTies), the line under the name saying who links them
  return (
    <ArtistTies
      label="Worked with"
      ties={rows.map((r) => ({ name: r.artist, inLibrary: true, line: linkLine(r) }))}
      attrs={{ "data-liner-worked-with": rows.length }}
      cardAttr="data-liner-worked-with-artist"
    />
  );
}

/** Who links the two, as a line: "Stephen Street, producer", or a person's own albums. */
function linkLine(r: WorkedWithRow): string {
  return r.people
    .slice(0, 2)
    .map((p) => (p.role ? `${p.name}, ${p.role.toLowerCase()}` : `${p.name}'s own`))
    .join(" · ");
}

/** The artists main finds, asked once a name. */
function useWorkedWith(name: string): WorkedWithRow[] | null {
  const [got, setGot] = useState<{ name: string; rows: WorkedWithRow[] | null } | null>(null);
  useEffect(() => {
    let live = true;
    void answeredOrHad("worked-with", name, tt.artistWorkedWith(name)).then((rows) => {
      if (live) setGot({ name, rows });
    });
    return () => {
      live = false;
    };
  }, [name]);
  // had before (lib/rememberedAnswers): drawn at once while asked again
  return got?.name === name ? got.rows : (recall<WorkedWithRow[]>("worked-with", name) ?? null);
}
