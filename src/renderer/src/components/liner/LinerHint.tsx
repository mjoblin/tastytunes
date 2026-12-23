import { useState } from "react";
import { X } from "lucide-react";
import { hideHint, type LinerHintId } from "@shared/linerHints";
import { useStore } from "@/store";
import { cx } from "@/lib/format";
import { onDisplayPage, touchSized } from "@/lib/onDisplayPage";
import { hidePageHint, pageHintsHidden } from "@/display/pageSettings";

/** What each hint asks, around the way to Settings › Connections. */
const ASKS: Record<LinerHintId, { before: string; after: string }> = {
  "notes-off": {
    before: "Turn on Liner notes in",
    after: "to show notes on the artist, album and track.",
  },
  fanart: {
    before: "Add a fanart.tv key in",
    after: "for backdrops, album discs and many more artist logos.",
  },
  discogs: {
    before: "Add a Discogs token in",
    after: "to see who mastered and pressed this edition.",
  },
};

/**
 * A LINER NOTES HINT (0.18.0, shared/linerHints): a quiet line at a tab's foot where something the
 * screen could show is missing, the words "Settings › Connections" opening that tab; on a second
 * screen, which has no Settings of its own, it says the setting is in TastyTunes on the computer.
 * Its × puts it away for good (the app's settings; a second screen keeps its own), until what it
 * asks for is switched on and off again. The caller says when it applies.
 */
export function LinerHint({
  id,
  after,
}: {
  id: LinerHintId;
  /** What it's for, where the place it's shown needs saying (Settings › Second screen's "on
   *  second screens"); the same hint otherwise, put away with it. */
  after?: string;
}): React.JSX.Element | null {
  const page = onDisplayPage();
  const touch = touchSized();
  const hidden = useStore((s) => s.settings.linerHintsHidden);
  const saveSettings = useStore((s) => s.saveSettings);
  const jumpToSettingsTab = useStore((s) => s.jumpToSettingsTab);
  // a second screen's own put-away hints, read once and kept here as they change
  const [pageHidden, setPageHidden] = useState(() => (page ? pageHintsHidden() : []));
  if ((page ? pageHidden : (hidden ?? [])).includes(id)) return null;
  const ask = ASKS[id];
  const putAway = (): void => {
    if (page) {
      hidePageHint(id);
      setPageHidden(pageHintsHidden());
    } else void saveSettings({ linerHintsHidden: hideHint(hidden, id) });
  };
  return (
    <div
      className={cx(
        "flex items-start gap-2 border-t border-edge pt-3 text-faint",
        touch ? "text-[14px]" : "text-[12px]",
      )}
      data-liner-hint={id}
    >
      <p className="min-w-0 flex-1 leading-relaxed">
        {ask.before}{" "}
        {page ? (
          "TastyTunes on your computer, in Settings › Connections,"
        ) : (
          <button
            type="button"
            onClick={() => jumpToSettingsTab("connections")}
            className="text-dim underline decoration-edge2 underline-offset-[3px] hover:text-ink hover:decoration-accent"
          >
            Settings › Connections
          </button>
        )}{" "}
        {after ?? ask.after}
      </p>
      <button
        type="button"
        onClick={putAway}
        aria-label="Hide this hint"
        data-tip="Hide this hint"
        className={cx(
          "tip-top shrink-0 rounded-md text-faint hover:text-ink hover:bg-veil2 transition-colors",
          touch ? "grid h-11 w-11 place-items-center -my-2.5 -mr-2" : "p-1 -my-1",
        )}
      >
        <X size={touch ? 16 : 13} />
      </button>
    </div>
  );
}
