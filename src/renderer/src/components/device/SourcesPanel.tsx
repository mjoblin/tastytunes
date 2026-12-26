import { selectableSources } from "@shared/smoip";
import { tt } from "@/api";
import { useStore } from "@/store";
import { activeSourceId } from "@/lib/format";
import { SourceRow } from "./SourceRow";

/**
 * The streamer's inputs, as a Device-screen section (2026-07-25: Sources was
 * its own nav row and is now a tab on Device — both are "system, not music",
 * and switching input is one rarely-used action).
 *
 * A PANEL, not a screen: no header of its own, and no scroller — the Device
 * page owns both, so this renders as a plain list into whatever section hosts
 * it. The rows are unchanged (ringed row idiom, `row-playing` gold on the
 * active input); what went away with the screen is its standalone scroll
 * memory and the scroll-the-active-row-into-view effect, which existed because
 * a full-page list could hide the active row below the fold. Inside a tab the
 * list starts near the top of the page, so there is nothing to reveal.
 */
export function SourcesPanel(): React.JSX.Element {
  const sources = useStore((s) => s.sources);
  const zoneState = useStore((s) => s.zoneState);
  const nowPlaying = useStore((s) => s.nowPlaying);

  const activeId = activeSourceId(zoneState, nowPlaying);
  const selectable = selectableSources(sources);

  return (
    <div className="space-y-1.5">
      {selectable.map((source) => (
        <SourceRow
          key={source.id}
          source={source}
          active={source.id === activeId}
          onSelect={() => void tt.command({ type: "setSource", sourceId: source.id })}
        />
      ))}
      {selectable.length === 0 && (
        <div className="text-[13px] text-faint">No selectable sources reported.</div>
      )}
    </div>
  );
}
