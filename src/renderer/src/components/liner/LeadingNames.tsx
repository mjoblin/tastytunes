import { useEffect, useMemo, useState } from "react";
import { nameKey } from "@shared/keys";
import type { PersonAlbum, TrackInfo } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { cx } from "@/lib/format";
import { creditGroups } from "@/components/notes/NotesText";
import { albumNodeOf } from "@/lib/mediaRef";
import { answeredOrHad, recall } from "@/lib/rememberedAnswers";
import { CloseButton } from "@/components/controls/CloseButton";
import { PersonLink } from "./PersonLink";

/**
 * NAMES THAT LEAD ACROSS THE LIBRARY (0.18.0, Liner Notes step 4): a name in the track's credits
 * whose person (by their MusicBrainz id, never a namesake) is on another album in the library
 * (credited on it, or it is theirs) is a button,
 * opening those albums under the credits, each holding the screen on it. Read by main from the
 * library's matched albums' credits, asking nothing. Returns how to draw a name, and the open
 * name's albums.
 */
export function useLeadingNames(
  info: TrackInfo | null,
  /** The album shown, left out of where a name leads. */
  album: string | null,
): { name: (name: string, id: string | null) => React.ReactNode; open: React.ReactNode } {
  const people = useMemo(
    () =>
      info
        ? creditGroups(info).flatMap((g) =>
            g.credits.map((c) => ({ name: c.name, id: c.id ?? null })),
          )
        : [],
    [info],
  );
  const across = useAlbumsOfPeople(people, album);
  const [open, setOpen] = useState<string | null>(null);
  const setLinerHold = useStore((s) => s.setLinerHold);
  // a person's id by name, for the way to their own Liner Notes
  const idOf = useMemo(() => new Map(people.map((p) => [p.name, p.id])), [people]);
  // a name that leads across the library opens its albums here; any other with its MusicBrainz id
  // leads to the person's Liner Notes (PersonLink); the rest are words
  const name = (n: string, id: string | null): React.ReactNode =>
    across[n]?.length ? (
      <button
        type="button"
        onClick={() => setOpen(open === n ? null : n)}
        aria-expanded={open === n}
        className={cx(
          "underline decoration-dotted underline-offset-4 transition-colors",
          open === n ? "text-ink" : "text-dim hover:text-ink",
        )}
        data-liner-credit-name={n}
      >
        {n}
      </button>
    ) : id ? (
      <PersonLink name={n} id={id} className="text-dim hover:text-ink transition-colors" />
    ) : undefined;
  const list = open ? across[open] : undefined;
  return {
    name,
    open: list?.length ? (
      <div
        className="flex flex-col gap-1.5 rounded-xl ring-1 ring-edge bg-veil px-3 py-2.5"
        data-liner-credit-albums={open}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="microlabel text-dim">{`${open} in your library`}</div>
          <PersonLink
            name={open ?? ""}
            id={open ? idOf.get(open) : null}
            className="ml-auto text-[12px] text-dim hover:text-ink"
          >
            Liner Notes
          </PersonLink>
          <CloseButton
            label={`Close ${open}`}
            onClick={() => setOpen(null)}
            className="-my-1 -mr-1"
            pageSize="sm"
          />
        </div>
        {list.map((a) => (
          <button
            key={`${a.copy.serverUdn}|${a.copy.id}`}
            type="button"
            onClick={() => setLinerHold({ album: albumNodeOf(a.copy) })}
            data-liner-credit-album
            className="text-left text-[13px] text-dim hover:text-ink transition-colors"
          >
            <span className="text-ink">{a.copy.title}</span>
            {a.copy.artist ? ` · ${a.copy.artist}` : ""}
            {a.roles.length ? ` · ${a.roles.join(", ").toLowerCase()}` : ""}
          </button>
        ))}
      </div>
    ) : null,
  };
}

/** The albums of each credited person, the album shown left out, asked once a set of them. */
function useAlbumsOfPeople(
  people: ReadonlyArray<{ name: string; id: string | null }>,
  album: string | null,
): Record<string, PersonAlbum[]> {
  const sig = JSON.stringify(people);
  const [got, setGot] = useState<{ sig: string; across: Record<string, PersonAlbum[]> } | null>(
    null,
  );
  useEffect(() => {
    if (sig === "[]") return;
    let live = true;
    void answeredOrHad(
      "albums-of-people",
      sig,
      tt.albumsOfPeople(JSON.parse(sig) as Array<{ name: string; id: string | null }>),
    ).then((across) => {
      if (live) setGot({ sig, across: across ?? {} });
    });
    return () => {
      live = false;
    };
  }, [sig]);
  // had before (lib/rememberedAnswers): drawn at once while asked again
  const had =
    got?.sig === sig ? got.across : recall<Record<string, PersonAlbum[]>>("albums-of-people", sig);
  return useMemo(() => {
    if (!had) return {};
    const here = album ? nameKey(album) : null;
    const out: Record<string, PersonAlbum[]> = {};
    for (const [n, list] of Object.entries(had)) {
      // one line an album: two copies of it (a CD rip and a download) are one place to go
      const seen = new Set<string>();
      const elsewhere = list.filter((a) => {
        const k = `${nameKey(a.copy.title)}|${nameKey(a.copy.artist)}`;
        if (nameKey(a.copy.title) === here || seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      if (elsewhere.length) out[n] = elsewhere;
    }
    return out;
  }, [had, album]);
}
