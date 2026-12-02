import { useEffect, useState } from "react";
import type { WorkedWith as WorkedWithRow } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { recall, remember } from "@/lib/rememberedAnswers";

/**
 * WHO ELSE THEY'VE WORKED WITH (0.18.0, Liner Notes step 4), under the artist's albums: the other
 * artists in the library who share a person with them (a producer, a player, a writer on both),
 * or whose albums a person on theirs made, each saying who links them. Read by main from the
 * credits of the library's matched albums, asking nothing; a row holds the screen on that artist.
 */
export function WorkedWith({ name }: { name: string }): React.JSX.Element | null {
  const rows = useWorkedWith(name);
  const setLinerHold = useStore((s) => s.setLinerHold);
  if (!rows?.length) return null;
  return (
    <section
      className="liner-arrives flex flex-col gap-2.5 pt-2"
      data-liner-worked-with={rows.length}
    >
      <div className="microlabel text-dim">Who else they've worked with</div>
      <div className="flex flex-wrap gap-2">
        {rows.map((r) => (
          <button
            key={r.artist}
            type="button"
            onClick={() => setLinerHold({ artist: r.artist })}
            className="flex flex-col items-start gap-0.5 rounded-xl ring-1 ring-edge2 bg-veil px-3 py-2 text-left hover:ring-accent/50 motion-safe:active:scale-95 transition-all max-w-[260px]"
            data-liner-worked-with-artist={r.artist}
          >
            <span className="text-[13px] text-accent leading-tight truncate max-w-full">
              {r.artist}
            </span>
            <span className="text-[11.5px] text-faint leading-snug line-clamp-2">
              {linkLine(r)}
            </span>
          </button>
        ))}
      </div>
    </section>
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
    void tt
      .artistWorkedWith(name)
      .catch(() => null)
      .then((rows) => {
        remember("worked-with", name, rows);
        if (live) setGot({ name, rows });
      });
    return () => {
      live = false;
    };
  }, [name]);
  // had before (lib/rememberedAnswers): drawn at once while asked again
  return got?.name === name ? got.rows : (recall<WorkedWithRow[]>("worked-with", name) ?? null);
}
