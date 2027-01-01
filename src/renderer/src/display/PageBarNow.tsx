import { Cable } from "lucide-react";
import { MediaArt } from "@/components/media/MediaArt";
import { deriveNowPlaying } from "@/lib/format";
import { useStore } from "@/store";

/**
 * WHAT PLAYS, AT THE CONTROLS BAR'S START (0.19.0): its cover, title and artist, and one tap from
 * any of the three to its album in Liner Notes, the way there from the Library and Radio (a track
 * that names no album, or a station, to the Track tab). Already there, it leads nowhere, nor does
 * a wired input, which has no notes; it is drawn the same, so the bar doesn't change as you go. From
 * the list it closes the list on its way, which may be open over that very page.
 */
export function PageBarNow({
  list = null,
}: {
  /** The list is open over what this goes to: closes it. */
  list?: (() => void) | null;
}): React.JSX.Element | null {
  // a string at a time (lint store-selector-identity)
  const title = useStore((s) => deriveNowPlaying(s.playState, s.nowPlaying).title);
  const artist = useStore((s) => deriveNowPlaying(s.playState, s.nowPlaying).subtitle);
  const art = useStore((s) => deriveNowPlaying(s.playState, s.nowPlaying).artUrl);
  const station = useStore((s) => deriveNowPlaying(s.playState, s.nowPlaying).isRadio);
  const input = useStore((s) => deriveNowPlaying(s.playState, s.nowPlaying).input === true);
  const tab = useStore((s) =>
    deriveNowPlaying(s.playState, s.nowPlaying).album ? ("album" as const) : ("track" as const),
  );
  const there = useStore(
    (s) => s.screen === "liner-notes" && s.linerHold == null && s.linerTab === tab,
  );
  const openLinerNotes = useStore((s) => s.openLinerNotes);
  if (!title) return null;
  return (
    <button
      type="button"
      data-page-sheet-bar-now
      aria-label={`Open ${title} in Liner Notes`}
      disabled={input || (there && !list)}
      onClick={() => {
        list?.();
        if (!there) openLinerNotes(null, tab);
      }}
      className="flex max-w-full min-w-0 items-center gap-[var(--bar-now-gap,12px)] text-left leading-snug [-webkit-tap-highlight-color:transparent] transition-transform motion-safe:enabled:active:scale-[0.97]"
    >
      <MediaArt
        src={art}
        kind={station ? "station" : "track"}
        icon={input ? Cable : undefined}
        size="touch"
      />
      <span className="min-w-0">
        <span className="block truncate text-[length:var(--bar-title,14px)] text-ink">{title}</span>
        {artist && (
          <span className="block truncate text-[length:var(--bar-artist,13px)] text-dim">
            {artist}
          </span>
        )}
      </span>
    </button>
  );
}
