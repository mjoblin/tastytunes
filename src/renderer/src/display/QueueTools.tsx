import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { Check, Shuffle } from "lucide-react";
import type { DisplayModes } from "@shared/displayControl";
import { REPEAT_TIP, RepeatGlyph } from "@/components/playback/Transport";
import { cx } from "@/lib/format";
import { screenIcon } from "@/lib/screens";
import { steer } from "./control";
import { saidPress } from "./pagePress";
import { SaveQueueCard } from "./SaveQueueCard";

/** WHAT STANDS OVER THE QUEUE'S ROWS IN THE LIST (display/PageList): its shuffle and repeat, and Save
 *  as playlist. */
const PlaylistsIcon = screenIcon("playlists");

/** A button over the queue's rows, in the accent while it is on. */
const queueTool = (on: boolean): string =>
  cx(
    "inline-flex h-11 min-w-11 items-center justify-center gap-2 rounded-full px-4 max-[520px]:px-3 text-[14px] ring-1 motion-safe:active:scale-[0.97] [-webkit-tap-highlight-color:transparent]",
    on ? "bg-accentdim text-accent ring-accent/50" : "bg-panel/70 text-dim ring-edge",
  );

/** What stands over the queue's rows: its shuffle and repeat, and Save as playlist at the far end. */
export function QueueTools({
  modes,
  save,
  className,
}: {
  modes: DisplayModes | null;
  save: SaveQueue | null;
  className: string;
}): React.JSX.Element {
  return (
    <div data-page-queue-modes className={cx("flex shrink-0 items-center gap-2", className)}>
      {modes && <QueueModes modes={modes} />}
      {save && <SaveQueueButton save={save} />}
    </div>
  );
}

/** How long Save as playlist wears a tick once it has saved. */
const SAVED_MS = 4_000;

/** The queue kept as one of the app's playlists (0.20.0): a tap asks for its name (SaveQueueCard), and
 *  nothing is kept until that card's Save. Kept by the list, the card drawn apart from the button, so
 *  a tablet turned while a name is typed, whose button moves, keeps the card. */
export interface SaveQueue {
  saved: boolean;
  ask(): void;
  card: React.ReactNode;
}
export function useSaveQueue(): SaveQueue {
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(false), SAVED_MS);
    return () => clearTimeout(t);
  }, [saved]);
  // a card for each ask, kept through its fade as it closes
  const [ask, setAsk] = useState({ nth: 0, open: false });
  return {
    saved,
    // drawn within the tap: a tablet brings its keyboard up only for a field focused in one
    ask: () => flushSync(() => setAsk((a) => ({ nth: a.nth + 1, open: true }))),
    card: ask.nth > 0 && (
      <SaveQueueCard
        key={ask.nth}
        open={ask.open}
        onClose={() => setAsk((a) => ({ ...a, open: false }))}
        onSaved={() => setSaved(true)}
      />
    ),
  };
}

export function SaveQueueButton({ save }: { save: SaveQueue }): React.JSX.Element {
  return (
    <button
      type="button"
      data-page-save-queue={save.saved ? "saved" : "ready"}
      aria-label="Save as playlist"
      aria-haspopup="dialog"
      onClick={save.ask}
      className={cx(queueTool(false), "ml-auto")}
    >
      {save.saved ? <Check size={17} className="text-accent" /> : <PlaylistsIcon size={17} />}
      <span data-mode-word>Save as playlist</span>
      {/* on a phone the sign alone would say only a list, so the short word stands by it, where the
          line has the room */}
      <span aria-hidden className="hidden min-[350px]:max-[520px]:inline">
        Save
      </span>
    </button>
  );
}

/**
 * THE QUEUE'S SHUFFLE AND REPEAT (0.18.0): two toggles over the queue's rows, as the
 * streamer and the window's bar have them, each named by what it is now (Shuffle; Repeat, Repeat
 * all, Repeat one) and in the accent while on. A tap steps it the window's way from what the
 * streamer has (main/app/display), the line bringing the new state back.
 */
function QueueModes({ modes }: { modes: DisplayModes }): React.JSX.Element {
  return (
    <>
      {modes.canShuffle && (
        <button
          type="button"
          data-page-mode="shuffle"
          aria-pressed={modes.shuffle}
          onClick={() => void saidPress(() => steer("shuffle"))}
          className={queueTool(modes.shuffle)}
        >
          <Shuffle size={17} />
          <span data-mode-word>Shuffle</span>
        </button>
      )}
      {modes.canRepeat && (
        <button
          type="button"
          data-page-mode="repeat"
          aria-pressed={modes.repeat !== "off"}
          onClick={() => void saidPress(() => steer("repeat"))}
          className={queueTool(modes.repeat !== "off")}
        >
          <RepeatGlyph size={17} mode={modes.repeat} />
          <span data-mode-word>{REPEAT_TIP[modes.repeat]}</span>
        </button>
      )}
    </>
  );
}
