import { useRef } from "react";
import { tt } from "@/api";
import { useStore } from "@/store";
import { cx } from "@/lib/format";
import { useLyrics } from "@/hooks/useLyrics";
import { useMotionPreference } from "@/hooks/useMotionPreference";
import { onDisplayPage } from "@/lib/onDisplayPage";
import { useSeekHere } from "@/lib/pageSeek";

/** The window's height in lines, and where the sung line sits in it (a third of the way down). */
const SHOWN = 6;
const LINE_PX = 26;
const SUNG_AT = 2;

/**
 * LYRICS FOLLOWING ALONG (0.18.0, Liner Notes step 2), in the right leaf: the lines around the one
 * being sung, that one lit, each a way to jump there. The lines glide up as the song goes, the
 * sung one kept a third of the way down the window (at once, with reduced motion). The panel's
 * one lookup (hooks/useLyrics), so the two never disagree; only with timed lyrics, since lines
 * that don't follow the music are the panel's to show, and only with Lyrics on.
 */
export function LyricsFollowing(): React.JSX.Element | null {
  const lyricsOn = useStore((s) => s.settings.lyrics);
  const reduced = useMotionPreference(useStore((s) => s.settings.motion));
  const { status, result, synced, currentIndex } = useLyrics();
  const box = useRef<HTMLDivElement | null>(null);
  const page = onDisplayPage();
  const pageSeek = useSeekHere();
  const at = Math.max(currentIndex, 0);
  // THE WINDOW FOLLOWS THE SUNG LINE, its top a couple of lines above it, by moving the lines (a
  // transform, eased) rather than scrolling the clipped window: a smooth scroll of an overflow-hidden
  // box jumped in Safari and lost its ease when asked again (0.18.0)
  const offset = Math.max(0, at - SUNG_AT) * LINE_PX;
  if (!lyricsOn || status !== "ready" || result?.instrumental || !synced?.length) return null;
  return (
    <section className="flex flex-col gap-1 pt-4" data-liner-lyrics>
      <div className="microlabel text-dim pb-1">Lyrics</div>
      <div
        ref={box}
        className="relative overflow-hidden"
        style={{
          height: SHOWN * LINE_PX,
          maskImage: "linear-gradient(transparent, black 12%, black 85%, transparent)",
        }}
      >
        <div
          data-lyric-lines
          style={{
            transform: `translateY(-${offset}px)`,
            transition: reduced ? undefined : "transform 450ms cubic-bezier(0.2, 0.8, 0.2, 1)",
          }}
        >
          {synced.map((line, i) => (
            <button
              key={`${line.t}-${i}`}
              type="button"
              tabIndex={Math.abs(i - at) <= SHOWN ? 0 : -1}
              // the window seeks; a second screen where the app lets it steer (lib/pageSeek), and
              // elsewhere on a page the lines are words
              disabled={page && !pageSeek}
              onClick={() =>
                page ? pageSeek?.(line.t) : void tt.command({ type: "seek", positionSecs: line.t })
              }
              data-lyric-line={i}
              data-current={i === currentIndex || undefined}
              // the sung line lit more than by its color: semibold on a band of the accent, the
              // rest a step quieter
              className={cx(
                "block w-full truncate text-left text-[13.5px] rounded-md px-2 transition-colors duration-300",
                i === currentIndex
                  ? "bg-accentdim text-accent font-semibold"
                  : "text-faint enabled:hover:text-ink enabled:hover:bg-veil",
              )}
              style={{ height: LINE_PX, lineHeight: `${LINE_PX}px` }}
            >
              {line.text || "♪"}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
