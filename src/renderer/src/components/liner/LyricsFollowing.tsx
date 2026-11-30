import { tt } from "@/api";
import { useStore } from "@/store";
import { cx } from "@/lib/format";
import { useLyrics } from "@/hooks/useLyrics";

/** Lines shown around the one being sung: two before it, and what follows. */
const BEFORE = 2;
const SHOWN = 6;

/**
 * LYRICS FOLLOWING ALONG (0.18.0, Liner Notes step 2), in the right leaf: the lines around the one
 * being sung, that one lit, each a way to jump there. The panel's
 * one lookup (hooks/useLyrics), so the two never disagree; only with timed lyrics, since lines
 * that don't follow the music are the panel's to show, and only with Lyrics on.
 */
export function LyricsFollowing(): React.JSX.Element | null {
  const lyricsOn = useStore((s) => s.settings.lyrics);
  const { status, result, synced, currentIndex } = useLyrics();
  if (!lyricsOn || status !== "ready" || result?.instrumental || !synced?.length) return null;
  const at = Math.max(currentIndex, 0);
  const from = Math.max(0, Math.min(at - BEFORE, synced.length - SHOWN));
  return (
    <section className="flex flex-col gap-1 pt-4" data-liner-lyrics>
      <div className="microlabel text-dim pb-1">Lyrics, following along</div>
      {synced.slice(from, from + SHOWN).map((line, k) => {
        const i = from + k;
        return (
          <button
            key={`${line.t}-${i}`}
            type="button"
            onClick={() => void tt.command({ type: "seek", positionSecs: line.t })}
            data-current={i === currentIndex || undefined}
            className={cx(
              "block w-full text-left text-[13.5px] leading-snug rounded px-1.5 py-0.5 transition-colors",
              i === currentIndex
                ? "text-accent font-medium"
                : "text-dim hover:text-ink hover:bg-veil",
            )}
          >
            {line.text || "♪"}
          </button>
        );
      })}
    </section>
  );
}
