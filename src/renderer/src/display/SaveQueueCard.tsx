import { useRef, useState } from "react";
import { PLAYLIST_NAME_MAX } from "@shared/displayControl";
import { queuePlaylistName } from "@shared/queuePlaylist";
import { ConfirmActions } from "@/components/chrome/Confirm";
import { ModalShell } from "@/components/chrome/Overlay";
import { Field } from "@/components/controls/Field";
import { pressWord, pressed, saveQueue, wasDone } from "./control";
import { sayPress } from "./pagePress";

/** How long after it opens a tap beside it doesn't close it: the second of two quick ones on the
 *  button that asked lands there. */
const SETTLES_MS = 500;

/**
 * THE QUEUE'S PLAYLIST, NAMED BEFORE IT IS KEPT (0.20.0): one tap that made a playlist, with a line at
 * the screen's foot to say so, looked like nothing had been asked or done. The window's name for one
 * (its date and time) stands in the field chosen whole, so Save keeps it and a letter typed replaces
 * it; left empty, it is that name still. What couldn't be saved is said in the card, the name kept.
 * It stands high on the screen, a tablet's keyboard coming up over the lower half.
 */
export function SaveQueueCard({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose(): void;
  onSaved(): void;
}): React.JSX.Element {
  const [given] = useState(() => queuePlaylistName(new Date()));
  const [name, setName] = useState(given);
  const [saving, setSaving] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const [since] = useState(() => performance.now());
  // closed while it waits for the app's answer, it has nothing more to say
  const shut = useRef(false);
  const close = (): void => {
    shut.current = true;
    onClose();
  };
  const save = async (): Promise<void> => {
    if (saving || !open) return;
    setSaving(true);
    setWhy(null);
    // a tab or a line break pasted into a name is a space in it
    const called = name.replace(/\s+/g, " ").trim() || given;
    const answer = await pressed(() => saveQueue(called));
    setSaving(false);
    if (wasDone(answer)) {
      sayPress(answer);
      onSaved();
      close();
    } else if (!shut.current) setWhy(pressWord(answer) ?? "Couldn't save the queue");
  };
  return (
    <div
      className="contents"
      onClickCapture={(e) => {
        const beside = (e.target as Element).closest("[role='dialog']") == null;
        if (beside && performance.now() - since < SETTLES_MS) e.stopPropagation();
      }}
    >
      <ModalShell
        open={open}
        onClose={close}
        escapeCloses
        above
        label="Save as playlist"
        className="mt-[max(calc(env(safe-area-inset-top,0px)+0.75rem),calc(28dvh-5.5rem))] w-[min(26rem,calc(100vw-2rem))] self-start p-4"
      >
        <div data-page-card data-page-save-card>
          <div className="text-[16px] font-medium text-ink">Save as playlist</div>
          <Field
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(e) => {
              // the return that ends a word being composed is the keyboard's own
              if (e.key === "Enter" && !e.nativeEvent.isComposing) void save();
            }}
            placeholder={given}
            aria-label="Playlist name"
            maxLength={PLAYLIST_NAME_MAX}
            enterKeyHint="done"
            autoComplete="off"
            spellCheck={false}
            // 16 px: below it, an iPad's Safari zooms the page to the field
            className="mt-3 h-11 w-full px-3 text-[16px] text-ink"
          />
          {why && (
            <div role="alert" data-page-save-why className="mt-2 text-[14px] text-alert">
              {why}
            </div>
          )}
          <ConfirmActions
            modal
            tone="accent"
            verb="Save"
            focusCancel={false}
            busy={saving}
            onCancel={close}
            onConfirm={() => void save()}
          />
        </div>
      </ModalShell>
    </div>
  );
}
