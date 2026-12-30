import { cx } from "@/lib/format";
import { CARD_TRANSITION } from "@/lib/cardHover";
import { MediaArt, type MediaArtKind } from "@/components/media/MediaArt";

/**
 * A TILE of a list shown as cards (another screen's queue, presets and playlists, display/
 * PageTransport): the art square, then the name and a second line, the playing one wearing the gold
 * ring a picture wears (styles.css .picture-ring) and its name in gold; one on its way to
 * playing half-lit, as MediaRow's tuning; one that can't be pressed now dimmed, as MediaRow's.
 * Sized for a finger: a press shows at once.
 */
export function MediaTile({
  attrs,
  art,
  artKey,
  fallbackArt,
  kind,
  title,
  sub,
  note,
  playing,
  parked = false,
  tuning = false,
  dimmed = false,
  onPress,
}: {
  attrs: Record<string, string>;
  art: string | null;
  /** A saved track's key: its picture falls back to the library's (MediaArt), as MediaRow's. */
  artKey?: string | null;
  /** Its album's artist and name: a missing picture is looked for by them (MediaArt), as MediaRow's. */
  fallbackArt?: { artist: string | null | undefined; album: string | null | undefined };
  kind: MediaArtKind;
  title: string;
  sub?: string | null;
  /** Why it can't be pressed, under the rest and whole: a tile is too narrow for it beside them. */
  note?: string | null;
  playing: boolean;
  /** Where the queue picks up while another source plays: set apart quietly, as MediaRow's. */
  parked?: boolean;
  tuning?: boolean;
  dimmed?: boolean;
  onPress(): void;
}): React.JSX.Element {
  return (
    <button
      type="button"
      {...attrs}
      disabled={dimmed}
      onClick={onPress}
      className={cx(
        // the column's width exactly, whatever the picture's own size: sized to its content, a
        // tile grew to each cover's pixels (a library's covers differ; the mock's don't)
        "group relative block w-full min-w-0 overflow-hidden rounded-lg text-left [-webkit-tap-highlight-color:transparent] motion-safe:active:scale-[0.97]",
        CARD_TRANSITION,
        playing
          ? "picture-ring picture-playing"
          : tuning
            ? "ring-1 ring-gold/40"
            : parked
              ? "bg-veil/60 ring-1 ring-edge2"
              : "ring-1 ring-edge",
        dimmed && "opacity-50",
      )}
    >
      <div className="aspect-square w-full overflow-hidden bg-raised">
        <MediaArt src={art} artKey={artKey} fallbackArt={fallbackArt} kind={kind} size="card" />
      </div>
      <div className="px-2.5 py-2">
        <div className={cx("truncate text-[13.5px]", playing ? "text-gold" : "text-ink")}>
          {title}
        </div>
        {sub && <div className="truncate text-[12px] text-dim">{sub}</div>}
        {note && <div className="text-[11.5px] leading-tight text-dim">{note}</div>}
      </div>
    </button>
  );
}
