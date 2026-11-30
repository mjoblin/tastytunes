import { useEffect, useState } from "react";
import type { ArtistAlbum, MediaNode } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { cx } from "@/lib/format";

/**
 * WHAT YOU HAVE, AND WHAT YOU'RE MISSING (0.18.0, Liner Notes step 4), under the artist's notes:
 * their albums as MusicBrainz lists their discography, oldest first, on one line, the ones in the
 * library filled (main knows a copy by the release it was matched to, so a title spelled
 * otherwise is still yours), each of those holding the screen on it. Asked when the artist's
 * notes show (Liner notes on), kept by main; nothing at all when MusicBrainz lists none.
 */
export function ArtistRun({ name }: { name: string }): React.JSX.Element | null {
  const albums = useArtistAlbums(name);
  const setLinerHold = useStore((s) => s.setLinerHold);
  if (!albums?.length) return null;
  const have = albums.filter((a) => a.copy).length;
  return (
    <section className="flex flex-col gap-3 pt-2" data-liner-run={albums.length}>
      <div className="microlabel text-dim">What you have, and what you're missing</div>
      <ol className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-y-5 pt-1">
        {albums.map((a, i) => {
          const owned = a.copy != null;
          const dot = (
            <span
              className={cx(
                "relative z-[1] block w-[13px] h-[13px] rounded-full border-[1.5px]",
                owned ? "bg-accent border-accent ring-4 ring-accent/25" : "bg-bg border-dim",
              )}
            />
          );
          return (
            <li
              key={a.id}
              className="relative flex flex-col items-center gap-1.5 px-1 text-center"
              data-liner-run-album={a.title}
              data-owned={owned || undefined}
            >
              {/* the line the albums sit on, from the first one's dot to the last one's */}
              <span
                aria-hidden
                className={cx(
                  "absolute top-[6px] h-px bg-edge2",
                  i === 0 ? "left-1/2" : "left-0",
                  i === albums.length - 1 ? "right-1/2" : "right-0",
                )}
              />
              {owned && a.copy ? (
                <button
                  type="button"
                  onClick={() => setLinerHold({ album: albumNodeOf(a.copy!) })}
                  aria-label={`${a.title}, in your library`}
                  data-tip="In your library"
                  className="tip-bottom rounded-full motion-safe:active:scale-90 transition-transform"
                >
                  {dot}
                </button>
              ) : (
                dot
              )}
              <em className="not-italic font-mono text-[10px] leading-none text-faint tabular-nums">
                {a.year ?? ""}
              </em>
              <span
                className={cx(
                  "text-[11.5px] leading-snug line-clamp-2",
                  owned ? "text-accent" : "text-dim",
                )}
              >
                {a.title}
              </span>
            </li>
          );
        })}
      </ol>
      <div className="text-[12px] text-faint" data-liner-run-have={have}>
        {`${have} of ${albums.length} in your library`}
      </div>
    </section>
  );
}

/** The page's album node a copy stands for, as the screen holds an album from its page. */
export function albumNodeOf(c: NonNullable<ArtistAlbum["copy"]>): MediaNode {
  return {
    id: c.id,
    parentId: null,
    title: c.title,
    upnpClass: "object.container.album.musicAlbum",
    isContainer: true,
    artUrl: c.artUrl,
    artist: c.artist,
    album: null,
    year: null,
    trackNumber: null,
    durationSecs: null,
    serverUdn: c.serverUdn,
  };
}

/** The artist's albums from main, asked once a name (main keeps them across sessions). */
function useArtistAlbums(name: string): ArtistAlbum[] | null {
  const [got, setGot] = useState<{ name: string; albums: ArtistAlbum[] | null } | null>(null);
  useEffect(() => {
    let live = true;
    void tt
      .artistAlbums(name)
      .catch(() => null)
      .then((albums) => {
        if (live) setGot({ name, albums });
      });
    return () => {
      live = false;
    };
  }, [name]);
  return got?.name === name ? got.albums : null;
}
