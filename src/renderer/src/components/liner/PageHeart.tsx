import { Heart } from "lucide-react";
import { cx } from "@/lib/format";
import { type HeartOn, usePageHeart } from "@/lib/pageHeart";

/** A second screen's heart in Liner Notes (0.20.0), where the app lets it control (lib/pageHeart): the
 *  album's beside its Play, the track's at the end of its head, a finger's size. */
export function PageHeart({ of }: { of: HeartOn }): React.JSX.Element | null {
  const heart = usePageHeart(of);
  if (!heart) return null;
  return (
    <button
      type="button"
      onClick={heart.press}
      aria-label={heart.on ? "Remove from favorites" : "Add to favorites"}
      aria-pressed={heart.on}
      data-liner-page-heart={heart.on ? "on" : "off"}
      className={cx(
        "grid h-11 w-11 shrink-0 touch-manipulation place-items-center rounded-full ring-1 transition-transform [-webkit-tap-highlight-color:transparent] motion-safe:active:scale-90",
        heart.on ? "bg-accentdim text-accent ring-accent/50" : "bg-veil text-dim ring-edge",
      )}
    >
      <Heart size={18} fill={heart.on ? "currentColor" : "none"} />
    </button>
  );
}
