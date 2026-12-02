import { useMemo } from "react";
import { Disc3 } from "lucide-react";
import type { AlbumKind, ArtistAlbum } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { cx } from "@/lib/format";
import { artSrc } from "@/lib/artSrc";
import { albumNodeOf } from "@/lib/mediaRef";
import { ArtImage } from "@/components/media/ArtImage";
import type { LinerSubject } from "./useLinerSubject";
import { useSettledAsk } from "./useSettledAsk";
import { Asking } from "./Arriving";

/**
 * WHAT YOU HAVE, AND WHAT YOU'RE MISSING (0.18.0, Liner Notes step 4; a shelf of covers since the
 * discography calls), under the artist's notes: their albums as MusicBrainz lists them, oldest
 * first, each with its year above its cover and its title under it (and MusicBrainz's note for a
 * same-named one), the ones the library has in color and the rest dimmed. Kinds of album are
 * toggles with their counts (studio albums at first, the choice kept for every artist in
 * settings). An album the library has holds the screen on it (main knows a copy by the release it
 * was matched to, so a title spelled otherwise is still yours); a missing one opens its page on
 * MusicBrainz. Covers (main's, ArtistAlbum.cover): yours from the library, asking nothing; a
 * missing one's from the Cover Art Archive by its release group, only with Missing album art on,
 * else a plain sleeve.
 */
export function ArtistRun({
  albums,
}: {
  /** The artist's albums (useArtistAlbums), shared with the band chart under it. */
  albums: ArtistAlbum[] | null | undefined;
}): React.JSX.Element | null {
  const setLinerHold = useStore((s) => s.setLinerHold);
  const { present, shown, toggle } = useAlbumKinds(albums);
  if (albums === undefined)
    return (
      <Asking label="What you have, and what you're missing" className="flex flex-col gap-3 pt-2" />
    );
  if (!albums?.length) return null;
  const list = albums.filter((a) => shown.includes(a.kind));
  const have = list.filter((a) => a.copy).length;
  const noun = shown.length === 1 ? ` ${NOUN[shown[0]]}` : "";
  return (
    <section className="liner-arrives flex flex-col gap-3 pt-2" data-liner-run={list.length}>
      <div className="microlabel text-dim">What you have, and what you're missing</div>
      {present.length > 1 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Kinds of album">
          {KINDS.filter(([k]) => present.includes(k)).map(([k, label]) => {
            const on = shown.includes(k);
            return (
              <button
                key={k}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(k)}
                className={cx(
                  "inline-flex items-baseline gap-1.5 rounded-full px-2.5 py-1.5 text-[12px] ring-1 transition-colors",
                  on
                    ? "bg-raised text-ink ring-accent/60"
                    : "text-dim ring-edge2 hover:text-ink hover:bg-veil",
                )}
                data-liner-run-kind={k}
              >
                {label}
                <span
                  className={cx(
                    "font-mono text-[10.5px] tabular-nums",
                    on ? "text-dim" : "text-faint",
                  )}
                >
                  {albums.filter((a) => a.kind === k).length}
                </span>
              </button>
            );
          })}
        </div>
      )}
      <ol className="grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-x-3.5 gap-y-5 pt-1">
        {list.map((a) => {
          const owned = a.copy != null;
          const named = a.note ? `${a.title} (${a.note})` : a.title;
          return (
            <li
              key={a.id}
              className="flex flex-col gap-1.5 min-w-0"
              data-liner-run-album={a.title}
              data-owned={owned || undefined}
            >
              <em className="not-italic font-mono text-[10.5px] leading-none text-faint tabular-nums">
                {a.year ?? "\u00a0"}
              </em>
              <button
                type="button"
                onClick={() =>
                  owned && a.copy
                    ? setLinerHold({ album: albumNodeOf(a.copy) })
                    : void tt.openExternal(`https://musicbrainz.org/release-group/${a.id}`)
                }
                aria-label={`${named}${owned ? ", in your library" : ", open on MusicBrainz"}`}
                data-tip={owned ? "In your library" : "Open on MusicBrainz"}
                className="tip-bottom group block w-full rounded-[6px] motion-safe:active:scale-95 transition-transform"
              >
                <span
                  className={cx(
                    "block aspect-square w-full rounded-[6px] overflow-hidden ring-1 ring-edge2 bg-raised shadow-[0_6px_16px_rgb(0_0_0/0.28)] transition-[opacity,filter,box-shadow]",
                    owned
                      ? "group-hover:ring-accent/60"
                      : "grayscale opacity-[0.38] group-hover:opacity-70",
                  )}
                >
                  <ArtImage
                    src={artSrc(a.cover, 92)}
                    lazy
                    className="w-full h-full object-cover"
                    fallback={<PlainSleeve title={a.title} />}
                  />
                </span>
              </button>
              <div className="flex flex-col min-w-0">
                <span
                  className={cx(
                    "text-[12px] leading-snug line-clamp-2",
                    owned ? "text-ink" : "text-dim",
                  )}
                >
                  {a.title}
                </span>
                {a.note && (
                  <span className="text-[11px] leading-snug text-faint truncate">{a.note}</span>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      <div className="text-[12px] text-faint" data-liner-run-have={have}>
        {`${have} of ${list.length}${noun} in your library`}
      </div>
    </section>
  );
}

/** The kinds as toggles, in this order, and how the count names one alone. */
const KINDS: ReadonlyArray<readonly [AlbumKind, string]> = [
  ["studio", "Studio albums"],
  ["live", "Live"],
  ["compilation", "Compilations"],
  ["demo", "Demos"],
  ["other", "Other"],
];
/** One album of a kind, as a cover's card names it (BandChart); "other" names none. */
export const KIND_ONE: Record<AlbumKind, string | null> = {
  studio: "Studio album",
  live: "Live album",
  compilation: "Compilation",
  demo: "Demo",
  other: null,
};
const NOUN: Record<AlbumKind, string> = {
  studio: "studio albums",
  live: "live albums",
  compilation: "compilations",
  demo: "demos",
  other: "other albums",
};

/** A sleeve with no cover to show: the album's title on a plain ground. */
function PlainSleeve({ title }: { title: string }): React.JSX.Element {
  return (
    <span className="w-full h-full grid place-items-center p-2 text-center">
      <span className="flex flex-col items-center gap-1">
        <Disc3 size={18} strokeWidth={1} className="text-faint" />
        <span className="text-[10.5px] leading-tight text-faint line-clamp-3">{title}</span>
      </span>
    </span>
  );
}

/**
 * The kinds of album shown, the same for the shelf and the band chart: the kinds kept in settings
 * of those this artist has, or all they have when none of those (the choice stays as it was for
 * the next artist); a toggle keeps the kinds this artist lacks in the choice.
 */
export function useAlbumKinds(albums: ArtistAlbum[] | null | undefined): {
  present: AlbumKind[];
  shown: AlbumKind[];
  toggle(k: AlbumKind): void;
} {
  const saveSettings = useStore((s) => s.saveSettings);
  const saved = useStore((s) => s.settings.linerAlbumKinds);
  const present = useMemo(
    () => KINDS.filter(([k]) => albums?.some((a) => a.kind === k)).map(([k]) => k),
    [albums],
  );
  const chosen = present.filter((k) => saved.includes(k));
  const shown = chosen.length > 0 ? chosen : present;
  const toggle = (k: AlbumKind): void => {
    const next = shown.includes(k) ? shown.filter((x) => x !== k) : [...shown, k];
    const kept = saved.filter((x) => !present.includes(x));
    void saveSettings({ linerAlbumKinds: [...kept, ...next] });
  };
  return { present, shown, toggle };
}

/** The artist's albums from main, asked once a name (main keeps them across sessions). */
export function useArtistAlbums(
  subject: LinerSubject | null,
  name: string | null,
): ArtistAlbum[] | null | undefined {
  // asked once the subject has settled (useSettledAsk); undefined while asked, null when
  // MusicBrainz lists none
  return useSettledAsk("artist-albums", subject, name || null, () => tt.artistAlbums(name ?? ""));
}
