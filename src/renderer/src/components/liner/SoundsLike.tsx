import { useEffect, useRef, useState } from "react";
import { Disc3 } from "lucide-react";
import type { AlbumSound, SoundsLike as Near, TrackOnCopy } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { copyId } from "@/lib/albumIdentity";
import { artSrc } from "@/lib/artSrc";
import { albumNodeOf } from "@/lib/mediaRef";
import { ArtImage } from "@/components/media/ArtImage";
import type { LinerSubject } from "./useLinerSubject";
import { releaseRefOf } from "./useLinerRecord";
import { answeredOrHad, recall } from "@/lib/rememberedAnswers";

/**
 * SOUNDS LIKE, IN YOUR LIBRARY (0.18.0, the Album tab, from the architecture calls): the library's
 * albums closest to this one in what the app measured of them (loudness, dynamic range, loudness
 * range, tonal balance, stereo width; lookups/soundsLike), each with its balance drawn beside this
 * one's and its figures, a click holding the screen on it. Local, asking nothing; nothing until
 * most of the album's tracks are measured.
 */
export function SoundsLike({
  subject,
  copy,
}: {
  subject: LinerSubject;
  copy: TrackOnCopy | null;
}): React.JSX.Element | null {
  const setLinerHold = useStore((s) => s.setLinerHold);
  // measured again (a track analyzed, the summaries remade): asked again, at most once a minute,
  // since a sweep's tracks are told every second and a half and each ask reads every album
  const analysisEpoch = useAtMostEvery(
    useStore((s) => s.analysisStatsEpoch),
    SOUNDS_LIKE_CALM_MS,
  );
  const key = copyId(copy);
  const [got, setGot] = useState<{ of: string; near: Near | null } | null>(null);
  const latest = useRef({ subject, copy });
  // kept current before the ask below runs (effects run in the order they're declared)
  useEffect(() => {
    latest.current = { subject, copy };
  });
  useEffect(() => {
    const ref = releaseRefOf(latest.current.subject, latest.current.copy);
    if (!key || !ref) return;
    let stale = false;
    void answeredOrHad("sounds-like", key, tt.soundsLike(ref)).then((near) => {
      if (!stale) setGot({ of: key, near });
    });
    return () => {
      stale = true;
    };
  }, [key, analysisEpoch]);
  // had before (lib/rememberedAnswers): drawn at once while asked again
  const found = got?.of === key ? got.near : (recall<Near>("sounds-like", key) ?? null);
  if (!found || found.near.length === 0) return null;
  return (
    <section
      className="liner-arrives flex flex-col gap-3 pt-2"
      data-liner-sounds-like={found.near.length}
    >
      <div className="flex flex-col gap-0.5">
        <div className="microlabel text-dim">Sounds like</div>
        <div className="text-[12px] text-faint">
          Closest in what was measured: loudness, dynamics, tonal balance and stereo width.
        </div>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(118px,1fr))] gap-x-3.5 gap-y-4">
        {found.near.map(({ copy: c, sound }) => (
          <button
            key={`${c.serverUdn}|${c.id}`}
            type="button"
            onClick={() => setLinerHold({ album: albumNodeOf(c) })}
            className="group flex flex-col gap-1.5 text-left min-w-0"
            data-liner-sounds-like-album={c.title}
          >
            <span className="block aspect-square w-full rounded-[6px] overflow-hidden ring-1 ring-edge2 bg-raised shadow-[0_6px_16px_rgb(0_0_0/0.28)] page-lift-small group-hover:ring-accent/60">
              <ArtImage
                src={artSrc(c.artUrl, 118)}
                lazy
                className="w-full h-full object-cover"
                fallback={
                  <span className="w-full h-full grid place-items-center">
                    <Disc3 size={22} strokeWidth={1} className="text-faint" />
                  </span>
                }
              />
            </span>
            <span className="text-[12px] leading-snug text-ink truncate">{c.title}</span>
            <span className="text-[11px] text-dim truncate -mt-1">{c.artist}</span>
            <Balance self={found.self} other={sound} />
            <span className="font-mono text-[10px] text-faint tabular-nums">{figures(sound)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

/** The other album's balance as bars, this album's as a line over them. */
function Balance({ self, other }: { self: AlbumSound; other: AlbumSound }): React.JSX.Element {
  return (
    <span className="relative flex items-end gap-[2px] h-5" aria-hidden>
      {other.tone.map((v, i) => (
        <span key={i} className="flex-1 relative h-full">
          <span
            className="absolute inset-x-0 bottom-0 rounded-t-[1px] bg-accent/60"
            style={{ height: `${v * 100}%` }}
          />
          <span
            className="absolute inset-x-0 h-px bg-ink/70"
            style={{ bottom: `${(self.tone[i] ?? 0) * 100}%` }}
          />
        </span>
      ))}
    </span>
  );
}

const figures = (s: AlbumSound): string =>
  [s.dr > 0 ? `DR${s.dr}` : null, s.lufs != null ? `${s.lufs.toFixed(1)} LUFS` : null]
    .filter(Boolean)
    .join(" · ");

/** The least time between two asks of Sounds like for new measurements. */
const SOUNDS_LIKE_CALM_MS = 60_000;

/** `value`, passed on at once the first time it changes and after that at most once every `ms`,
 *  the last change within the wait passed on as it ends. */
function useAtMostEvery<T>(value: T, ms: number): T {
  const [shown, setShown] = useState(value);
  const last = useRef(0);
  useEffect(() => {
    if (Object.is(value, shown)) return;
    const t = setTimeout(
      () => {
        last.current = Date.now();
        setShown(value);
      },
      Math.max(0, last.current + ms - Date.now()),
    );
    return () => clearTimeout(t);
  }, [value, shown, ms]);
  return shown;
}
