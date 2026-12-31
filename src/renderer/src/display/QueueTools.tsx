import { useEffect, useState } from "react";
import { Check, Loader2, Shuffle } from "lucide-react";
import type { DisplayModes } from "@shared/displayControl";
import { REPEAT_TIP, RepeatGlyph } from "@/components/playback/Transport";
import { cx } from "@/lib/format";
import { screenIcon } from "@/lib/screens";
import { steer, wasDone } from "./control";
import { sayLine, saidPress } from "./pagePress";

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
  saves,
}: {
  modes: DisplayModes | null;
  saves: boolean;
}): React.JSX.Element {
  return (
    <div data-page-queue-modes className="order-2 flex shrink-0 basis-full items-center gap-2 pl-1">
      {modes && <QueueModes modes={modes} />}
      {saves && <SaveQueue />}
    </div>
  );
}

/** How long Save as playlist rests once it has saved: the second of two quick taps saves no other. */
const SAVED_MS = 4_000;

/** The queue kept as one of the app's playlists (0.20.0), named for when it was taken as the window's
 *  Save queue as a playlist names it. The line over the buttons says the name it has. */
function SaveQueue(): React.JSX.Element {
  const [state, setState] = useState<"ready" | "saving" | "saved">("ready");
  useEffect(() => {
    if (state !== "saved") return;
    const t = setTimeout(() => setState("ready"), SAVED_MS);
    return () => clearTimeout(t);
  }, [state]);
  return (
    <button
      type="button"
      data-page-save-queue={state}
      aria-label="Save as playlist"
      disabled={state !== "ready"}
      onClick={() => {
        setState("saving");
        void saidPress(() => steer("saveQueue")).then((a) => {
          setState(wasDone(a) ? "saved" : "ready");
          if (a && "refused" in a && a.refused === "nothing") sayLine("Couldn't save the queue");
        });
      }}
      className={cx(queueTool(false), "ml-auto")}
    >
      {state === "saving" ? (
        <Loader2 size={17} className="motion-safe:animate-spin" />
      ) : state === "saved" ? (
        <Check size={17} className="text-accent" />
      ) : (
        <PlaylistsIcon size={17} />
      )}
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
