import { Loader2 } from "lucide-react";
import { cx } from "@/lib/format";
import { sourceIcon } from "@/lib/sourceIcon";

/** ONE OF THE STREAMER'S INPUTS AS A ROW: Device › Sources (components/device/SourcesPanel) and a
 *  second screen's Sources tab (display/PageList), there at a finger's height. The one the streamer
 *  is on in gold with its light lit; one on its way half-lit, turning. */
export function SourceRow({
  source,
  active,
  tuning = false,
  touch = false,
  onSelect,
}: {
  source: { id: string; name: string; class: string; twin: boolean };
  active: boolean;
  tuning?: boolean;
  touch?: boolean;
  onSelect(): void;
}): React.JSX.Element {
  const Icon = sourceIcon(source.class);
  return (
    <button
      type="button"
      data-source-row={source.id}
      data-active={active || undefined}
      data-tuning={tuning || undefined}
      aria-current={active || undefined}
      onClick={onSelect}
      className={cx(
        "w-full flex items-center gap-4 rounded-xl px-4 ring-1 transition-all text-left",
        touch
          ? "min-h-14 py-2 motion-safe:active:scale-[0.99] [-webkit-tap-highlight-color:transparent]"
          : "py-3",
        active
          ? "row-playing bg-gold/10" // gold ring + subtler bloom (list variant)
          : tuning
            ? "ring-gold/40 bg-golddim/40"
            : "ring-edge bg-panel/70 hover:bg-raised/70 hover:ring-edge2",
      )}
    >
      <Icon
        size={touch ? 20 : 18}
        strokeWidth={1.6}
        className={active ? "text-gold" : tuning ? "text-gold/80" : "text-dim"}
      />
      <div className="flex-1 min-w-0">
        <div
          className={cx(
            "truncate text-[14px]",
            active ? "text-gold" : tuning ? "text-gold/80" : "text-ink",
          )}
        >
          {source.name}
        </div>
        {/* an input's id is the streamer's word for it, not the reader's: shown only to tell apart
            two inputs that share a name */}
        {source.twin && <div className="microlabel mt-0.5">{source.id}</div>}
      </div>
      {tuning && <Loader2 size={14} className="spin shrink-0 text-gold/80" />}
      {active && <span className="led led-on" />}
    </button>
  );
}
